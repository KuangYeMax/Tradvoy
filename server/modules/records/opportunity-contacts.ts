// O-11：商机联系人和角色。分开分页查询「已加入」和「其它在职」，写入只改一条关联，不覆盖整份名单。
import type { OpenAPIHono } from "@hono/zod-openapi";
import { objectPermission } from "../../../shared/permissions.ts";
import { requireTenant } from "../../http/auth.ts";
import type { AppEnv, Auth } from "../../http/env.ts";
import { AppError } from "../../http/errors.ts";
import { body, defineRoute, json, Ok, z } from "../../http/openapi.ts";
import { inTenant, type Trx } from "../../db/tx.ts";
import { audit } from "../audit/audit.ts";
import type { Deps } from "../deps.ts";
import { getRecord, getRecordForWrite } from "./repo.ts";
import { opFilter, relatedViewFilter, viewFilter } from "./scope.ts";

const base = "/v1/records/opportunities/{id}/contacts";
const tags = ["记录：商机联系人"];
const idParams = z.object({ id: z.uuid() });
const linkParams = idParams.extend({ contactId: z.uuid() });
const role = z.object({ roleId: z.uuid() });
const Person = z
  .object({
    id: z.uuid(),
    name: z.string(),
    jobTitle: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    primary: z.boolean(),
    canEditContact: z.boolean(),
    roleId: z.uuid().nullable(),
  })
  .openapi("OpportunityPerson");

const list = defineRoute({
  method: "get",
  path: base,
  tags,
  summary: "按页查看已参与者或公司里尚未加入的在职联系人",
  request: {
    params: idParams,
    query: z.object({ mode: z.enum(["assigned", "available"]).default("assigned"), after: z.uuid().optional() }),
  },
  responses: { 200: json(z.object({ data: z.array(Person), next: z.string().nullable(), canEdit: z.boolean(), canCreateContact: z.boolean() })) },
});

const add = defineRoute({
  method: "post",
  path: base,
  tags,
  summary: "为现有商机增加一位联系人并选择角色",
  request: { params: idParams, ...body(role.extend({ contactId: z.uuid() })) },
  responses: { 201: json(Ok) },
});

const update = defineRoute({
  method: "patch",
  path: `${base}/{contactId}`,
  tags,
  summary: "修改已参与联系人的角色",
  request: { params: linkParams, ...body(role) },
  responses: { 200: json(Ok) },
});

const remove = defineRoute({
  method: "delete",
  path: `${base}/{contactId}`,
  tags,
  summary: "从商机移除联系，不删除联系人",
  request: { params: linkParams },
  responses: { 200: json(Ok) },
});

async function contactsFor(trx: Trx, auth: Auth, id: string, mode: "assigned" | "available", after?: string) {
  const opp = await getRecord(trx, "opportunities", id, viewFilter(auth, "opportunities") as never);
  let canEdit = true;
  try {
    await getRecordForWrite(trx, auth, "opportunities", id, "edit", false);
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== "FORBIDDEN") throw error;
    canEdit = false;
  }
  const doList = trx
    .selectFrom("app.contacts")
    .leftJoin("app.opportunity_contacts as link", (on) =>
      on.onRef("link.tenant_id", "=", "app.contacts.tenant_id").onRef("link.contact_id", "=", "app.contacts.id").on("link.opportunity_id", "=", id),
    )
    .select([
      "app.contacts.id",
      "app.contacts.name",
      "app.contacts.job_title as jobTitle",
      "app.contacts.phone",
      "app.contacts.email",
      "app.contacts.is_primary as primary",
      "link.role_id as roleId",
    ])
    .where("app.contacts.deleted_at", "is", null)
    .where("app.contacts.company_id", "=", String(opp.company_id))
    .where(relatedViewFilter(auth, "contacts") as never)
    .orderBy("app.contacts.id")
    .limit(51);
  const scoped =
    mode === "available"
      ? doList.where("link.contact_id", "is", null).where("app.contacts.employed", "=", true)
      : doList.where("link.contact_id", "is not", null);
  const rows = await (after ? scoped.where("app.contacts.id", ">", after) : scoped).execute();
  const page = rows.slice(0, 50);
  // 一次核对当前页的联系人编辑权限；编辑商机不等于可以设置公司的主要联系人。
  const editable = page.length
    ? await trx
        .selectFrom("app.contacts")
        .select("id")
        .where(
          "id",
          "in",
          page.map((person) => person.id),
        )
        .where(opFilter(auth, "contacts", "edit", "empty") as never)
        .execute()
    : [];
  const editableIds = new Set(editable.map((person) => person.id));
  return {
    data: page.map((person) => ({ ...person, canEditContact: editableIds.has(person.id) })),
    next: rows.length > 50 ? rows[49]!.id : null,
    canEdit,
    canCreateContact: objectPermission(auth.permissions, "contacts").create,
  };
}

