// 附件存储（MT-08）：文件放在 存储目录/公司编号/年月/随机名，路径不含用户给的文件名；下载时按当前公司（行级安全）校验。
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { dirname, resolve } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { config } from "../../config.ts";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv, Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { defineRoute, json, z } from "../../http/openapi.ts";
import type { ObjectKey } from "../../../shared/permissions.ts";
import { inTenant, loadRules, type Trx } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import type { Deps } from "../deps.ts";
import { getRecord } from "../records/repo.ts";
import { receiveUpload, UPLOAD_TIMEOUT_MS } from "./receive.ts";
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
/** 登记附件时重新取当前成员身份和角色权限（上传可能持续几分钟，期间可能被停用或改了角色）。 */
async function freshAuth(trx: Trx, auth: Auth & { tenantId: string }): Promise<Auth & { tenantId: string }> {
  const r = await trx
    .selectFrom("app.memberships as m")
    .innerJoin("app.roles as r", (j) => j.onRef("r.tenant_id", "=", "m.tenant_id").onRef("r.id", "=", "m.role_id"))
    .innerJoin("app.tenants as t", "t.id", "m.tenant_id")
    .select(["r.id as roleId", "r.key as roleKey", "r.permissions"])
    .where("m.user_id", "=", auth.userId)
    .where("m.status", "=", "active")
    .where("t.status", "=", "active")
    .executeTakeFirst();
  if (!r) throw new AppError("FORBIDDEN");
  const permissions = (r.permissions ?? {}) as Auth["permissions"];
  const rules = permissions.admin ? [] : await loadRules(trx, auth.userId, r.roleId);
  return { ...auth, roleId: r.roleId, roleKey: r.roleKey, permissions, rules };
}

async function assertAccess(
  trx: Trx,
  auth: Auth & { tenantId: string },
  object: string,
  recordId: string | null,
  mode: "read" | "write",
  lock = false,
): Promise<void> {
  if (object === "tenant-logo") {
    if (mode === "write" && (!auth.permissions.admin || recordId)) throw new AppError("FORBIDDEN");
    return;
  }
  if (!recordId) throw new AppError("VALIDATION_FAILED", {}, [{ path: "recordId", message: "请指定附件所属的记录" }]);
  if (RECORD_OBJECTS.has(object)) {
    const row = await getRecord(trx, object as ObjectKey, recordId, viewFilter(auth, object as ObjectKey) as never, lock);
    if (mode === "write") assertCanEdit(auth, object as ObjectKey, row as { owner_id: string; created_by: string });
    return;
  }
  if (object === "comments") {
    const cm = await trx
      .selectFrom("app.comments")
      .select(["object", "record_id", "created_by"])
      .where("id", "=", recordId)
      .where("deleted_at", "is", null)
      .$if(lock, (qb) => qb.forUpdate())
      .executeTakeFirst();
    if (!cm || !RECORD_OBJECTS.has(cm.object)) throw new AppError("NOT_FOUND");
    await getRecord(trx, cm.object as ObjectKey, cm.record_id, viewFilter(auth, cm.object as ObjectKey) as never, lock);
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
    let target: { object: z.infer<typeof UploadObject>; recordId: string | null } | null = null;
    // 收到文件时先核对字段和目标记录（存在、看得到、能改），再开始写临时文件
    const r = await receiveUpload(
      c.req.raw,
      MAX_BYTES + 64 * 1024,
      async (fields, mime) => {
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
        if (isLogo && !LOGO_TYPES.has(mime)) throw new AppError("FILE_TYPE_NOT_ALLOWED");
        await inTenant(db, auth, (trx) => assertAccess(trx, auth, object, recordId ?? null, "write"));
        target = { object, recordId: recordId ?? null };
        return isLogo ? { maxBytes: LOGO_MAX_BYTES, maxLabel: "2MB" } : { maxBytes: MAX_BYTES, maxLabel: "20MB" };
      },
      {
        timeoutMs: UPLOAD_TIMEOUT_MS,
        onAbort: (reason, bytes) => c.var.log.warn({ event: "upload.aborted", reason, bytes }, "上传中止，连接已释放、临时文件已删"),
      },
    );
    const t = target as { object: z.infer<typeof UploadObject>; recordId: string | null } | null;
    if (!t) {
      await rm(r.tmpPath, { force: true });
      throw new AppError("VALIDATION_FAILED", {}, [{ path: "file", message: "请选择文件" }]);
    }
    // 整张表单收完、校验都过了才落盘：同一事务里写附件记录、审计，再把临时文件挪到正式位置；任何一步失败都删文件
    const now = new Date();
    const storageKey = `${auth.tenantId}/${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}`;
    const finalPath = resolve(config.storageDir, storageKey);
    const row = await inTenant(db, auth, async (trx) => {
      // 登记前在同一事务里复核：成员仍有效、角色权限按最新的算、目标记录仍在且能改（锁住到提交，期间删不掉）
      const current = await freshAuth(trx, auth);
      if (t.object === "tenant-logo" && !current.permissions.admin) throw new AppError("FORBIDDEN");
      await assertAccess(trx, current, t.object, t.recordId, "write", true);
      const x = await trx
        .insertInto("app.attachments")
        .values({
          tenant_id: auth.tenantId,
          object: t.object,
          record_id: t.recordId,
          file_name: r.fileName,
          mime: r.mime,
          size: r.size,
          storage_key: storageKey,
          created_by: auth.userId,
        })
        .returning(["id", "object", "record_id", "file_name", "mime", "size", "created_at"])
        .executeTakeFirstOrThrow();
      await audit(
        trx,
        auth,
        { action: "attachment.upload", object: t.object, recordId: t.recordId, changes: { attachmentId: x.id, fileName: x.file_name } },
        c.var.requestId,
      );
      await mkdir(dirname(finalPath), { recursive: true });
      await rename(r.tmpPath, finalPath);
      return x;
    }).catch(async (e: unknown) => {
      await Promise.all([rm(r.tmpPath, { force: true }), rm(finalPath, { force: true })]);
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

  const Fields = z.object({ object: UploadObject, recordId: z.uuid().optional() });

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
