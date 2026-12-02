// 附件存储（MT-08）：文件放在 存储目录/公司编号/年月/随机名，路径不含用户给的文件名；下载时按当前公司（行级安全）校验。
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { dirname, resolve } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import busboy from "busboy";
import { config } from "../../config.ts";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv, Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { defineRoute, json, z } from "../../http/openapi.ts";
import type { ObjectKey } from "../../../shared/permissions.ts";
import { inTenant, type Trx } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import type { Deps } from "../deps.ts";
import { getRecord } from "../records/repo.ts";
import { assertCanEdit, viewFilter } from "../records/scope.ts";

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_BYTES = MAX_UPLOAD_BYTES;
const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/svg+xml"]);
const tags = ["附件"];
const UploadObject = z.enum(["leads", "companies", "contacts", "opportunities", "tasks", "comments", "tenant-logo"]);
const Attachment = z
  .object({
    id: z.string(),
    object: z.string(),
    recordId: z.string().nullable(),
    fileName: z.string(),
    mime: z.string(),
    size: z.number(),
    createdAt: z.string(),
  })
  .openapi("Attachment");

const upload = defineRoute({
  method: "post",
  path: "/v1/attachments",
  tags,
  summary: "上传附件（单个文件最大 20MB；公司 Logo 只收图片、最大 2MB）。表单字段 object、recordId 须排在 file 前面",
  request: {
    body: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: z.object({
            file: z.any().openapi({ type: "string", format: "binary" }),
            object: UploadObject,
            recordId: z.uuid().optional(),
          }),
        },
      },
    },
  },
  responses: { 201: json(z.object({ data: Attachment })) },
});
const download = defineRoute({
  method: "get",
  path: "/v1/attachments/{id}/download",
  tags,
  summary: "下载附件",
  request: { params: z.object({ id: z.uuid() }) },
  responses: { 200: { description: "文件内容", content: { "application/octet-stream": { schema: z.any().openapi({ type: "string", format: "binary" }) } } } },
});

const RECORD_OBJECTS = new Set(["leads", "companies", "contacts", "opportunities", "tasks"]);

/**
 * 附件跟着它挂的记录走权限（公司内的角色范围，不只是公司隔离）：
 * 记录附件——看得到记录才能下载，能改记录才能上传；评论附件——看得到评论所在记录才能下载，只能给自己的评论上传；
 * 公司 Logo——管理员上传，本公司都能看。
 */
async function assertAccess(trx: Trx, auth: Auth & { tenantId: string }, object: string, recordId: string | null, mode: "read" | "write"): Promise<void> {
  if (object === "tenant-logo") {
    if (mode === "write" && (!auth.permissions.admin || recordId)) throw new AppError("FORBIDDEN");
    return;
  }
  if (!recordId) throw new AppError("VALIDATION_FAILED", {}, [{ path: "recordId", message: "请指定附件所属的记录" }]);
  if (RECORD_OBJECTS.has(object)) {
    const row = await getRecord(trx, object as ObjectKey, recordId, viewFilter(auth, object as ObjectKey) as never);
    if (mode === "write") assertCanEdit(auth, object as ObjectKey, row as { owner_id: string; created_by: string });
    return;
  }
  if (object === "comments") {
    const cm = await trx
      .selectFrom("app.comments")
      .select(["object", "record_id", "created_by"])
      .where("id", "=", recordId)
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    if (!cm || !RECORD_OBJECTS.has(cm.object)) throw new AppError("NOT_FOUND");
    await getRecord(trx, cm.object as ObjectKey, cm.record_id, viewFilter(auth, cm.object as ObjectKey) as never);
    if (mode === "write" && cm.created_by !== auth.userId) throw new AppError("FORBIDDEN");
    return;
  }
  throw new AppError("NOT_FOUND");
}

