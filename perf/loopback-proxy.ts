// 验收临时反代，仅代理给本机固定 API，不能用于生产部署。
import { createServer, request } from "node:http";

const port = (name: string, fallback: number) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1024 || value > 65535) throw new Error(`${name} 不是有效的测试端口`);
  return value;
};
const listen = port("TV_PERF_PORT", 8879);
const upstream = port("TV_PORT", 8817);
if (listen === upstream) throw new Error("反代和 API 端口必须不同");

createServer((incoming, outgoing) => {
  const path = incoming.url ?? "";
  if (!path.startsWith("/v1/")) {
    outgoing.writeHead(404).end();
    return;
  }
  const req = request({ hostname: "127.0.0.1", port: upstream, path, method: incoming.method, headers: incoming.headers }, (res) => {
    outgoing.writeHead(res.statusCode ?? 502, res.headers);
    res.pipe(outgoing);
  });
  req.on("error", () => {
    if (!outgoing.headersSent) outgoing.writeHead(502).end();
    else outgoing.destroy();
  });
  outgoing.on("close", () => req.destroy());
  incoming.pipe(req);
}).listen(listen, "127.0.0.1", () => console.log(`验收反代监听 127.0.0.1:${listen}`));
