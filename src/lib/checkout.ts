import { z } from 'zod';

export const checkoutSchema = z.object({
  attemptId: z.string().uuid(),
  customerName: z.string().trim().min(2).max(120),
  customerEmail: z.string().trim().email().max(254),
  customerPhone: z.string().trim().max(30),
  shippingAddress: z.string().trim().min(5).max(500),
  shippingCity: z.string().trim().min(1).max(100),
  shippingPostalCode: z.string().trim().min(3).max(20),
  shippingCountry: z.string().trim().min(2).max(80),
  shippingMethod: z.enum(['Standard Courier', 'Express Priority Courier', 'White Glove Atelier Delivery']),
  promoCode: z.string().trim().max(32).nullable(),
  items: z.array(z.object({
    productId: z.number().int().positive(),
    quantity: z.number().int().min(1).max(100),
    size: z.enum(['S', 'M', 'L', 'XL', 'XXL']),
    color: z.string().trim().min(1).max(80),
  })).min(1).max(100),
});

export const verificationSchema = z.object({
  orderId: z.number().int().positive(),
  attemptId: z.string().uuid(),
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/).max(80),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/).max(80),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});

export function checkoutTotals(subtotal: number, discount: number, method: string) {
  const shippingCost = method === 'White Glove Atelier Delivery' ? 25 : method === 'Express Priority Courier' ? 15 : subtotal >= 150 ? 0 : 15;
  const tax = Math.round((subtotal - discount) * 0.08 * 100) / 100;
  const amount = Math.round((subtotal - discount + shippingCost + tax) * 100);
  if (!Number.isSafeInteger(amount) || amount < 100) throw new Error('The payment amount must be at least ₹1.');
  return { shippingCost, tax, total: amount / 100, amount };
}

export function matchesPayment(payment: { order_id: string; amount: number; currency: string; status: string }, orderId: string, amount: number) {
  return payment.order_id === orderId && payment.amount === amount && payment.currency === 'INR' && payment.status === 'captured';
}