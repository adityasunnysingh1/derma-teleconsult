import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createPaymentOrderSchema, refundPaymentSchema } from '@derma/contracts';
import type { CreatePaymentOrderInput, RefundPaymentInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PaymentsService } from './payments.service';

@Controller()
@UseGuards(RolesGuard)
export class PaymentsController {
  constructor(private readonly svc: PaymentsService) {}

  // FR-12/14: patient initiates payment for a held slot; amount is priced server-side.
  @Roles('PATIENT')
  @Post('appointments/:id/payment-order')
  @HttpCode(201)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  createOrder(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createPaymentOrderSchema)) body: CreatePaymentOrderInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.createOrder(user, id, body, req.ip);
  }

  // FR-15: any authenticated role reaches the service; ownership/admin enforced there.
  @Get('payments/:id')
  status(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getStatus(user, id);
  }

  @Roles('ADMIN')
  @Post('payments/:id/refund')
  @HttpCode(200)
  refund(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(refundPaymentSchema)) body: RefundPaymentInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.refund(user, id, body, req.ip);
  }
}