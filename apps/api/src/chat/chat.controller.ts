import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CHAT_LIMITS, chatListQuerySchema, chatTextSchema, historyQuerySchema, imageVariantSchema, requestImagesSchema } from '@derma/contracts';
import type { ChatListQuery, ChatTextInput, HistoryQuery, RequestImagesInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ChatService } from './chat.service';

@Controller()
@UseGuards(RolesGuard)
export class ChatController {
  constructor(private readonly svc: ChatService) {}

  @Get('consultations/history')
  history(@CurrentUser() u: AuthUser, @Query(new ZodValidationPipe(historyQuerySchema)) q: HistoryQuery) { return this.svc.history(u, q); }

  @Post('consultations/:id/messages')
  @HttpCode(201)
  sendText(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(chatTextSchema)) b: ChatTextInput, @Req() r: AuthedRequest) {
    return this.svc.sendText(u, id, b.text, r.ip);
  }

  @Post('consultations/:id/attachments')
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: CHAT_LIMITS.MAX_BYTES, files: 1 } }))
  sendAttachment(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: AuthedRequest['file'], @Req() r: AuthedRequest) {
    return this.svc.sendAttachment(u, id, file, r.ip);
  }

  @Get('consultations/:id/messages')
  list(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodValidationPipe(chatListQuerySchema)) q: ChatListQuery) {
    return this.svc.listMessages(u, id, q);
  }

  @Roles('DOCTOR')
  @Post('consultations/:id/request-images')
  @HttpCode(201)
  requestImages(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(requestImagesSchema)) b: RequestImagesInput, @Req() r: AuthedRequest) {
    return this.svc.requestImages(u, id, b.note, r.ip);
  }

  @Get('chat/attachments/:id/content')
  async content(
    @CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(imageVariantSchema)) variant: 'original' | 'thumbnail',
    @Req() r: AuthedRequest, @Res({ passthrough: true }) res: { set: (h: Record<string, string>) => void },
  ) {
    const { body, mimeType } = await this.svc.attachmentContent(u, id, variant, r.ip);
    res.set({ 'Content-Type': mimeType, 'Content-Length': String(body.length), 'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(body);
  }
}