// 记录页面的数据读写（TanStack Query）。列表参数和地址栏一一对应，刷新、分享链接都能还原。
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Comment } from "../lib/types";
import type { RecordObject } from "./config";

export type Row = Record<string, unknown> & { id: string; ownerId: string; updatedAt: string; createdAt: string; name: string };
export type Labels = { users: Record<string, string>; options: Record<string, string>; records: Record<string, string> };
export type ListParams = { page?: number; pageSize?: number; sort?: string; q?: string; scope?: "team" | "mine"; filter?: Record<string, unknown> };
export type Group = { value: string | null; count: number; amounts?: { currency: string | null; amount: string }[] };
export type TimelineEntry = { id: number; action: string; actorId: string | null; actorName: string | null; changes: Record<string, unknown>; at: string };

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

export function useRecord(object: RecordObject, id: string | undefined) {
  return useQuery({
    queryKey: [...recordsKey(object), "one", id],
    queryFn: () => api.get<{ data: Row; labels: Labels }>(`/v1/records/${object}/${id}`),
    enabled: Boolean(id),
  });
}

export function useTimeline(object: RecordObject, id: string) {
  return useQuery({
    queryKey: [...recordsKey(object), "timeline", id],
    queryFn: () => api.get<{ data: TimelineEntry[] }>(`/v1/records/${object}/${id}/timeline?pageSize=100`),
  });
}

export function useComments(object: RecordObject, id: string) {
  return useQuery({
    queryKey: [...recordsKey(object), "comments", id],
    queryFn: () => api.get<{ data: Comment[] }>(`/v1/records/${object}/${id}/comments?pageSize=100`),
  });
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
