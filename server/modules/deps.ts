// 路由模块共用的依赖。
import type { Kysely } from "kysely";
import type { DB } from "../db/schema.ts";

export type Deps = { db: Kysely<DB> };
