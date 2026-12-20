import { Module } from '@nestjs/common';
import { ImageProcessingService } from '../images/image-processing';
import { StorageModule } from '../storage/storage.module';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

@Module({
  imports: [StorageModule],
  controllers: [ChatController],
  providers: [ChatService, ImageProcessingService],
  exports: [ChatService],
})
export class ChatModule {}