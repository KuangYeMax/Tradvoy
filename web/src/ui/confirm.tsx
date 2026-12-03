// 确认弹窗（取代浏览器 confirm()）：const confirm = useConfirm(); if (await confirm({ title, body, danger: true })) …
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, Dialog } from "./primitives";

type Ask = { title: ReactNode; body?: ReactNode; confirmText?: string; danger?: boolean };
const Ctx = createContext<(a: Ask) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [ask, setAsk] = useState<Ask>();
  const resolver = useRef<(v: boolean) => void>(undefined);
  const confirm = useCallback(
    (a: Ask) =>
      new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setAsk(a);
      }),
    [],
  );
  const done = (v: boolean) => {
    resolver.current?.(v);
    resolver.current = undefined;
    setAsk(undefined);
  };
  return (
    <Ctx.Provider value={confirm}>
      {children}
      {ask && (
        <Dialog
          title={ask.title}
          width={440}
          onClose={() => done(false)}
          footer={
            <>
              <Button variant="cancel" onClick={() => done(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant={ask.danger ? "outline" : "primary"} danger={ask.danger} autoFocus onClick={() => done(true)}>
                {ask.confirmText ?? t("common.confirm")}
              </Button>
            </>
          }
        >
          {ask.body && <div className="text-sm leading-6 text-muted-foreground">{ask.body}</div>}
        </Dialog>
      )}
    </Ctx.Provider>
  );
}

export const useConfirm = () => useContext(Ctx);
