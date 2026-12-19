export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export interface CreateOrderResult {
  orderId: string;          // provider order id (unique key on Payment)
  clientSecret?: string;    // Razorpay checkout secret; undefined for stub
}

export interface WebhookResult {
  event: string;            // e.g. 'payment.captured' | 'payment.failed'
  providerPaymentId: string;
  providerOrderId: string;
  status: 'captured' | 'failed' | 'pending' | 'other';
  amountPaise: number;      // server-truth amount from the provider payload
  method: string | undefined;
}

export interface RefundResult {
  refundId: string;
  status: string;
}

/**
 * Single seam between our money logic and the gateway. The in-memory stub is selected
 * whenever RAZORPAY_* creds are absent, so CI/e2e run with zero payment credentials and
 * sign webhooks deterministically with PAYMENT_WEBHOOK_SECRET.
 */
export interface PaymentProvider {
  readonly name: string;
  createOrder(input: {
    amountPaise: number;
    currency: string;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<CreateOrderResult>;
  // Returns null when the HMAC signature does not match the raw bytes (never trust body alone).
  verifyWebhook(rawBody: Buffer, signature: string): WebhookResult | null;
  refund(input: { providerPaymentId: string; amountPaise: number; reason?: string }): Promise<RefundResult>;
}