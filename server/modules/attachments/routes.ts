// 附件存储（MT-08）：文件放在 存储目录/公司编号/年月/随机名，路径不含用户给的文件名；下载时按当前公司（行级安全）校验。
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { dirname, resolve } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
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
  summary: "上传附件（单个文件最大 20MB；公司 Logo 只收图片、最大 2MB）",
  request: {
    body: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: z.object({
            file: z.any().openapi({ type: "string", format: "binary" }),
            object: z.enum(["leads", "companies", "contacts", "opportunities", "tasks", "comments", "tenant-logo"]),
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
  app.openapi(upload, async (c) => {
    const auth = requireTenant(c);
    const form = c.req.valid("form") as { file: unknown; object: string; recordId?: string };
    const file = form.file;
    if (!(file instanceof File)) throw new AppError("VALIDATION_FAILED", {}, [{ path: "file", message: "请选择文件" }]);
    const isLogo = form.object === "tenant-logo";
    if (isLogo && !auth.permissions.admin) throw new AppError("FORBIDDEN");
    if (file.size > (isLogo ? LOGO_MAX_BYTES : MAX_BYTES)) throw new AppError("FILE_TOO_LARGE", { max: isLogo ? "2MB" : "20MB" });
    if (isLogo && !LOGO_TYPES.has(file.type)) throw new AppError("FILE_TYPE_NOT_ALLOWED");
    // 写盘前先核对目标记录存在、看得到、能改
    await inTenant(db, auth, (trx) => assertAccess(trx, auth, form.object, form.recordId ?? null, "write"));
    const now = new Date();
    const storageKey = `${auth.tenantId}/${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}`;
    const path = resolve(config.storageDir, storageKey);
    await mkdir(dirname(path), { recursive: true });
    await pipeline(Readable.fromWeb(file.stream() as never), createWriteStream(path, { flags: "wx" }));
    const row = await inTenant(db, auth, async (trx) => {
      const r = await trx
        .insertInto("app.attachments")
        .values({
          tenant_id: auth.tenantId,
          object: form.object,
          record_id: form.recordId ?? null,
          file_name: file.name.slice(0, 255) || "file",
          mime: file.type || "application/octet-stream",
          size: file.size,
          storage_key: storageKey,
          created_by: auth.userId,
        })
        .returning(["id", "object", "record_id", "file_name", "mime", "size", "created_at"])
        .executeTakeFirstOrThrow();
      await audit(
        trx,
        auth,
        { action: "attachment.upload", object: form.object, recordId: form.recordId ?? null, changes: { attachmentId: r.id, fileName: r.file_name } },
        c.var.requestId,
      );
      return r;
    });
    return c.json(
      {
        data: {
          id: row.id,
          object: row.object,
          recordId: row.record_id,
          fileName: row.file_name,
          mime: row.mime,
          size: Number(row.size),
          createdAt: new Date(row.created_at).toISOString(),
        },
      },
      201,
    );
  });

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
