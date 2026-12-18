import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { ImageProcessingService } from './image-processing';
import { ImagesController } from './images.controller';
import { ImagesService } from './images.service';

@Module({
  imports: [StorageModule],
  controllers: [ImagesController],
  providers: [ImagesService, ImageProcessingService],
  exports: [ImagesService],
})
export class ImagesModule {}