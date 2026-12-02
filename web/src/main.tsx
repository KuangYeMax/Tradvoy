import { hashKey, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { boundTenantId } from "./lib/api";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import "./i18n"; // oxlint-disable-line import/no-unassigned-import
import { router } from "./router";
import { ConfirmProvider } from "./ui/confirm";
import { ToastProvider } from "./ui/feedback";
import "./styles/app.css"; // oxlint-disable-line import/no-unassigned-import

// 查询缓存按公司分区：键前面隐式加上本标签页绑定的公司（me 本身除外），切公司后不会读到上一家公司的缓存。
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      queryKeyHashFn: (key) => (key[0] === "me" ? hashKey(key) : hashKey([boundTenantId(), ...key])),
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ConfirmProvider>
          <RouterProvider router={router} />
        </ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
