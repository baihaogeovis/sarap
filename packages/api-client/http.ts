import type { Envelope } from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const TOKEN_KEY = "sarap.access_token";

type TokenStore = {
  get(): string | null;
  set(token: string | null): void;
};

const memory = new Map<string, string>();

const memoryStore: TokenStore = {
  get: () => memory.get(TOKEN_KEY) ?? null,
  set: (token) => {
    if (token) memory.set(TOKEN_KEY, token);
    else memory.delete(TOKEN_KEY);
  },
};

function browserStore(): TokenStore | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return {
      get: () => localStorage.getItem(TOKEN_KEY),
      set: (token) => {
        if (token) localStorage.setItem(TOKEN_KEY, token);
        else localStorage.removeItem(TOKEN_KEY);
      },
    };
  } catch {
    return null;
  }
}

let tokenStore: TokenStore = browserStore() ?? memoryStore;
let baseUrl = "/api/v1";
let fetchImpl: typeof fetch = (...args) => fetch(...args);

export function configureApiClient(options: {
  baseUrl?: string;
  fetch?: typeof fetch;
  tokenStore?: TokenStore;
} = {}): void {
  if (options.baseUrl) baseUrl = options.baseUrl.replace(/\/$/, "");
  if (options.fetch) fetchImpl = options.fetch;
  if (options.tokenStore) tokenStore = options.tokenStore;
}

export function resetApiClientForTests(): void {
  memory.clear();
  tokenStore = memoryStore;
  baseUrl = "/api/v1";
  fetchImpl = (...args) => fetch(...args);
}

export function getToken(): string | null {
  return tokenStore.get();
}

export function setToken(token: string | null): void {
  tokenStore.set(token);
}

export function apiBase(): string {
  return baseUrl;
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  if (path.startsWith("/api/")) return path;
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${apiBase()}${suffix}`;
}

function authHeaders(extra?: HeadersInit, jsonBody = false): Headers {
  const headers = new Headers(extra);
  if (jsonBody && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

async function readEnvelope<T>(response: Response): Promise<Envelope<T> | null> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as Envelope<T>;
  } catch {
    return null;
  }
}

function throwHttp(response: Response, body: Envelope<unknown> | null, fallback: string): never {
  throw new ApiError(
    response.status,
    body?.error?.code ?? (response.status === 401 ? "unauthorized" : response.status === 403 ? "forbidden" : "http_error"),
    body?.error?.message ?? (response.statusText || fallback),
    body?.error?.details,
  );
}

export async function requestEnvelope<T>(path: string, init: RequestInit = {}): Promise<Envelope<T>> {
  const headers = authHeaders(init.headers, Boolean(init.body));
  const response = await fetchImpl(resolveApiUrl(path), { ...init, headers });
  const body = await readEnvelope<T>(response);
  if (!response.ok || body?.error) {
    throwHttp(response, body, "请求失败");
  }
  if (!body) {
    throw new ApiError(response.status, "http_error", "响应不是有效的接口信封");
  }
  return body;
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const body = await requestEnvelope<T>(path, init);
  return body.data;
}

export async function fetchAuthorized(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = authHeaders(init.headers, false);
  return fetchImpl(resolveApiUrl(path), { ...init, headers });
}

export async function loadAuthorizedBlob(path: string): Promise<Blob> {
  const response = await fetchAuthorized(path);
  if (!response.ok) {
    const body = await readEnvelope<unknown>(response);
    throwHttp(response, body, "下载失败");
  }
  return response.blob();
}

export type DownloadResult = {
  blob: Blob;
  filename: string;
  contentType: string;
};

export async function downloadBlob(path: string, filename: string): Promise<DownloadResult> {
  const blob = await loadAuthorizedBlob(path);
  return { blob, filename, contentType: blob.type || "application/octet-stream" };
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export async function download(path: string, filename: string): Promise<DownloadResult> {
  const result = await downloadBlob(path, filename);
  if (typeof document !== "undefined") triggerBrowserDownload(result.blob, filename);
  return result;
}

export function tileUrl(tileTemplate: string): string {
  return resolveApiUrl(tileTemplate);
}

export function productTilePath(productId: string, layerKey: string): string {
  return `/products/${productId}/layers/${layerKey}/tiles/{z}/{x}/{y}.png`;
}

export function productCogPath(productId: string, layerKey: string): string {
  return `/products/${productId}/layers/${layerKey}/cog`;
}

export function productGeopdfPath(productId: string): string {
  return `/products/${productId}/emergency-map.pdf`;
}
