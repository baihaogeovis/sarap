/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { GeoPdfButton } from "./GeoPdfButton";

vi.mock("@sarap/api-client", async () => {
  const actual = await vi.importActual<typeof import("@sarap/api-client")>("@sarap/api-client");
  return {
    ...actual,
    api: {
      ...actual.api,
      downloadGeopdf: vi.fn(),
    },
  };
});

import { api } from "@sarap/api-client";

describe("GeoPdfButton", () => {
  beforeEach(() => {
    vi.mocked(api.downloadGeopdf).mockReset();
  });

  it("shows loading then a multi-page success notice", async () => {
    const pdf = new Blob(["%PDF-1.4\n/Type /Page\n/Type /Page\n"], { type: "application/pdf" });
    let resolveDownload: (value: { blob: Blob; filename: string; contentType: string }) => void = () => undefined;
    vi.mocked(api.downloadGeopdf).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDownload = resolve;
        }),
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(<GeoPdfButton path="/products/p1/emergency-map.pdf" />);
    });
    const button = host.querySelector("button");
    expect(button?.textContent).toContain("下载 GeoPDF 专题图");
    await act(async () => {
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(host.textContent).toContain("正在下载 GeoPDF 专题图");
    await act(async () => {
      resolveDownload({ blob: pdf, filename: "thematic-map.pdf", contentType: "application/pdf" });
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(host.textContent).toContain("已下载 GeoPDF 专题图（2 页）");
    root.unmount();
    host.remove();
  });
});