async function eligibleContact(trx: Trx, auth: Auth, id: string, contactId: string, mustBeEmployed: boolean) {
  // 先锁商机，与 O-12 换公司一致；再锁联系人，与 K-04 换公司/去职序列化。RLS 加复合外键保持租户隔离。
  const opp = await getRecordForWrite(trx, auth, "opportunities", id, "edit");
  const contact = await getRecord(trx, "contacts", contactId, relatedViewFilter(auth, "contacts") as never, true);
  if (contact.company_id !== opp.company_id || (mustBeEmployed && contact.employed !== true)) throw new AppError("NOT_FOUND");
}

async function assertRole(trx: Trx, id: string) {
  const option = await trx
    .selectFrom("app.options")
    .select("id")
    .where("id", "=", id)
    .where("set_key", "=", "contactRole")
    .where("archived_at", "is", null)
    .executeTakeFirst();
  if (!option) throw new AppError("VALIDATION_FAILED", {}, [{ path: "roleId", message: "请选择仍启用的联系人角色。" }]);
}

export function registerOpportunityContacts(app: OpenAPIHono<AppEnv>, db: Deps["db"]): void {
  app.openapi(list, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const { mode, after } = c.req.valid("query");
    return c.json(await inTenant(db, auth, (trx) => contactsFor(trx, auth, id, mode, after), true), 200);
  });

  app.openapi(add, async (c) => {
    const auth = requireTenant(c);
    const { id } = c.req.valid("param");
    const { contactId, roleId } = c.req.valid("json");
    await inTenant(db, auth, async (trx) => {
      await eligibleContact(trx, auth, id, contactId, true);
      await assertRole(trx, roleId);
      const inserted = await trx
        .insertInto("app.opportunity_contacts")
        .values({ tenant_id: auth.tenantId, opportunity_id: id, contact_id: contactId, role_id: roleId })
        .onConflict((conflict) => conflict.columns(["tenant_id", "opportunity_id", "contact_id"]).doNothing())
        .returning("contact_id")
        .executeTakeFirst();
      if (!inserted) throw new AppError("CONFLICT", { field: "商机联系人" });
      await audit(trx, auth, { action: "opportunity.contactAdded", object: "opportunities", recordId: id, changes: { contactId, roleId } }, c.var.requestId);
    });
    return c.json({ ok: true as const }, 201);
  });

  app.openapi(update, async (c) => {
    const auth = requireTenant(c);
    const { id, contactId } = c.req.valid("param");
    const { roleId } = c.req.valid("json");
    await inTenant(db, auth, async (trx) => {
      await eligibleContact(trx, auth, id, contactId, false);
      const query = trx.selectFrom("app.opportunity_contacts").select("role_id").where("opportunity_id", "=", id).where("contact_id", "=", contactId);
      const previous = await query.executeTakeFirst();
      if (!previous) throw new AppError("NOT_FOUND");
      if (previous.role_id === roleId) return;
      await assertRole(trx, roleId);
      await trx.updateTable("app.opportunity_contacts").set({ role_id: roleId }).where("opportunity_id", "=", id).where("contact_id", "=", contactId).execute();
      await audit(
        trx,
        auth,
        { action: "opportunity.contactRoleChanged", object: "opportunities", recordId: id, changes: { contactId, roleId } },
        c.var.requestId,
      );
    });
    return c.json({ ok: true as const }, 200);
  });

  app.openapi(remove, async (c) => {
    const auth = requireTenant(c);
    const { id, contactId } = c.req.valid("param");
    await inTenant(db, auth, async (trx) => {
      await eligibleContact(trx, auth, id, contactId, false);
      const deleted = await trx
        .deleteFrom("app.opportunity_contacts")
        .where("opportunity_id", "=", id)
        .where("contact_id", "=", contactId)
        .returning("role_id")
        .executeTakeFirst();
      if (!deleted) throw new AppError("NOT_FOUND");
      await audit(
        trx,
        auth,
        { action: "opportunity.contactRemoved", object: "opportunities", recordId: id, changes: { contactId, roleId: deleted.role_id } },
        c.var.requestId,
      );
    });
    return c.json({ ok: true as const }, 200);
  });
}
