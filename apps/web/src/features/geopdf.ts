export const GEOPDF_LABEL = "下载 GeoPDF 专题图";
export const GEOPDF_BUSY_LABEL = "正在下载 GeoPDF 专题图…";
export const GEOPDF_HINT = "专题图以 GeoPDF 提供，可能是单页或多页。";
export const GEOPDF_MISSING = "已发布产品带有 GeoPDF 专题图时才能下载。";

export function geopdfSuccessMessage(pageCount: number): string {
  if (pageCount > 1) return `已下载 GeoPDF 专题图（${pageCount} 页）。`;
  if (pageCount === 1) return "已下载 GeoPDF 专题图。";
  return "已下载 GeoPDF 专题图。";
}

export function countPdfPages(bytes: ArrayBuffer | Uint8Array): number {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const text = new TextDecoder("latin1").decode(data);
  const matches = text.match(/\/Type\s*\/Page(?!s)\b/g);
  return matches?.length ?? 0;
}

export function geopdfFilename(prefix = "thematic-map"): string {
  return `${prefix}.pdf`;
}
