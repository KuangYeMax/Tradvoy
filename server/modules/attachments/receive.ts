// 流式接收一个 multipart 文件（busboy）：整个请求边收边数字节（超限立即中止，不看 Content-Length 是否可信），
// 文件写到临时目录；整张表单解析完、校验都过了才把临时文件交给调用方落盘。
// 解析出错、超限、客户端中途断开、写盘失败，都会删掉临时文件。
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import busboy from "busboy";
import { config } from "../../config.ts";
import { AppError } from "../../http/errors.ts";

export type FileCheck = { maxBytes: number; maxLabel: string };
export type Received = { fields: Record<string, string>; fileName: string; mime: string; size: number; tmpPath: string };

export const tmpDir = () => resolve(config.storageDir, ".tmp");
/** 上传时限：20MB 在 1Mbps 上约 160 秒，给到 5 分钟。 */
export const UPLOAD_TIMEOUT_MS = 5 * 60_000;
const invalid = (message: string) => new AppError("VALIDATION_FAILED", {}, [{ path: "file", message }]);

/**
 * check 在收到文件、开始写盘前调用（字段必须排在文件前面）：核对字段和目标记录权限，返回这个文件的大小上限。
 * maxRequest 是整个请求体的上限（文件上限 + 表单开销）。
 */
export type ReceiveOptions = {
  /** 整个上传的时限（毫秒）：慢速 / 卡住的连接到点就中止并释放 */
  timeoutMs: number;
  /** 中止时回调（写日志用）：原因、已收字节数 */
  onAbort?: (reason: string, bytes: number) => void;
};

export function receiveUpload(
  req: Request,
  maxRequest: number,
  check: (fields: Record<string, string>, mime: string) => Promise<FileCheck>,
  opts: ReceiveOptions = { timeoutMs: UPLOAD_TIMEOUT_MS },
): Promise<Received> {
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.startsWith("multipart/form-data") || !req.body) throw invalid("请用 multipart/form-data 上传");
  if (Number(req.headers.get("content-length") ?? 0) > maxRequest) throw new AppError("FILE_TOO_LARGE", { max: label(maxRequest) });
  return new Promise((ok, fail) => {
    const bb = busboy({ headers: { "content-type": ct }, limits: { files: 1, fields: 5, parts: 6, fieldSize: 200, fieldNameSize: 40 } });
    const src = Readable.fromWeb(req.body as never);
    const fields: Record<string, string> = {};
    let file: Promise<Omit<Received, "fields">> | null = null;
    let fileStream: Readable | null = null;
    let tmpPath: string | null = null;
    let settled = false;
    let total = 0;
    const stop = new AbortController(); // 失败时打断还在进行的写盘

    const timer = setTimeout(() => void failAll(new AppError("UPLOAD_TIMEOUT")), opts.timeoutMs);
    const failAll = async (e: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.onAbort?.(e instanceof AppError ? e.code : e instanceof Error ? e.message : String(e), total);
      src.unpipe();
      src.destroy();
      stop.abort();
      fileStream?.destroy();
      await file?.catch(() => undefined);
      if (tmpPath) await rm(tmpPath, { force: true });
      fail(e);
    };
    // 整个请求体的字节数：不管是文件、多余的文件还是字段，超过就停
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        total += chunk.length;
        cb(total > maxRequest ? new AppError("FILE_TOO_LARGE", { max: label(maxRequest) }) : null, chunk);
      },
    });

    bb.on("field", (name, value, info) => {
      if (info.nameTruncated || info.valueTruncated) return void failAll(invalid(`字段 ${name} 太长`));
      fields[name] = value;
    });
    bb.on("file", (name, stream, info) => {
      if (name !== "file" || file) return void stream.resume();
      fileStream = stream;
      stream.on("error", () => undefined); // 出错统一由 failAll 处理
      file = (async () => {
        const c = await check({ ...fields }, info.mimeType);
        if (settled) throw invalid("上传已中止");
        await mkdir(tmpDir(), { recursive: true });
        tmpPath = resolve(tmpDir(), randomUUID());
        let size = 0;
        const counter = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            size += chunk.length;
            cb(size > c.maxBytes ? new AppError("FILE_TOO_LARGE", { max: c.maxLabel }) : null, chunk);
          },
        });
        await pipeline(stream, counter, createWriteStream(tmpPath, { flags: "wx" }), { signal: stop.signal });
        return { fileName: info.filename?.slice(0, 255) || "file", mime: info.mimeType || "application/octet-stream", size, tmpPath };
      })();
      file.catch((e: unknown) => {
        stream.resume();
        void failAll(e);
      });
    });
    for (const ev of ["partsLimit", "filesLimit", "fieldsLimit"] as const) bb.on(ev, () => void failAll(invalid("表单项太多")));
    bb.on("close", () => {
      if (settled) return;
      if (!file) return void failAll(invalid("请选择文件"));
      file.then(
        (f) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          ok({ fields, ...f });
        },
        (e: unknown) => void failAll(e),
      );
    });
    bb.on("error", (e) => void failAll(e));
    meter.on("error", (e) => void failAll(e));
    src.on("error", () => void failAll(invalid("上传中断")));
    src.on("aborted", () => void failAll(invalid("上传中断")));
    src.pipe(meter).pipe(bb);
  });
}

function label(n: number): string {
  return `${Math.round(n / 1024 / 1024)}MB`;
}
