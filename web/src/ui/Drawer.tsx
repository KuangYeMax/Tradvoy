import { useEffect, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { ConfirmProvider } from "./confirm";
import { ToastProvider } from "./feedback";
import { OverlayHost } from "./overlayHost";
import { IconButton } from "./primitives";

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const titleId = useId();
  const [host, setHost] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    if (!host || host.open) return;
    host.showModal();
    return () => host.close();
  }, [host]);

  return createPortal(
    <dialog
      ref={setHost}
      aria-labelledby={titleId}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-[min(100%,52rem)] max-w-none overflow-visible bg-popover p-0 text-foreground backdrop:bg-black/20"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="flex items-center justify-between gap-3 border-b px-4 py-2">
        <h2 id={titleId} className="truncate text-sm font-medium">
          {title}
        </h2>
        <IconButton icon="x" label={t("common.close")} autoFocus onClick={onClose} />
      </header>
      {host && (
        <OverlayHost.Provider value={host}>
          <ToastProvider>
            <ConfirmProvider>
              <div className="h-[calc(100dvh-3rem)] min-h-0 overflow-hidden">{children}</div>
            </ConfirmProvider>
          </ToastProvider>
        </OverlayHost.Provider>
      )}
    </dialog>,
    document.body,
  );
}
