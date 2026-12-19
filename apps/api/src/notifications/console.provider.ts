import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { NotificationProvider, SendInput, SendResult } from './notification-provider.interface';

@Injectable()
export class ConsoleNotificationProvider implements NotificationProvider {
  readonly name = 'console';
  async send(input: SendInput): Promise<SendResult> {
    // In test env this is silent; in dev it prints. The DB Notification row is the source of truth.
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[notify:${input.channel}] ${input.template} -> ${input.userId}`, JSON.stringify(input.payload));
    }
    return { providerMessageId: `msg_${randomBytes(6).toString('hex')}` };
  }
}