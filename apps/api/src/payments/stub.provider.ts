import { Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { CreateOrderResult, PaymentProvider, RefundResult, WebhookResult } from './payment-provider.interface';

interface StubEntity { id?: string; order_id?: string; status?: string; amount?: number; method?: string }

/**
 * Deterministic gateway for dev/CI. Orders are synthetic ids; webhooks are verified with
 * PAYMENT_WEBHOOK_SECRET exactly like the real HMAC, so the e2e suite exercises the SAME
 * signature + state-machine code path a production webhook would, with zero credentials.
 */
@Injectable()
export class StubPaymentProvider implements PaymentProvider {
  readonly name = 'stub';
  constructor(private readonly webhookSecret: string) {}

  async createOrder(input: {
    amountPaise: number;
    currency: string;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<CreateOrderResult> {
    void input;
    return { orderId: `stub_order_${randomBytes(8).toString('hex')}`, clientSecret: `stub_secret_${randomBytes(8).toString('hex')}` };
  }

  verifyWebhook(rawBody: Buffer, signature: string): WebhookResult | null {
    const expected = createHmac('sha256', this.webhookSecret).update(rawBody).digest();
    const given = Buffer.from(signature ?? '', 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    let obj: { event?: string; payload?: { payment?: { entity?: StubEntity } } };
    try {
      obj = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return null;
    }
    const e = obj.payload?.payment?.entity;
    if (!e?.id || !e?.order_id) return null;
    const status = e.status === 'captured' ? 'captured' : e.status === 'failed' ? 'failed' : e.status === 'pending' ? 'pending' : 'other';
    return {
      event: obj.event ?? 'unknown',
      providerPaymentId: e.id,
      providerOrderId: e.order_id,
      status,
      amountPaise: typeof e.amount === 'number' ? e.amount : 0,
      method: e.method,
    };
  }

  async refund(input: { providerPaymentId: string; amountPaise: number; reason?: string }): Promise<RefundResult> {
    void input;
    return { refundId: `stub_refund_${randomBytes(6).toString('hex')}`, status: 'processed' };
  }
}