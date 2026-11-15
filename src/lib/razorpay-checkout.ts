export type RazorpayResult = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type CheckoutOptions = {
  key: string; amount: number; currency: string; name: string; description: string; order_id: string;
  prefill: { name: string; email: string; contact: string };
  handler: (result: RazorpayResult) => void;
  modal: { ondismiss: () => void };
};
type RazorpayInstance = { open: () => void; on: (event: 'payment.failed', callback: (result: { error?: { description?: string } }) => void) => void };
declare global { interface Window { Razorpay?: new (options: CheckoutOptions) => RazorpayInstance } }

export async function loadRazorpay() {
  if (window.Razorpay) return window.Razorpay;
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    const timeout = window.setTimeout(() => { script.remove(); reject(new Error('Razorpay took too long to load. Please try again.')); }, 15000);
    script.onload = () => { window.clearTimeout(timeout); resolve(); };
    script.onerror = () => { window.clearTimeout(timeout); script.remove(); reject(new Error('Cannot load Razorpay. Please check your connection.')); };
    document.head.appendChild(script);
  });
  if (!window.Razorpay) throw new Error('Razorpay is unavailable. Please try again.');
  return window.Razorpay;
}