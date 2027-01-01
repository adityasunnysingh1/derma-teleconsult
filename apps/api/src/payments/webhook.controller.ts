import { Body, Controller, Headers, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { AuthedRequest } from '../auth/auth.types';
import { Public } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { PaymentsService } from './payments.service';

// req.rawBody is a Buffer populated by Nest when the app is created with { rawBody: true }.
interface RawBodyRequest extends AuthedRequest {
  rawBody?: Buffer;
}

@Controller('webhooks')
@UseGuards(RolesGuard)
export class WebhookController {
  constructor(private readonly svc: PaymentsService) {}

  // Truly public + no JWT: authenticity comes from the HMAC over the RAW bytes (BR-04).
  @Public()
  @Post('payment')
  @HttpCode(200)
  payment(@Req() req: RawBodyRequest, @Headers('x-razorpay-signature') signature: string, @Body() _body: unknown) {
    void _body; // parsed body intentionally ignored; verification uses rawBody only
    const raw = req.rawBody;
    // Razorpay sends an unsigned, empty-body probe POST when a webhook is saved or
    // updated. Acknowledge it with 200 WITHOUT touching payment state. Real events
    // always carry BOTH a body and x-razorpay-signature, so this cannot bypass BR-04:
    // state transitions happen only inside handleWebhook after HMAC verification.
    const hasSignature = !!signature;
    const hasBody = !!raw && raw.length > 0;
    if (!hasSignature || !hasBody) {
      return { ok: true, ignored: true, reason: 'unsigned_or_empty_probe' };
    }
    return this.svc.handleWebhook(raw, signature);
  }
}