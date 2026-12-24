import {
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { Metadata as SharpType_Metadata } from 'sharp';
import { IMAGE_LIMITS } from '@derma/contracts';

export interface ProcessedImage {
  original: Buffer;
  thumbnail: Buffer;
  width: number;
  height: number;
  thumbWidth: number;
  thumbHeight: number;
  sizeBytes: number;
  sha256: string;
  mimeType: 'image/jpeg';
}

// Trust the bytes, never the client-declared mimetype (NFR-13).
function sniff(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return 'png';
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'webp';
  }
  return null;
}

@Injectable()
export class ImageProcessingService {
  async process(input: Buffer): Promise<ProcessedImage> {
    if (input.length < IMAGE_LIMITS.MIN_BYTES) {
      throw new BadRequestException({ code: 'FILE_TOO_SMALL', message: 'Image file is too small to be valid' });
    }
    if (input.length > IMAGE_LIMITS.MAX_BYTES) {
      throw new PayloadTooLargeException({ code: 'FILE_TOO_LARGE', message: 'Maximum image size is 10 MB' });
    }
    if (!sniff(input)) {
      throw new UnsupportedMediaTypeException({
        code: 'UNSUPPORTED_IMAGE_TYPE',
        message: 'Only JPEG, PNG or WebP images are accepted. Convert HEIC to JPEG on the device.',
      });
    }

    const decodeOpts = { failOn: 'error' as const, limitInputPixels: IMAGE_LIMITS.MAX_INPUT_PIXELS };
    let meta: SharpType_Metadata;
    try {
      meta = await sharp(input, decodeOpts).metadata();
    } catch {
      throw new BadRequestException({ code: 'IMAGE_DECODE_FAILED', message: 'Image is corrupt or unreadable' });
    }

    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    if (w < IMAGE_LIMITS.MIN_EDGE || h < IMAGE_LIMITS.MIN_EDGE) {
      throw new BadRequestException({
        code: 'IMAGE_TOO_SMALL',
        message: `Images must be at least ${IMAGE_LIMITS.MIN_EDGE}x${IMAGE_LIMITS.MIN_EDGE} pixels`,
      });
    }
    if (w > IMAGE_LIMITS.MAX_EDGE || h > IMAGE_LIMITS.MAX_EDGE) {
      throw new BadRequestException({
        code: 'IMAGE_TOO_LARGE',
        message: `Images must be at most ${IMAGE_LIMITS.MAX_EDGE} pixels per edge`,
      });
    }

    try {
      // .rotate() applies EXIF orientation; re-encoding drops ALL metadata (EXIF/GPS/XMP).
      const base = sharp(input, decodeOpts).rotate();
      const original = await base
        .clone()
        .resize({
          width: IMAGE_LIMITS.OUTPUT_MAX_EDGE,
          height: IMAGE_LIMITS.OUTPUT_MAX_EDGE,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality: 92, chromaSubsampling: '4:4:4', mozjpeg: true })
        .toBuffer();
      const thumbnail = await base
        .clone()
        .resize({
          width: IMAGE_LIMITS.THUMB_MAX_EDGE,
          height: IMAGE_LIMITS.THUMB_MAX_EDGE,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality: 80 })
        .toBuffer();

      const om = await sharp(original).metadata();
      const tm = await sharp(thumbnail).metadata();
      return {
        original,
        thumbnail,
        width: om.width ?? w,
        height: om.height ?? h,
        thumbWidth: tm.width ?? 0,
        thumbHeight: tm.height ?? 0,
        sizeBytes: original.length,
        sha256: createHash('sha256').update(original).digest('hex'),
        mimeType: 'image/jpeg',
      };
    } catch {
      throw new BadRequestException({ code: 'IMAGE_PROCESS_FAILED', message: 'Could not process the image' });
    }
  }
}