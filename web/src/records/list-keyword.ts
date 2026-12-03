// 列表关键字独立于筛选草稿：输入稳定后更新地址栏；在组合输入期间不查询。
import { useLayoutEffect, useRef, useState } from "react";
import type { ListState } from "./state";

const QUIET_MS = 300;
type Write = (patch: Partial<ListState>) => void;

export function useListKeyword(applied: string, write: Write) {
  const [draft, setDraft] = useState(applied);
  const [seen, setSeen] = useState(applied);
  const [own, setOwn] = useState(applied);
  if (seen !== applied) {
    setSeen(applied);
    if (own !== applied) {
      setOwn(applied);
      setDraft(applied);
    }
  }
  const timer = useRef<number | undefined>(undefined);
  const composition = useRef(false);
  const latest = useRef(write);
  useLayoutEffect(() => {
    latest.current = write;
  }, [write]);
  function cancel() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }
  useLayoutEffect(() => () => window.clearTimeout(timer.current), []);
  function flush(value: string, more: Partial<ListState> = {}) {
    cancel();
    const q = value.trim();
    setDraft(value);
    setOwn(q);
    latest.current({ ...more, q });
  }
  function edit(value: string, nativeComposition = false) {
    setDraft(value);
    cancel();
    if (composition.current || nativeComposition) return;
    const startingPage = new URL(window.location.href);
    timer.current = window.setTimeout(() => {
      const current = new URL(window.location.href);
      if (current.pathname !== startingPage.pathname || current.searchParams.get("q") !== startingPage.searchParams.get("q")) return;
      flush(value);
    }, QUIET_MS);
  }
  return {
    draft,
    edit,
    flush,
    composing: () => composition.current,
    beginComposition() {
      composition.current = true;
      cancel();
    },
    cancelComposition() {
      if (!composition.current) return;
      composition.current = false;
      cancel();
      setDraft(applied);
    },
    endComposition(value: string) {
      composition.current = false;
      edit(value);
    },
  };
}

export type ListKeyword = ReturnType<typeof useListKeyword>;
