import { Injectable, NotFoundException } from '@nestjs/common';
import type { S3Client } from '@aws-sdk/client-s3';
import type { StorageDriver } from './storage.types';

export interface S3Options {
  bucket: string;
  region: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

/** Works with AWS S3 (ap-south-1) and Cloudflare R2 (endpoint + region 'auto'). */
@Injectable()
export class S3StorageDriver implements StorageDriver {
  readonly name = 's3';
  private client?: S3Client;

  constructor(private readonly opts: S3Options) {}

  // Lazy load so local/test runs never pay the SDK import cost.
  private async sdk() {
    const mod = await import('@aws-sdk/client-s3');
    if (!this.client) {
      this.client = new mod.S3Client({
        region: this.opts.region,
        endpoint: this.opts.endpoint || undefined,
        forcePathStyle: this.opts.forcePathStyle,
        credentials: {
          accessKeyId: this.opts.accessKeyId,
          secretAccessKey: this.opts.secretAccessKey,
        },
      });
    }
    return { mod, client: this.client };
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const { mod, client } = await this.sdk();
    await client.send(
      new mod.PutObjectCommand({
        Bucket: this.opts.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'private, max-age=0, no-store',
      }),
    );
  }

  async get(key: string): Promise<Buffer> {
    const { mod, client } = await this.sdk();
    try {
      const res = await client.send(new mod.GetObjectCommand({ Bucket: this.opts.bucket, Key: key }));
      if (!res.Body) throw new Error('empty body');
      const bytes = await res.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch {
      throw new NotFoundException({ code: 'IMAGE_CONTENT_MISSING', message: 'Stored object not found' });
    }
  }

  async delete(key: string): Promise<void> {
    const { mod, client } = await this.sdk();
    try {
      await client.send(new mod.DeleteObjectCommand({ Bucket: this.opts.bucket, Key: key }));
    } catch {
      // Idempotent delete.
    }
  }
}