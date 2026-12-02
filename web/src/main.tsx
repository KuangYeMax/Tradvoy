import { QueryClientProvider } from "@tanstack/react-query";
import { rootQueryClient as queryClient } from "./lib/query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import "./i18n"; // oxlint-disable-line import/no-unassigned-import
import { router } from "./router";
import { ConfirmProvider } from "./ui/confirm";
import { ToastProvider } from "./ui/feedback";
import "./styles/app.css"; // oxlint-disable-line import/no-unassigned-import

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
