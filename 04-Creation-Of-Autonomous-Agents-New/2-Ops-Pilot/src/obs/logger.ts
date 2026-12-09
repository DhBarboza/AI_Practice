import { z } from "zod";

const LogLevelSchema = z.enum(["info", "warn", "error"]);

export const LogMetadataSchema = z
  .object({
    type: z.string().trim().min(1),
    requestId: z.string().trim().min(1).optional(),
    node: z.string().trim().min(1).optional(),
    route: z.enum(["react", "plan-and-execute", "reflect", "team"]).optional(),
    tokens: z.number().int().nonnegative().nullable().optional(),
    httpStatus: z.number().int().min(100).max(599).optional(),
    durationMs: z.number().nonnegative().optional(),
    errorCategory: z.string().trim().min(1).optional(),
  })
  .strict();

export const LogRecordSchema = LogMetadataSchema.extend({
  timestamp: z.string().datetime(),
  level: LogLevelSchema,
}).strict();

export type LogMetadata = z.infer<typeof LogMetadataSchema>;
export type LogLevel = z.infer<typeof LogLevelSchema>;

export interface EventLogger {
  info(metadata: LogMetadata): void;
  warn(metadata: LogMetadata): void;
  error(metadata: LogMetadata): void;
}

export function createLogger(
  writeLine: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): EventLogger {
  function emit(level: LogLevel, metadata: LogMetadata): void {
    const record = LogRecordSchema.parse({
      ...LogMetadataSchema.parse(metadata),
      timestamp: new Date().toISOString(),
      level,
    });
    writeLine(JSON.stringify(record));
  }

  return {
    info: (metadata) => emit("info", metadata),
    warn: (metadata) => emit("warn", metadata),
    error: (metadata) => emit("error", metadata),
  };
}
