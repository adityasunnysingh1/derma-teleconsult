import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { IMAGE_LIMITS, imageUploadSchema } from '@derma/contracts';
import type { ImageUploadInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ImagesService } from './images.service';

@Controller()
@UseGuards(RolesGuard)
export class ImagesController {
  constructor(private readonly svc: ImagesService) {}

  @Roles('PATIENT')
  @Post('assessments/:id/images')
  @HttpCode(201)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: IMAGE_LIMITS.MAX_BYTES, files: 1 } }))
  async upload(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(imageUploadSchema)) body: ImageUploadInput,
    @UploadedFile() file: AuthedRequest['file'],
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: { status: (code: number) => void },
  ) {
    const result = await this.svc.upload(user, id, body.kind, file, req.ip);
    if (result.deduplicated) res.status(200);
    return result;
  }

  @Roles('PATIENT')
  @Get('assessments/:id/images')
  list(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.list(user, id);
  }

  // Authenticated any-role; MedicalAccessService decides (BR-02/BR-07).
  @Get('images/:id/content')
  async content(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: { variant?: string },
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: { set: (headers: Record<string, string>) => void },
  ) {
    const variant = query.variant === 'thumbnail' ? 'thumbnail' : 'original';
const { body, mimeType } = await this.svc.content(user, id, variant, req.ip);
    res.set({
      'Content-Type': mimeType,
      'Content-Length': String(body.length),
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(body);
  }

  @Roles('PATIENT')
  @Delete('images/:id')
  @HttpCode(200)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.remove(user, id, req.ip);
  }
}