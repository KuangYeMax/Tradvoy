import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { recordsKey, type Row } from "./data";

export type LeadBoardCard = Pick<Row, "id" | "name" | "ownerId" | "updatedAt"> & { company: string | null };
type LeadBoardColumn = { id: string; count: number; cards: LeadBoardCard[] };
export type LeadBoardData = { mode: "batch"; pageSize: 20; total: number; columns: LeadBoardColumn[]; users: Record<string, string> };
type InitialBoard = LeadBoardData | { mode: "fallback" };

export function useLeadBoardInitial(enabled: boolean) {
  return useQuery({
    queryKey: [...recordsKey("leads"), "board-initial"],
    queryFn: () => api.get<InitialBoard>("/v1/records/leads/board-initial"),
    enabled,
    retry: false,
  });
}
