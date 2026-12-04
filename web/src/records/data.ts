// 记录页面的数据读写（TanStack Query）。列表参数和地址栏一一对应，刷新、分享链接都能还原。
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api";
import type { LeadDuplicate } from "../../../shared/lead-duplicates";
import type { Comment } from "../lib/types";
import type { RecordObject } from "./config";

export type Row = Record<string, unknown> & { id: string; ownerId: string; updatedAt: string; createdAt: string; name: string };
export type Labels = { users: Record<string, string>; options: Record<string, string>; records: Record<string, string> };
export type ListParams = { page?: number; pageSize?: number; sort?: string; q?: string; scope?: "team" | "mine"; filter?: Record<string, unknown> };
export type Group = { value: string | null; count: number; amounts?: { currency: string | null; amount: string }[] };
export type TimelineEntry = {
  id: number;
  action: string;
  actorId: string | null;
  actorName: string | null;
  changes: Record<string, unknown>;
  recordLabels?: Record<string, Record<string, string>>;
  at: string;
};

export function qs(p: ListParams & { by?: string }): string {
  const s = new URLSearchParams();
  if (p.page) s.set("page", String(p.page));
  if (p.pageSize) s.set("pageSize", String(p.pageSize));
  if (p.sort) s.set("sort", p.sort);
  if (p.q) s.set("q", p.q);
  if (p.scope) s.set("scope", p.scope);
  if (p.by) s.set("by", p.by);
  if (p.filter && Object.keys(p.filter).length) s.set("filter", JSON.stringify(p.filter));
  const out = s.toString();
  return out ? `?${out}` : "";
}

export const recordsKey = (object: RecordObject) => ["records", object] as const;

export function useList(object: RecordObject, p: ListParams, enabled = true) {
  return useQuery({
    queryKey: [...recordsKey(object), "list", p],
    queryFn: () => api.get<{ data: Row[]; labels: Labels; meta: { page: number; pageSize: number; total: number } }>(`/v1/records/${object}${qs(p)}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useGroups(object: RecordObject, by: string | undefined, p: ListParams) {
  return useQuery({
    queryKey: [...recordsKey(object), "groups", by, p],
    queryFn: () => api.get<{ data: Group[]; labels: Labels }>(`/v1/records/${object}/groups${qs({ ...p, by })}`),
    enabled: Boolean(by),
    placeholderData: keepPreviousData,
  });
}

export function useRecord(object: RecordObject, id: string | undefined, includeDuplicates = false) {
  return useQuery({
    queryKey: [...recordsKey(object), "one", id, includeDuplicates],
    queryFn: () =>
      api.get<{ data: Row; labels: Labels; relatedTaskCount?: number; editable: boolean; duplicates?: LeadDuplicate[] }>(
        `/v1/records/${object}/${id}${includeDuplicates ? "?includeDuplicates=true" : ""}`,
      ),
    retry: (n, error) => !(error instanceof ApiError && [400, 403, 404].includes(error.status)) && n < 2,
    enabled: Boolean(id),
  });
}

type ListPage = { data: Row[]; labels: Labels; meta: { page: number; pageSize: number; total: number } };

/** 「加载更多」式的列表（看板列、详情里的关联页签）：按页向后取，rows 是已取到的全部，labels 合并。 */
export function useInfiniteList(object: RecordObject, p: ListParams, enabled = true) {
  const q = useInfiniteQuery({
    queryKey: [...recordsKey(object), "infinite", p],
    queryFn: ({ pageParam }) => api.get<ListPage>(`/v1/records/${object}${qs({ ...p, page: pageParam })}`),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page * last.meta.pageSize < last.meta.total ? last.meta.page + 1 : undefined),
    enabled,
  });
  const pages = q.data?.pages ?? [];
  const labels: Labels = { users: {}, options: {}, records: {} };
  for (const pg of pages) for (const k of ["users", "options", "records"] as const) Object.assign(labels[k], pg.labels[k]);
  return {
    rows: pages.flatMap((pg) => pg.data),
    labels,
    total: pages[0]?.meta.total,
    isLoading: q.isLoading,
    error: q.error,
    retry: () => void (q.isFetchNextPageError ? q.fetchNextPage() : q.refetch()),
    hasMore: Boolean(q.hasNextPage),
    loadMore: () => void q.fetchNextPage(),
    loadingMore: q.isFetchingNextPage,
  };
}

const FEED_PAGE = 50;

/** 动态 / 评论：倒序按页取（接口不给总数，取满一页就当还有）。 */
function useFeed<T>(key: unknown[], url: string) {
  const q = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => api.get<{ data: T[] }>(`${url}?pageSize=${FEED_PAGE}&page=${pageParam}`),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last.data.length === FEED_PAGE ? all.length + 1 : undefined),
  });
  return {
    items: (q.data?.pages ?? []).flatMap((pg) => pg.data),
    hasMore: Boolean(q.hasNextPage),
    loadMore: () => void q.fetchNextPage(),
    loadingMore: q.isFetchingNextPage,
  };
}

export function useTimeline(object: RecordObject, id: string) {
  return useFeed<TimelineEntry>([...recordsKey(object), "timeline", id], `/v1/records/${object}/${id}/timeline`);
}

export function useComments(object: RecordObject, id: string) {
  return useFeed<Comment>([...recordsKey(object), "comments", id], `/v1/records/${object}/${id}/comments`);
}

export function useMemberOptions() {
  return useQuery({
    queryKey: ["member-options"],
    // 服务端最多给 200 个（§2.3 的 300 人规模内一般够用；更多时要改成边输边搜，见 PR 待确认）
    queryFn: () => api.get<{ data: { id: string; name: string; status: string }[]; hasMore: boolean }>("/v1/members/options?limit=200"),
    staleTime: 60_000,
  });
}

/** 改一条记录；成功后刷新这类记录的所有查询（列表、看板计数、详情、动态）。 */
export function useRecordMutations(object: RecordObject) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: recordsKey(object) });
  return {
    patch: useMutation({
      mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) => api.patch(`/v1/records/${object}/${id}`, patch),
      onSettled: refresh,
    }),
    create: useMutation({ mutationFn: (body: Record<string, unknown>) => api.post<{ data: Row }>(`/v1/records/${object}`, body), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api.del(`/v1/records/${object}/${id}`), onSuccess: refresh }),
    bulk: useMutation({
      mutationFn: (body: { ids: string[]; action: "update" | "delete"; patch?: Record<string, unknown> }) =>
        api.post<{ count: number }>(`/v1/records/${object}/bulk`, body),
      onSettled: refresh,
    }),
    comment: useMutation({
      mutationFn: ({ id, body }: { id: string; body: string }) => api.post(`/v1/records/${object}/${id}/comments`, { body }),
      onSuccess: refresh,
    }),
    uncomment: useMutation({
      mutationFn: ({ id, commentId }: { id: string; commentId: string }) => api.del(`/v1/records/${object}/${id}/comments/${commentId}`),
      onSuccess: refresh,
    }),
  };
}
