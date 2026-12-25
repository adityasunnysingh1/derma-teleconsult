import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminAnalyticsController } from './admin-analytics.controller';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { AdminDoctorsController } from './admin-doctors.controller';
import { AdminDoctorsService } from './admin-doctors.service';
import { AdminReportsController } from './admin-reports.controller';
import { AdminReportsService } from './admin-reports.service';

// Analytics/reports live here so app.module.ts stays untouched. PrismaService/AuditService are global.
@Module({
  imports: [AuthModule],
  controllers: [AdminAuthController, AdminDoctorsController, AdminAnalyticsController, AdminReportsController],
  providers: [AdminAuthService, AdminDoctorsService, AdminAnalyticsService, AdminReportsService],
})
export class AdminModule {}
