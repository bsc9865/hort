export interface Logger {
  info(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

/** Minimal structured logger writing one JSON line per entry to stdout/stderr. */
export const consoleLogger: Logger = {
  info(message, context) {
    console.log(
      JSON.stringify({ level: 'info', time: new Date().toISOString(), message, ...context }),
    );
  },
  error(message, context) {
    console.error(
      JSON.stringify({ level: 'error', time: new Date().toISOString(), message, ...context }),
    );
  },
};

export const silentLogger: Logger = {
  info: () => undefined,
  error: () => undefined,
};
