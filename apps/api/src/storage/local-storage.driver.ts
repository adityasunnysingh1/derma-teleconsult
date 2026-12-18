import { Injectable, NotFoundException } from '@nestjs/common';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { StorageDriver } from './storage.types';

/**
 * Dev/CI driver: no cloud credentials required, fully deterministic in tests.
 * Keys are always server-generated; the guard below is defence in depth.
 */
@Injectable()
export class LocalStorageDriver implements StorageDriver {
  readonly name = 'local';

  constructor(private readonly baseDir: string) {}

  private resolve(key: string): string {
    if (!key || key.includes('..') || key.startsWith('/') || key.startsWith('\\') || key.includes(':')) {
      throw new Error('Invalid storage key');
    }
    return path.join(this.baseDir, key);
  }

  async put(key: string, body: Buffer): Promise<void> {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
  }

  async get(key: string): Promise<Buffer> {
    try {
      return await readFile(this.resolve(key));
    } catch {
      throw new NotFoundException({ code: 'IMAGE_CONTENT_MISSING', message: 'Stored object not found' });
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(this.resolve(key));
    } catch {
      // Idempotent: a missing object is already deleted.
    }
  }
}