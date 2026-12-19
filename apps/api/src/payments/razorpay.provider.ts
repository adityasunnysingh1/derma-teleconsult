import { Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { CreateOrderResult, PaymentProvider, RefundResult, WebhookResult } from './payment-provider.interface';

export interface RazorpayOptions {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  baseUrl?: string;
}

interface RzPaymentEntity {
  id?: string;
  order_id?: string;
  status?: string;
  amount?: number;
  method?: string;
}

/** Real gateway (FR-14 UPI/cards/netbanking via Razorpay). Only constructed when creds exist. */
@Injectable()
export class RazorpayPaymentProvider implements PaymentProvider {
  readonly name = 'razorpay';
  private readonly base: string;
  private readonly auth: string;

  constructor(private readonly opts: RazorpayOptions) {
    this.base = opts.baseUrl ?? 'https://api.razorpay.com/v1';
    this.auth = 'Basic ' + Buffer.from(`${opts.keyId}:${opts.keySecret}`).toString('base64');
  }

  async createOrder(input: {
    amountPaise: number;
    currency: string;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<CreateOrderResult> {
    const res = await fetch(`${this.base}/orders`, {
      method: 'POST',
      headers: { Authorization: this.auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.receipt,
        notes: input.notes,
      }),
    });
    if (!res.ok) throw new Error(`razorpay order failed: ${res.status} ${await res.text()}`);
    const json = (await res.json()) as { id?: string; contents?: string };
    if (!json.id) throw new Error('razorpay order missing id');
    return { orderId: json.id, clientSecret: json.contents };
  }

  verifyWebhook(rawBody: Buffer, signature: string): WebhookResult | null {
    const expected = createHmac('sha256', this.opts.webhookSecret).update(rawBody).digest();
    const given = Buffer.from(signature ?? '', 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    let obj: { event?: string; payload?: { payment?: { entity?: RzPaymentEntity } } };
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
    const res = await fetch(`${this.base}/payments/${input.providerPaymentId}/refund`, {
      method: 'POST',
      headers: { Authorization: this.auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: input.amountPaise, notes: input.reason ? { reason: input.reason } : {} }),
    });
    if (!res.ok) throw new Error(`razorpay refund failed: ${res.status} ${await res.text()}`);
    const json = (await res.json()) as { id?: string; status?: string };
    return { refundId: json.id ?? `rf_${randomBytes(6).toString('hex')}`, status: json.status ?? 'processed' };
  }
}