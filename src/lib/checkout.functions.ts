import { createServerFn } from '@tanstack/react-start';
import { checkoutSchema, checkoutTotals, matchesPayment, verificationSchema } from './checkout';

type ProviderOrder = { id: string; amount: number; currency: string };
type ProviderPayment = { id: string; order_id: string; amount: number; currency: string; status: string };

export const createPaymentOrder = createServerFn({ method: 'POST' })
  .inputValidator((input) => checkoutSchema.parse(input))
  .handler(async ({ data }) => {
    const keyId = process.env['RAZORPAY_KEY_ID'];
    const secret = process.env['RAZORPAY_KEY_SECRET'];
    if (!keyId || !secret) throw new Error('Payments are not configured. Please contact support@henro.in.');
    const { db, toSnake } = await import('./store.server');
    const { checkPromo } = await import('./promos.server');
    const { razorpayRequest } = await import('./razorpay.server');
    const c = await db();
    const existing = await c.from('orders').select('id,total,razorpay_order_id').eq('checkout_attempt_id', data.attemptId).maybeSingle();
    if (existing.error) throw new Error('Cannot check this checkout. Please try again.');
    if (existing.data?.razorpay_order_id) return { orderId: existing.data.id as number, order_id: existing.data.razorpay_order_id as string, amount: Math.round(Number(existing.data.total) * 100), currency: 'INR', keyId };
    if (existing.data) throw new Error('This checkout was interrupted. Please start payment again.');
    const result = await c.from('products').select('id,name,slug,images,price,sizes,in_stock').in('id', [...new Set(data.items.map(i => i.productId))]);
    if (result.error) throw new Error('Cannot check the shirts in your bag. Please try again.');
    type Product = { id: number; name: string; slug: string; images: string; price: string; sizes: string; in_stock: boolean };
    const products = new Map<number, Product>((result.data ?? []).map((p: Product) => [p.id, p]));
    const quantities = new Map<string, number>();
    let subtotal = 0;
    const items = data.items.map(i => {
      const p = products.get(i.productId);
      if (!p || !p.in_stock) throw new Error('A shirt in your bag is no longer available.');
      const sizes = (typeof p.sizes === 'string' ? JSON.parse(p.sizes) : p.sizes) as { size: string; stock: number }[];
      const stock = sizes.find(s => s.size === i.size)?.stock ?? 0;
      const key = `${i.productId}:${i.size}`;
      const quantity = (quantities.get(key) ?? 0) + i.quantity;
      quantities.set(key, quantity);
      if (quantity > stock) throw new Error(`${p.name}, size ${i.size}, is not available in that quantity.`);
      const images = (typeof p.images === 'string' ? JSON.parse(p.images) : p.images) as string[];
      subtotal += Number(p.price) * i.quantity;
      return { productId: p.id, productName: p.name, productSlug: p.slug, productImage: images[0] ?? '', size: i.size, color: i.color, price: p.price, quantity: i.quantity };
    });
    subtotal = Math.round(subtotal * 100) / 100;
    const promo = data.promoCode ? await checkPromo(data.promoCode, subtotal) : null;
    const discount = promo?.discount ?? 0;
    const totals = checkoutTotals(subtotal, discount, data.shippingMethod);
    const orderNumber = `HN-${new Date().getUTCFullYear()}-${crypto.randomUUID().slice(0, 12)}`;
    const order = await c.from('orders').insert(toSnake({
      orderNumber, customerName: data.customerName, customerEmail: data.customerEmail.toLowerCase(), customerPhone: data.customerPhone,
      shippingAddress: data.shippingAddress, shippingCity: data.shippingCity, shippingPostalCode: data.shippingPostalCode,
      shippingCountry: data.shippingCountry, shippingMethod: data.shippingMethod, shippingCost: totals.shippingCost,
      subtotal, discount, tax: totals.tax, total: totals.total, promoCode: promo?.code ?? null,
      status: 'Awaiting Payment', paymentStatus: 'Pending', checkoutAttemptId: data.attemptId,
    })).select('id').single();
    if (order.error) throw new Error('Cannot save your order. Please try again.');
    const ir = await c.from('order_items').insert(items.map(i => toSnake({ ...i, orderId: order.data.id })));
    if (ir.error) throw new Error('Cannot save your order items. No payment has been taken.');
    const provider = await razorpayRequest<ProviderOrder>('/orders', 'POST', { amount: totals.amount, currency: 'INR', receipt: orderNumber });
    if (provider.amount !== totals.amount || provider.currency !== 'INR') throw new Error('Razorpay returned an unexpected payment amount.');
    const saved = await c.from('orders').update({ razorpay_order_id: provider.id }).eq('id', order.data.id);
    if (saved.error) throw new Error('Cannot prepare this payment. No payment has been taken.');
    return { orderId: order.data.id as number, order_id: provider.id, amount: provider.amount, currency: provider.currency, keyId };
  });

export const verifyCheckoutPayment = createServerFn({ method: 'POST' })
  .inputValidator((input) => verificationSchema.parse(input))
  .handler(async ({ data }) => {
    const secret = process.env['RAZORPAY_KEY_SECRET'];
    if (!secret) throw new Error('Payment verification is not configured. Please contact support@henro.in.');
    const { db } = await import('./store.server');
    const { razorpayRequest, verifyPaymentSignature } = await import('./razorpay.server');
    const c = await db();
    const order = await c.from('orders').select('id,total,razorpay_order_id,razorpay_payment_id,payment_status').eq('id', data.orderId).eq('checkout_attempt_id', data.attemptId).maybeSingle();
    if (order.error || !order.data || order.data.razorpay_order_id !== data.razorpay_order_id) throw new Error('Payment does not match this order.');
    if (!await verifyPaymentSignature(secret, order.data.razorpay_order_id, data.razorpay_payment_id, data.razorpay_signature)) throw new Error('Payment signature is invalid. Your order has not been marked paid.');
    const amount = Math.round(Number(order.data.total) * 100);
    let payment = await razorpayRequest<ProviderPayment>(`/payments/${data.razorpay_payment_id}`);
    if (payment.order_id !== order.data.razorpay_order_id || payment.amount !== amount || payment.currency !== 'INR') throw new Error('Payment amount or order does not match.');
    if (payment.status === 'authorized') payment = await razorpayRequest<ProviderPayment>(`/payments/${data.razorpay_payment_id}/capture`, 'POST', { amount, currency: 'INR' });
    if (!matchesPayment(payment, order.data.razorpay_order_id, amount)) throw new Error('Payment is not yet captured. Please contact support@henro.in before trying another payment.');
    if (order.data.payment_status === 'Paid') {
      if (order.data.razorpay_payment_id !== data.razorpay_payment_id) throw new Error('This order already has a different payment.');
      return { success: true, orderId: data.orderId };
    }
    const saved = await c.from('orders').update({ payment_status: 'Paid', status: 'Processing', razorpay_payment_id: data.razorpay_payment_id, paid_at: new Date().toISOString() }).eq('id', data.orderId).eq('razorpay_order_id', data.razorpay_order_id).eq('payment_status', 'Pending');
    if (saved.error) throw new Error('Your payment needs confirmation. Contact support@henro.in; do not pay again.');
    return { success: true, orderId: data.orderId };
  });