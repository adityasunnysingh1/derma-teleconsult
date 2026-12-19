import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DoctorsModule } from '../doctors/doctors.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PAYMENT_PROVIDER } from './payment-provider.interface';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { RazorpayPaymentProvider } from './razorpay.provider';
import { StubPaymentProvider } from './stub.provider';
import { WebhookController } from './webhook.controller';

@Module({
  imports: [DoctorsModule, NotificationsModule],
  controllers: [PaymentsController, WebhookController],
  providers: [
    PaymentsService,
    {
      provide: PAYMENT_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const keyId = config.get<string>('RAZORPAY_KEY_ID');
        const keySecret = config.get<string>('RAZORPAY_KEY_SECRET');
        const whSecret = config.get<string>('RAZORPAY_WEBHOOK_SECRET');
        if (keyId && keySecret && whSecret) {
          return new RazorpayPaymentProvider({ keyId, keySecret, webhookSecret: whSecret });
        }
        return new StubPaymentProvider(config.getOrThrow<string>('PAYMENT_WEBHOOK_SECRET'));
      },
    },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}