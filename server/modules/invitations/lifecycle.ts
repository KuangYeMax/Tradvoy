import { sql } from "kysely";
import type { Trx } from "../../db/tx.ts";

export async function lockInvitationLifecycle(trx: Trx, tenantId: string): Promise<void> {
  await sql`SELECT app.invitation_lifecycle_lock(${tenantId})`.execute(trx);
}
