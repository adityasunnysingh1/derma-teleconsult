import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module';
import { FollowUpsController } from './followups.controller';
import { FollowUpsService } from './followups.service';

// AppointmentsModule exports AppointmentsService (verified), so BR-06 booking is reused.
// PrismaService / AuditService / NotificationsService are globally provided.
@Module({
  imports: [AppointmentsModule],
  controllers: [FollowUpsController],
  providers: [FollowUpsService],
  exports: [FollowUpsService],
})
export class FollowUpsModule {}