export function attachmentRoutes(app: OpenAPIHono<AppEnv>, { db }: Deps): void {
  // 上传走流式 multipart 解析（busboy）：文件边收边写盘，内存只占缓冲区；接口文档照常登记。
  // 表单字段 object、recordId 必须排在 file 前面（收到文件时先核对目标记录，再开始写盘）。
  app.openAPIRegistry.registerPath(upload);
  app.post("/v1/attachments", async (c) => {
    const auth = requireTenant(c);
    const r = await receive(c.req.raw, auth);
    const row = await inTenant(db, auth, async (trx) => {
      const x = await trx
        .insertInto("app.attachments")
        .values({
          tenant_id: auth.tenantId,
          object: r.object,
          record_id: r.recordId,
          file_name: r.fileName,
          mime: r.mime,
          size: r.size,
          storage_key: r.storageKey,
          created_by: auth.userId,
        })
        .returning(["id", "object", "record_id", "file_name", "mime", "size", "created_at"])
        .executeTakeFirstOrThrow();
      await audit(
        trx,
        auth,
        { action: "attachment.upload", object: r.object, recordId: r.recordId, changes: { attachmentId: x.id, fileName: x.file_name } },
        c.var.requestId,
      );
      return x;
    }).catch(async (e: unknown) => {
      await rm(resolve(config.storageDir, r.storageKey), { force: true });
      throw e;
    });
    const data = {
      id: row.id,
      object: row.object,
      recordId: row.record_id,
      fileName: row.file_name,
      mime: row.mime,
      size: Number(row.size),
      createdAt: new Date(row.created_at).toISOString(),
    };
    return c.json({ data }, 201);
  });

  type Received = { object: string; recordId: string | null; fileName: string; mime: string; size: number; storageKey: string };
  const Fields = z.object({ object: UploadObject, recordId: z.uuid().optional() });

  /** 流式接收一个文件：先校验字段和目标记录权限，再边数字节边写盘；超限立刻中止并删掉半截文件。 */
  function receive(req: Request, auth: Auth & { tenantId: string }): Promise<Received> {
    const ct = req.headers.get("content-type") ?? "";
    if (!ct.startsWith("multipart/form-data") || !req.body)
      throw new AppError("VALIDATION_FAILED", {}, [{ path: "file", message: "请用 multipart/form-data 上传" }]);
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MAX_BYTES + 64 * 1024) throw new AppError("FILE_TOO_LARGE", { max: "20MB" });
    return new Promise((ok, fail) => {
      const bb = busboy({ headers: { "content-type": ct }, limits: { files: 1, fields: 5, fieldSize: 200 } });
      const fields: Record<string, string> = {};
      let started = false;
      const src = Readable.fromWeb(req.body as never);
      const abort = (e: unknown) => {
        src.unpipe(bb);
        src.destroy();
        fail(e);
      };
      bb.on("field", (name, value) => (fields[name] = value));
      bb.on("file", (name, stream, info) => {
        if (name !== "file" || started) return stream.resume();
        started = true;
        store(fields, stream, info, auth).then(ok, abort);
      });
      bb.on("close", () => {
        if (!started) fail(new AppError("VALIDATION_FAILED", {}, [{ path: "file", message: "请选择文件" }]));
      });
      bb.on("error", abort);
      src.on("error", abort);
      src.pipe(bb);
    });
  }

  async function store(fields: Record<string, string>, stream: Readable, info: busboy.FileInfo, auth: Auth & { tenantId: string }): Promise<Received> {
    try {
      const parsed = Fields.safeParse(fields);
      if (!parsed.success)
        throw new AppError(
          "VALIDATION_FAILED",
          {},
          parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        );
      const { object, recordId } = parsed.data;
      const isLogo = object === "tenant-logo";
      if (isLogo && !auth.permissions.admin) throw new AppError("FORBIDDEN");
      if (isLogo && !LOGO_TYPES.has(info.mimeType)) throw new AppError("FILE_TYPE_NOT_ALLOWED");
      // 写盘前先核对目标记录存在、看得到、能改
      await inTenant(db, auth, (trx) => assertAccess(trx, auth, object, recordId ?? null, "write"));
      const max = isLogo ? LOGO_MAX_BYTES : MAX_BYTES;
      const now = new Date();
      const storageKey = `${auth.tenantId}/${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}`;
      const path = resolve(config.storageDir, storageKey);
      await mkdir(dirname(path), { recursive: true });
      let size = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          size += chunk.length;
          cb(size > max ? new AppError("FILE_TOO_LARGE", { max: isLogo ? "2MB" : "20MB" }) : null, chunk);
        },
      });
      try {
        await pipeline(stream, counter, createWriteStream(path, { flags: "wx" }));
      } catch (e) {
        await rm(path, { force: true });
        throw e;
      }
      return {
        object,
        recordId: recordId ?? null,
        fileName: info.filename?.slice(0, 255) || "file",
        mime: info.mimeType || "application/octet-stream",
        size,
        storageKey,
      };
    } catch (e) {
      stream.resume();
      throw e;
    }
  }

  app.openapi(download, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const row = await inTenant(db, auth, async (trx) => {
      const r = await trx
        .selectFrom("app.attachments")
        .select(["object", "record_id", "file_name", "mime", "storage_key"])
        .where("id", "=", id)
        .executeTakeFirst();
      if (r) await assertAccess(trx, auth, r.object, r.record_id, "read");
      return r;
    });
    if (!row || !row.storage_key.startsWith(`${auth.tenantId}/`)) throw new AppError("NOT_FOUND");
    // 流式下载：不把整个文件读进内存
    const file = resolve(config.storageDir, row.storage_key);
    const { size } = await stat(file);
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
      headers: {
        "content-length": String(size),
        "content-type": row.mime,
        "x-content-type-options": "nosniff",
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
      },
    }) as never;
  });
}
