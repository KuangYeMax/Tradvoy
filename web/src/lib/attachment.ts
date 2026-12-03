// 附件预览：经带公司绑定的受控请求取内容，转成本页的临时地址；附件换了或组件卸载时释放。
import { useEffect, useState } from "react";
import { fetchBlob } from "./api";

export function useAttachmentUrl(id: string | null | undefined): string | null {
  const [url, setUrl] = useState<{ id: string; href: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    let made: string | null = null;
    fetchBlob(`/v1/attachments/${id}/download`)
      .then((b) => {
        if (!alive) return;
        made = URL.createObjectURL(b);
        setUrl({ id, href: made });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  return id && url?.id === id ? url.href : null;
}
