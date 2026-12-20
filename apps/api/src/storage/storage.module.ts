import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import path from 'node:path';
import { LocalStorageDriver } from './local-storage.driver';
import { S3StorageDriver } from './s3-storage.driver';
import { STORAGE } from './storage.types';

@Global()
@Module({
  providers: [
    {
      provide: STORAGE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        if (config.getOrThrow<string>('STORAGE_DRIVER') === 's3') {
          return new S3StorageDriver({
            bucket: config.getOrThrow<string>('S3_BUCKET'),
            region: config.getOrThrow<string>('S3_REGION'),
            endpoint: config.get<string>('S3_ENDPOINT'),
            accessKeyId: config.getOrThrow<string>('S3_ACCESS_KEY_ID'),
            secretAccessKey: config.getOrThrow<string>('S3_SECRET_ACCESS_KEY'),
            forcePathStyle: config.getOrThrow<boolean>('S3_FORCE_PATH_STYLE'),
          });
        }
        return new LocalStorageDriver(path.resolve(config.getOrThrow<string>('STORAGE_LOCAL_DIR')));
      },
    },
  ],
  exports: [STORAGE],
})
export class StorageModule {}