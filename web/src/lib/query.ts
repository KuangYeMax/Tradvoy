// 查询缓存按公司隔离（MT-05）：每家公司一个独立的 QueryClient，公司 id 在创建时就固定进查询键（不读可变的全局绑定）。
// 切公司时旧公司的客户端整体丢弃：在途查询取消，晚到的响应 / 操作回调只会写进已经丢掉的旧缓存，碰不到新公司。
// 身份（me）这类和公司无关的放在根客户端。
import { hashKey, QueryClient } from "@tanstack/react-query";

const defaults = { retry: 1, refetchOnWindowFocus: false } as const;

export const rootQueryClient = new QueryClient({ defaultOptions: { queries: defaults } });

export function tenantQueryClient(tenantId: string): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { ...defaults, queryKeyHashFn: (key) => hashKey([tenantId, ...key]) } } });
}

/** 丢弃旧公司的客户端：取消在途查询、清空缓存和操作记录。 */
export function retireQueryClient(qc: QueryClient): void {
  void qc.cancelQueries();
  qc.getMutationCache().clear();
  qc.clear();
}
