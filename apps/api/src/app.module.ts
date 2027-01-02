import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { MedicalAccessModule } from './access/medical-access.module';
import { AdminModule } from './admin/admin.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { JWT_AUDIENCE, JWT_ISSUER } from './auth/auth.constants';
import { AvailabilityModule } from './availability/availability.module';
import { MulterExceptionFilter } from './common/multer-exception.filter';
import { FollowUpsModule } from './followups/followups.module';
import { ReviewsModule } from './reviews/reviews.module';
import { DiscoveryModule } from './discovery/discovery.module';
import { ChatModule } from './chat/chat.module';
import { ConsultationsModule } from './consultations/consultations.module';
import { PrescriptionsModule } from './prescriptions/prescriptions.module';
import { AdminInvitesModule } from './admin-invites/admin-invites.module';
import { validateEnv } from './config/env.validation';
import { DoctorsModule } from './doctors/doctors.module';
import { HealthModule } from './health/health.module';
import { ImagesModule } from './images/images.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PatientsModule } from './patients/patients.module';
import { PaymentsModule } from './payments/payments.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
      AdminInvitesModule,
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../../.env', '.env'], validate: validateEnv }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const env = config.getOrThrow<string>('NODE_ENV');
        return {
          pinoHttp: {
            level: env === 'test' ? 'silent' : env === 'development' ? 'debug' : 'info',
            redact: { paths: ['req.headers.authorization', 'req.headers.cookie'], censor: '[REDACTED]' },
            autoLogging: { ignore: (req) => req.url === '/health' },
            transport: env === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
          },
        };
      },
    }),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: { issuer: JWT_ISSUER, audience: JWT_AUDIENCE, expiresIn: '15m' },
      }),
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    AuditModule,
    MedicalAccessModule,
    NotificationsModule,
    HealthModule,
    AuthModule,
    DoctorsModule,
    AdminModule,
    AvailabilityModule,
    AppointmentsModule,
    PatientsModule,
    AssessmentsModule,
    ImagesModule,
    PaymentsModule,
    ConsultationsModule,
    ChatModule,
    DiscoveryModule,
    ReviewsModule,
    FollowUpsModule,
    PrescriptionsModule,
  ],
  providers: [
    ThrottlerGuard,
    { provide: APP_GUARD, useExisting: ThrottlerGuard },
    { provide: APP_FILTER, useClass: MulterExceptionFilter },
  ],
})
export class AppModule {}