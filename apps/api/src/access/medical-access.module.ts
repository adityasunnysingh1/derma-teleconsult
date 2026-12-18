import { Global, Module } from '@nestjs/common';
import { MedicalAccessService } from './medical-access.service';

@Global()
@Module({ providers: [MedicalAccessService], exports: [MedicalAccessService] })
export class MedicalAccessModule {}