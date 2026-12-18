import { ArgumentsHost, Catch, HttpException, HttpStatus } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

interface MaybeError {
  name?: string;
  code?: string;
}

/**
 * Upload-limit errors reach us in two shapes depending on platform-express internals:
 * a raw MulterError, or an already-wrapped HttpException(413). Normalize both to the
 * structured error contract so clients always see { code, message }.
 */
@Catch()
export class MulterExceptionFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const mapped = this.mapUploadError(exception);
    if (mapped) {
      const res = host
        .switchToHttp()
        .getResponse<{ status: (n: number) => { json: (b: unknown) => void } }>();
      res.status(mapped.status).json(mapped.body);
      return;
    }
    super.catch(exception, host);
  }

  private mapUploadError(
    exception: unknown,
  ): { status: number; body: { code: string; message: string } } | null {
    const e = exception as MaybeError;
    if (e?.name === 'MulterError') {
      if (e.code === 'LIMIT_FILE_SIZE') {
        return {
          status: HttpStatus.PAYLOAD_TOO_LARGE,
          body: { code: 'FILE_TOO_LARGE', message: 'Maximum image size is 10 MB' },
        };
      }
      return {
        status: HttpStatus.BAD_REQUEST,
        body: { code: 'UPLOAD_INVALID', message: `Upload rejected: ${e.code ?? 'unknown'}` },
      };
    }
    if (
      exception instanceof HttpException &&
      exception.getStatus() === HttpStatus.PAYLOAD_TOO_LARGE
    ) {
      return {
        status: HttpStatus.PAYLOAD_TOO_LARGE,
        body: { code: 'FILE_TOO_LARGE', message: 'Maximum image size is 10 MB' },
      };
    }
    return null;
  }
}