import { Module } from '@nestjs/common';
import { DoctorsModule } from '../doctors/doctors.module';
import { AvailabilityController } from './availability.controller';
import { AvailabilityService } from './availability.service';
import { CatalogController } from './catalog.controller';
import { FeesController } from './fees.controller';

@Module({
  imports: [DoctorsModule],
  controllers: [AvailabilityController, FeesController, CatalogController],
  providers: [AvailabilityService],
  exports: [AvailabilityService],
})
export class AvailabilityModule {}