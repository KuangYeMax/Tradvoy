// 操作结果提示：右下角 toast，3 秒自动消失。
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { Icon } from "./icons";

const ToastContext = createContext<(msg: string, tone?: "ok" | "error") => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "error"; id: number }>();
  const show = useCallback((msg: string, tone: "ok" | "error" = "ok") => {
    const id = Date.now();
    setToast({ msg, tone, id });
    setTimeout(() => setToast((t) => (t?.id === id ? undefined : t)), 3000);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <div className="tv-toast" role="status">
          <Icon name={toast.tone === "ok" ? "check" : "circle-alert"} className={toast.tone === "ok" ? "text-primary" : "text-destructive"} />
          <div className="text-sm leading-6">{toast.msg}</div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
