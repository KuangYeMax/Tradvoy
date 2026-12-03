import type { CompiledQuery } from "kysely";
import type { Trx } from "../../db/tx.ts";
import type { Auth } from "../../http/env.ts";
import { canReadAll } from "./scope.ts";
import { SnapshotAggregate } from "./snapshot-count.ts";

// 只共享查询计划、精确计数和有界命中主键；查询条件、公司与可见快照变化都不命中。
class CompanyWordCache<T> extends SnapshotAggregate<T> {
  get(trx: Trx, auth: Auth, query: CompiledQuery, compute: () => Promise<T>, team: boolean): Promise<T> {
    return team && canReadAll(auth, "companies")
      ? this.readInScope(trx, auth.tenantId, ["company-word-search"], query, compute)
      : this.read(trx, auth, query, compute);
  }
}

export const companyProbeCache = new CompanyWordCache<number>();
export const companyCountCache = new CompanyWordCache<number>();
export const companyKeysCache = new CompanyWordCache<string[]>();
export const MAX_COMPANY_WORD_KEYS = 256;
