// 仅压测时通过 --import 启用。只输出池状态及运行时延迟，不记录请求或身份。
import { monitorEventLoopDelay } from "node:perf_hooks";
import pg from "pg";

const pools = new Set<pg.Pool>();
const loop = monitorEventLoopDelay({ resolution: 10 });
loop.enable();
const connect = pg.Pool.prototype.connect;
let peakWaiting = 0;
pg.Pool.prototype.connect = function (this: pg.Pool, ...args: unknown[]) {
  pools.add(this);
  peakWaiting = Math.max(peakWaiting, this.waitingCount);
  const result: unknown = Reflect.apply(connect, this, args);
  peakWaiting = Math.max(peakWaiting, this.waitingCount);
  return result;
} as typeof connect;
setInterval(() => {
  const counts = [...pools].map((p) => ({ total: p.totalCount, idle: p.idleCount, waiting: p.waitingCount }));
  process.stderr.write(JSON.stringify({ event: "perf.pool", time: Date.now(), counts, peakWaiting, loopP95Ms: loop.percentile(95) / 1e6 }) + "\n");
  peakWaiting = 0;
  loop.reset();
}, 1000).unref();
