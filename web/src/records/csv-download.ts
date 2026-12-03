import { csvMaxBytes, csvName, type CsvObject } from "../../../shared/csv-export";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, fetchBlob } from "../lib/api";
import { useToast } from "../ui/feedback";
import { qs, type ListParams } from "./data";

export function useCsvDownload() {
  const { t } = useTranslation();
  const toast = useToast();
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => active.current?.abort(), []);

  const download = async (object: CsvObject, filters: Pick<ListParams, "q" | "scope" | "filter">) => {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    try {
      // CSV 文件不是全量 JSON，服务端逐批生成，并对文件字节有硬上限。
      const file = await fetchBlob(`/v1/records/${object}/export` + qs(filters), { signal: request.signal, maxBytes: csvMaxBytes, expectedMime: "text/csv" });
      if (request.signal.aborted) return;
      const url = URL.createObjectURL(file);
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = csvName(object);
        document.body.append(a);
        try {
          a.click();
        } finally {
          a.remove();
        }
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (e) {
      if (request.signal.aborted || (e instanceof ApiError && ["TENANT_SWITCHED", "TENANT_MISMATCH", "TENANT_UNBOUND"].includes(e.code))) return;
      toast(e instanceof ApiError && e.code !== "INVALID_DOWNLOAD" ? e.message : t("records.exportFailed"));
    } finally {
      active.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  };
  return { download, busy };
}
