import type { CommonErrorCode } from '@app/shared';

/**
 * An error the client is allowed to see. `message` is Vietnamese and shown as is;
 * anything else thrown inside a request becomes a generic 500.
 */
export class AppError extends Error {
  readonly status: number;
  /** A common code, or a domain code defined by the module that enforces the rule. */
  readonly code: CommonErrorCode | (string & {});
  readonly details?: unknown;

  constructor(
    status: number,
    code: CommonErrorCode | (string & {}),
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
