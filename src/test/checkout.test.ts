import { describe, expect, it } from 'vitest';
import { checkoutTotals, matchesPayment, verificationSchema } from '../lib/checkout';
import { verifyPaymentSignature } from '../lib/razorpay.server';

describe('Razorpay payment rules', () => {
  it('sends rupees as integer paise and preserves current shipping and tax', () => {
    expect(checkoutTotals(1999, 0, 'Standard Courier')).toEqual({ shippingCost: 0, tax: 159.92, total: 2158.92, amount: 215892 });
  });
  it('rejects amounts below the requested 100 paise minimum', () => {
    expect(() => checkoutTotals(150, 150, 'Standard Courier')).toThrow();
  });
  it('accepts only captured INR payments matching the stored order and amount', () => {
    const p = { order_id: 'order_123', amount: 215892, currency: 'INR', status: 'captured' };
    expect(matchesPayment(p, 'order_123', 215892)).toBe(true);
    for (const change of [{ status: 'authorized' }, { currency: 'USD' }, { amount: 100 }, { order_id: 'order_other' }]) expect(matchesPayment({ ...p, ...change }, 'order_123', 215892)).toBe(false);
  });
  it('requires all three Razorpay callback fields', () => {
    expect(verificationSchema.safeParse({ orderId: 1 }).success).toBe(false);
  });
  it('checks HMAC-SHA256 of the stored order ID and payment ID', async () => {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', encoder.encode('fixture-only-key'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const digest = await crypto.subtle.sign('HMAC', key, encoder.encode('order_123|pay_123'));
    const signature = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    expect(await verifyPaymentSignature('fixture-only-key', 'order_123', 'pay_123', signature)).toBe(true);
    expect(await verifyPaymentSignature('fixture-only-key', 'order_other', 'pay_123', signature)).toBe(false);
    expect(await verifyPaymentSignature('fixture-only-key', 'order_123', 'pay_123', '0'.repeat(64))).toBe(false);
  });
});