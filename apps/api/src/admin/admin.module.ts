import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminAnalyticsController } from './admin-analytics.controller';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { AdminDoctorsController } from './admin-doctors.controller';
import { AdminDoctorsService } from './admin-doctors.service';

// Analytics lives here so app.module.ts stays untouched. PrismaService/AuditService are global.
@Module({
  imports: [AuthModule],
  controllers: [AdminAuthController, AdminDoctorsController, AdminAnalyticsController],
  providers: [AdminAuthService, AdminDoctorsService, AdminAnalyticsService],
})
export class AdminModule {}