import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppointmentsModule } from '../appointments/appointments.module';
import { FollowUpsController } from './followups.controller';
import { FollowUpsService } from './followups.service';
import { RemindersScheduler } from './reminders.scheduler';

// AppointmentsModule exports AppointmentsService (verified), so BR-06 booking is reused.
// ScheduleModule.forRoot() is co-located with RemindersScheduler so the @Cron is discovered;
// it is deliberately NOT in app.module.ts, keeping the root module (booted by every e2e) untouched.
@Module({
  imports: [AppointmentsModule, ScheduleModule.forRoot()],
  controllers: [FollowUpsController],
  providers: [FollowUpsService, RemindersScheduler],
  exports: [FollowUpsService],
})
export class FollowUpsModule {}