import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { AdminDoctorsController } from './admin-doctors.controller';
import { AdminDoctorsService } from './admin-doctors.service';

@Module({
  imports: [AuthModule],
  controllers: [AdminAuthController, AdminDoctorsController],
  providers: [AdminAuthService, AdminDoctorsService],
})
export class AdminModule {}