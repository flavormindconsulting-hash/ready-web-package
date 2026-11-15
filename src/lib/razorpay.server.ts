export async function razorpayRequest<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const key = process.env['LOVABLE_API_KEY'];
  const connectionKey = process.env['UDC_RAZORPAY_2_API_KEY'];
  if (!key || !connectionKey) throw new Error('Razorpay is not configured. Please contact support@henro.in.');
  const response = await fetch(`https://connector-gateway.lovable.dev/udc_razorpay_2/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'X-Connection-Api-Key': connectionKey, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : null,
  });
  if (!response.ok) {
    // Do not log the provider body: payment errors can contain customer data or credentials.
    console.error('Razorpay request failed', response.status);
    throw new Error(`Razorpay could not process this request (${response.status}). Please try again or contact support@henro.in.`);
  }
  return await response.json() as T;
}

export async function verifyPaymentSignature(secret: string, orderId: string, paymentId: string, signature: string) {
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const bytes = Uint8Array.from(signature.match(/.{2}/g) ?? [], (v) => parseInt(v, 16));
  return crypto.subtle.verify('HMAC', key, bytes, encoder.encode(`${orderId}|${paymentId}`));
}