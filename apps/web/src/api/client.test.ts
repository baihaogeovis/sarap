import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  api,
  configureApiClient,
  request,
  resetApiClientForTests,
  setToken,
  tileUrl,
} from "@sarap/api-client";

afterEach(() => {
  resetApiClientForTests();
  vi.unstubAllGlobals();
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("api-client envelope and auth", () => {
  it("unwraps {data,error,meta} and sends the bearer token", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("/api/v1/auth/me");
      const headers = new Headers(init?.headers);
      expect(headers.get("Authorization")).toBe("Bearer tok-1");
      return jsonResponse(200, { data: { id: "u1", email: "duty@sarap.local" }, error: null, meta: {} });
    });
    configureApiClient({ fetch: fetchMock as typeof fetch });
    setToken("tok-1");
    const me = await api.me();
    expect(me.email).toBe("duty@sarap.local");
  });

  it("keeps 401 and 403 as ApiError with the envelope code", async () => {
    configureApiClient({
      fetch: (async () =>
        jsonResponse(401, { data: null, error: { code: "unauthorized", message: "未登录" }, meta: {} })) as typeof fetch,
    });
    await expect(request("/auth/me")).rejects.toMatchObject({ status: 401, code: "unauthorized", message: "未登录" });

    configureApiClient({
      fetch: (async () =>
        jsonResponse(403, { data: null, error: { code: "forbidden", message: "当前角色无权执行该操作" }, meta: {} })) as typeof fetch,
    });
    await expect(api.products("p1")).rejects.toBeInstanceOf(ApiError);
    await expect(api.products("p1")).rejects.toMatchObject({ status: 403, code: "forbidden" });
  });

  it("lists map products with for_map=true and builds tile URLs under /api/v1", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain("/api/v1/products?");
      expect(String(input)).toContain("for_map=true");
      return jsonResponse(200, { data: [], error: null, meta: { total: 0 } });
    });
    configureApiClient({ fetch: fetchMock as typeof fetch });
    await api.productsForMap("proj-1", "area-1");
    expect(tileUrl("/products/p1/layers/water_current/tiles/{z}/{x}/{y}.png")).toBe(
      "/api/v1/products/p1/layers/water_current/tiles/{z}/{x}/{y}.png",
    );
  });

  it("downloads GeoPDF blobs and surfaces envelope errors", async () => {
    configureApiClient({
      fetch: (async () => new Response("%PDF-1.4", { status: 200, headers: { "Content-Type": "application/pdf" } })) as typeof fetch,
    });
    const ok = await api.downloadGeopdf("/products/p1/emergency-map.pdf", "thematic-map.pdf");
    expect(ok.filename).toBe("thematic-map.pdf");
    expect(await ok.blob.text()).toContain("%PDF");

    configureApiClient({
      fetch: (async () =>
        jsonResponse(404, { data: null, error: { code: "not_found", message: "GeoPDF is available after the product is published" }, meta: {} })) as typeof fetch,
    });
    await expect(api.downloadGeopdf("/products/p1/emergency-map.pdf")).rejects.toMatchObject({
      status: 404,
      code: "not_found",
    });
  });
});
