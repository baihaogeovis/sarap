import { describe, expect, it } from "vitest";
import { GEOPDF_HINT, GEOPDF_LABEL, countPdfPages, geopdfSuccessMessage } from "./geopdf";

describe("GeoPDF thematic map download copy", () => {
  it("uses wording that fits single-page and multi-page outputs", () => {
    expect(GEOPDF_LABEL).toBe("下载 GeoPDF 专题图");
    expect(GEOPDF_HINT).toContain("单页或多页");
    expect(geopdfSuccessMessage(1)).toBe("已下载 GeoPDF 专题图。");
    expect(geopdfSuccessMessage(3)).toBe("已下载 GeoPDF 专题图（3 页）。");
  });

  it("counts page objects in a PDF blob", () => {
    const pdf = `%PDF-1.4
1 0 obj << /Type /Pages /Count 2 >> endobj
2 0 obj << /Type /Page /Parent 1 0 R >> endobj
3 0 obj << /Type /Page /Parent 1 0 R >> endobj
`;
    expect(countPdfPages(new TextEncoder().encode(pdf))).toBe(2);
  });
});
