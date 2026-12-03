// 统一错误类型。业务代码只抛 AppError；数据库约束错误在这里翻译成稳定错误码。只在系统边界（app.onError）捕获。
import { errorCatalog, errorMessage, type ErrorBody, type ErrorCode } from "../../shared/errors.ts";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly params: Record<string, string>;
  readonly details?: { path: string; message: string }[];
  constructor(code: ErrorCode, params: Record<string, string> = {}, details?: { path: string; message: string }[]) {
    super(code);
    this.code = code;
    this.params = params;
    this.details = details;
  }
  get status(): number {
    return errorCatalog[this.code].status;
  }
}

type PgError = { code?: string; message?: string; detail?: string; constraint?: string; column?: string };

const raisedCodes = new Set<string>(Object.keys(errorCatalog));

/** 把数据库错误翻译成 AppError；不认识的原样返回（由边界记日志、回 INTERNAL）。 */
export function fromDatabase(e: unknown): unknown {
  const pe = e as PgError;
  if (!pe || typeof pe.code !== "string") return e;
  if (pe.code === "P0001" && pe.message && raisedCodes.has(pe.message)) return new AppError(pe.message as ErrorCode);
  if (pe.code === "23505") return new AppError("CONFLICT", { field: fieldOf(pe.constraint) });
  if (pe.code === "23503") {
    const referenced = /is still referenced/.test(pe.detail ?? "") || /^update or delete on table/.test(pe.message ?? "");
    return referenced ? new AppError("STILL_REFERENCED") : new AppError("REFERENCE_INVALID", { field: fieldOf(pe.constraint) });
  }
  if (pe.code === "23514" || pe.code === "22P02" || pe.code === "23502") return new AppError("VALIDATION_FAILED");
  if (pe.code === "42501") return new AppError("NOT_FOUND"); // 行级安全拒绝写入：对调用人表现为找不到
  return e;
}

function fieldOf(constraint?: string): string {
  return constraint?.replace(/^[a-z_]+?_(.+?)_(fkey|key)$/, "$1") ?? "";
}

export function errorBody(err: AppError, locale: string, requestId: string): ErrorBody {
  return {
    error: {
      code: err.code,
      message: errorMessage(err.code, locale, err.params),
      requestId,
      ...(err.details
        ? {
            details:
              err.code === "REFERENCE_INVALID" && !locale.startsWith("zh")
                ? err.details.map((detail) => ({ ...detail, message: "Select an available record." }))
                : err.details,
          }
        : {}),
    },
  };
}
