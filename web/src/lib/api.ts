// 调接口的唯一入口：带 Cookie、JSON、语言；失败统一抛 ApiError（code 与服务端错误码表一致，message 已按语言给出）。
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

// 本标签页界面所示的公司。业务请求都带 X-Tenant-Id，服务端核对它等于会话当前公司（别的标签页切了公司，这里的读写会被拒绝而不是落错公司）。
// 只有下面这几个身份入口不带（登录、取身份、切公司、退出、忘记密码：要在任何公司状态下都能用）；其余一律带，包括改密码（用的是公司的密码策略）。
let boundTenant: string | null = null;
export const bindTenant = (id: string | null) => void (boundTenant = id);
export const boundTenantId = () => boundTenant;
export const TENANT_MISMATCH_EVENT = "tv:tenant-mismatch";

// 切公司进行中：业务请求一律不发；切换前发出、切换后才回来的响应一律丢弃（不把旧公司的数据交给回调）。
let switching = false;
export const beginSwitch = () => void (switching = true);
export const endSwitch = () => void (switching = false);
const STALE = () => new ApiError(409, "TENANT_SWITCHED", "已切换公司，旧请求已丢弃");

const IDENTITY_PATHS = new Set(["/v1/auth/login", "/v1/auth/logout", "/v1/auth/me", "/v1/auth/switch-tenant", "/v1/auth/forgot-password"]);

/** 发请求时就定下这次请求属于哪家公司（之后绑定变了也不影响它的请求头）。 */
function tenantOf(path: string): string | null {
  if (IDENTITY_PATHS.has(path.split("?")[0]!)) return null;
  if (switching) throw STALE();
  return boundTenant;
}
const tenantHeader = (tenant: string | null): Record<string, string> => (tenant ? { "x-tenant-id": tenant } : {});
/** 响应回来时本标签页已换了公司：丢弃。 */
const isStale = (tenant: string | null) => tenant !== null && tenant !== boundTenant;

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const tenant = tenantOf(path);
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      "accept-language": document.documentElement.lang || "zh-CN",
      ...tenantHeader(tenant),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  if (isStale(tenant)) throw STALE();
  if (!res.ok) {
    const e = (data as { error?: { code: string; message: string; details?: { path: string; message: string }[] } } | undefined)?.error;
    if (e?.code === "TENANT_MISMATCH" || e?.code === "TENANT_UNBOUND") window.dispatchEvent(new Event(TENANT_MISMATCH_EVENT));
    throw new ApiError(res.status, e?.code ?? "INTERNAL", e?.message ?? "服务暂时不可用，请稍后再试", e?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  del: <T>(path: string) => request<T>("DELETE", path),
};

/** 上传文件（multipart），返回附件 id。 */
export async function upload(file: File, object: string): Promise<{ id: string }> {
  const fd = new FormData();
  fd.append("object", object); // 字段要排在文件前面（服务端流式接收，收到文件时先核对目标）
  fd.append("file", file);
  const tenant = tenantOf("/v1/attachments");
  const res = await fetch("/v1/attachments", { method: "POST", body: fd, credentials: "same-origin", headers: tenantHeader(tenant) });
  const data = await res.json().catch(() => undefined);
  if (isStale(tenant)) throw STALE();
  if (!res.ok) {
    if (data?.error?.code === "TENANT_MISMATCH" || data?.error?.code === "TENANT_UNBOUND") window.dispatchEvent(new Event(TENANT_MISMATCH_EVENT));
    throw new ApiError(res.status, data?.error?.code ?? "INTERNAL", data?.error?.message ?? "上传失败");
  }
  return data.data;
}

/** 取附件内容（带公司绑定的受控请求，供图片预览等用），返回 blob。浏览器直接用 <img src> 不带绑定，会被拒。 */
export async function fetchBlob(path: string, options: { signal?: AbortSignal; maxBytes?: number; expectedMime?: string } = {}): Promise<Blob> {
  const tenant = tenantOf(path);
  const assertFresh = () => {
    options.signal?.throwIfAborted();
    if (switching || isStale(tenant)) throw STALE();
  };
  const res = await fetch(path, { credentials: "same-origin", headers: tenantHeader(tenant), signal: options.signal });
  assertFresh();
  if (!res.ok) {
    const data = (await res.json().catch(() => undefined)) as { error?: { code: string; message: string; details?: ApiError["details"] } } | undefined;
    assertFresh();
    const error = data?.error;
    if (error?.code === "TENANT_MISMATCH" || error?.code === "TENANT_UNBOUND") window.dispatchEvent(new Event(TENANT_MISMATCH_EVENT));
    throw new ApiError(res.status, error?.code ?? "INTERNAL", error?.message ?? "文件读取失败", error?.details);
  }
  const length = res.headers.get("content-length");
  const invalidSize = options.maxBytes !== undefined && (length === null || !/^\d+$/.test(length) || Number(length) > options.maxBytes);
  const invalidMime = options.expectedMime !== undefined && res.headers.get("content-type")?.split(";")[0]?.trim() !== options.expectedMime;
  if (invalidSize || invalidMime) {
    await res.body?.cancel();
    throw new ApiError(500, "INVALID_DOWNLOAD", "文件读取失败");
  }
  const file = await res.blob();
  assertFresh();
  return file;
}
