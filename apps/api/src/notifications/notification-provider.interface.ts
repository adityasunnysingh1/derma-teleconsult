import type { NotificationChannel } from '@prisma/client';

export const NOTIFICATION_PROVIDER = Symbol('NOTIFICATION_PROVIDER');

export interface SendInput {
  userId: string;
  channel: NotificationChannel;
  template: string;
  payload: Record<string, unknown>;
}
export interface SendResult { providerMessageId: string }

/** Push/SMS/Email seam. Console stub records to stdout so CI needs no messaging creds. */
export interface NotificationProvider {
  readonly name: string;
  send(input: SendInput): Promise<SendResult>;
}