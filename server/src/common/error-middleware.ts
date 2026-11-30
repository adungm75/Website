import type { ApiErrorBody } from '@app/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from './errors';
import type { Logger } from './logger';

/** Mounted after every router: whatever reaches it matched no route. */
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', 'Không tìm thấy đường dẫn này.'));
};

/** Errors raised by express.json() carry a `type` and an HTTP status. */
function isBodyParserError(err: unknown): err is { type: string; status: number } {
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as { type?: unknown }).type === 'string' &&
    (err as { type: string }).type.startsWith('entity.')
  );
}

function toAppError(err: unknown): AppError | undefined {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    return new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', details);
  }
  if (isBodyParserError(err)) {
    return err.type === 'entity.too.large'
      ? new AppError(413, 'VALIDATION_ERROR', 'Dữ liệu gửi lên quá lớn.')
      : new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không đọc được.');
  }
  return undefined;
}

/** Converts every error into `{ error: { code, message, details? } }` (section 9). */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    const known = toAppError(err);
    if (!known) {
      // Unexpected: log everything, tell the client nothing about the cause.
      // The path only: a query may carry a signed link (US-39).
      logger.error({ err, method: req.method, url: req.path }, 'unhandled request error');
    }
    const appError =
      known ?? new AppError(500, 'INTERNAL_ERROR', 'Đã có lỗi xảy ra ở máy chủ. Vui lòng thử lại.');

    const body: ApiErrorBody = {
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details !== undefined && { details: appError.details }),
      },
    };
    res.status(appError.status).json(body);
  };
}
