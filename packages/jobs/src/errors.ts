/** Thrown by a handler when retrying cannot help (e.g. invalid input, blocked URL). */
export class PermanentJobError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PermanentJobError';
  }
}

export class JobTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Job timed out after ${String(timeoutMs)} ms`);
    this.name = 'JobTimeoutError';
  }
}
