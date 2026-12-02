import { QueryClientProvider } from "@tanstack/react-query";
import { rootQueryClient as queryClient } from "./lib/query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { router } from "./router";
import { ToastProvider } from "./ui/feedback";
import "./styles/app.css"; // oxlint-disable-line import/no-unassigned-import

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
