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
  // Razorpay's webhook save-probe can POST a non-object or non-JSON body with a JSON
  // content-type. The global JSON parser rejects those with 400 BEFORE the controller
  // runs, which blocks saving the webhook. Capture the exact bytes here (HMAC needs them
  // verbatim), mark the body consumed so the global parser skips it, and expose a
  // best-effort parsed object. Oversized bodies are ignored, never processed.
  app.use(
    '/api/v1/webhooks/payment',
    (
      req: {
        body?: unknown;
        rawBody?: Buffer;
        _body?: boolean;
        on(event: string, listener: (chunk: Buffer) => void): void;
      },
      _res: unknown,
      next: () => void,
    ) => {
      void _res;
      const chunks: Buffer[] = [];
      let size = 0;
      let oversized = false;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 1_000_000) { oversized = true; return; }
        chunks.push(chunk);
      });
      req.on('end', () => {
        const raw = oversized ? Buffer.alloc(0) : Buffer.concat(chunks);
        req.rawBody = raw;
        req._body = true;
        try {
          req.body = raw.length > 0 ? (JSON.parse(raw.toString('utf8')) as unknown) : {};
        } catch {
          req.body = {};
        }
        next();
      });
      req.on('error', () => next());
    },
  );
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