// 前端构建：源码在 web/，产物到 dist/web（由 server/main.ts 托管）；开发时 /v1 代理到 8817。
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./web/src", import.meta.url)) } },
  build: { outDir: "../dist/web", emptyOutDir: true, assetsDir: "assets" },
  server: { port: 5817, proxy: { "/v1": "http://127.0.0.1:8817" } },
});
