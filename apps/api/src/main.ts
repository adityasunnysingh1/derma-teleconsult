import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    rawBody: true, // required later for Razorpay webhook HMAC verification (BR-04)
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  // Render sits behind one proxy hop: needed for correct client IPs (throttling, audit).
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });

  const config = app.get(ConfigService);
  const origins = config
    .getOrThrow<string>('CORS_ORIGINS')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins.length > 0 ? origins : false, credentials: true });

  await app.listen(config.getOrThrow<number>('PORT'), '0.0.0.0');
}

void bootstrap();