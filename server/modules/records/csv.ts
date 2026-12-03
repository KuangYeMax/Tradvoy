// CSV 文件按批生成，不在内存里保留全部记录。先生成完再交付，失败无半个「成功」文件。
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { csvMaxBytes, type CsvObject } from "../../../shared/csv-export.ts";
import { AppError } from "../../http/errors.ts";

export function csvCell(value: unknown): string {
  const text = value == null ? "" : value instanceof Date ? value.toISOString() : typeof value === "object" ? JSON.stringify(value) : String(value);
  // 内置数值仍是数值；字符串首部不能被表格软件解释为公式。
  const safe = typeof value !== "number" && /^[\s\uFEFF]*[=+@\-\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/u.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export const csvLine = (values: unknown[]) => values.map(csvCell).join(",") + "\r\n";

const EXPORT_MS = 45_000;

const MAX_ACTIVE = 4;
let active = 0;

async function tempHandle() {
  const dir = await mkdtemp(join(tmpdir(), "tradvoy-export-"));
  const file = await open(join(dir, "file"), "w+", 0o600).catch(async (error: unknown) => {
    await rm(dir, { recursive: true, force: true });
    throw error;
  });
  try {
    // Linux 上移除名称后由当前文件描述符访问；进程结束时系统回收，不留下明文文件。
    await rm(dir, { recursive: true, force: true });
    return file;
  } catch (error) {
    await file.close();
    throw error;
  }
}

export async function csvDownload(
  signal: AbortSignal,
  write: (append: (text: string) => Promise<void>) => Promise<void>,
  filename: `${CsvObject}.csv` = "leads.csv",
): Promise<Response> {
  if (active >= MAX_ACTIVE) throw new AppError("RATE_LIMITED");
  active++;
  let transferred = false;
  const release = () => {
    active--;
  };
  try {
    signal.throwIfAborted();
    const file = await tempHandle();
    let size = 0;
    const deadline = Date.now() + EXPORT_MS;
    try {
      await write(async (text) => {
        signal.throwIfAborted();
        if (Date.now() > deadline) throw new AppError("EXPORT_TIMEOUT");
        size += Buffer.byteLength(text);
        if (size > csvMaxBytes) throw new AppError("FILE_TOO_LARGE", { max: "32 MiB" });
        await file.writeFile(text, "utf8");
      });
      signal.throwIfAborted();
      if (Date.now() > deadline) throw new AppError("EXPORT_TIMEOUT");
      const body = file.createReadStream({ start: 0, autoClose: true });
      const response = new Response(Readable.toWeb(body) as ReadableStream, {
        headers: {
          "cache-control": "private, no-store",
          "content-disposition": `attachment; filename="${filename}"`,
          "content-length": String(size),
          "content-type": "text/csv; charset=utf-8",
          "x-content-type-options": "nosniff",
        },
      });
      body.once("close", release);
      transferred = true;
      return response;
    } catch (error) {
      await file.close();
      throw error;
    }
  } finally {
    if (!transferred) release();
  }
}
