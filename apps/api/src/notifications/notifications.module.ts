import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConsoleNotificationProvider } from './console.provider';
import { NOTIFICATION_PROVIDER } from './notification-provider.interface';
import { NotificationsService } from './notifications.service';

@Global()
@Module({
  providers: [
    NotificationsService,
    {
      provide: NOTIFICATION_PROVIDER,
      inject: [ConfigService],
      // Real FCM/SMS providers plug in here when creds are configured; console is the safe default.
      useFactory: () => new ConsoleNotificationProvider(),
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}