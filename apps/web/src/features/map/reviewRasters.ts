import { api, productTilePath, tileUrl, type MapRasterLayer, type ProductLayer } from "@sarap/api-client";
import type { FeatureCollection } from "./layers";
import type { RasterSpec } from "./specs";

const RASTER_ORDER: { key: string; title: string; kind: MapRasterLayer["kind"] }[] = [
  { key: "baseline_water", title: "本底水体", kind: "baseline" },
  { key: "flood_event", title: "本次淹没", kind: "event" },
  { key: "water_current", title: "提取水体（未扣本底）", kind: "water" },
];

export function rasterKeysForStatus(floodEventStatus?: string | null): string[] {
  if (floodEventStatus === "computed") return ["baseline_water", "flood_event"];
  return ["water_current"];
}

export function boundsFromGeojson(collection: FeatureCollection | null | undefined): [number, number, number, number] | null {
  if (!collection?.features?.length) return null;
  let minx = Infinity;
  let miny = Infinity;
  let maxx = -Infinity;
  let maxy = -Infinity;
  const walk = (coords: unknown) => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      minx = Math.min(minx, coords[0]);
      miny = Math.min(miny, coords[1]);
      maxx = Math.max(maxx, coords[0]);
      maxy = Math.max(maxy, coords[1]);
      return;
    }
    coords.forEach(walk);
  };
  collection.features.forEach((feature) => walk(feature.geometry?.coordinates));
  if (![minx, miny, maxx, maxy].every((value) => Number.isFinite(value))) return null;
  if (Math.abs(minx) > 180 || Math.abs(maxx) > 180 || Math.abs(miny) > 90 || Math.abs(maxy) > 90) return null;
  return [minx, miny, maxx, maxy];
}

function geographicBounds(layer: ProductLayer): [number, number, number, number] | null {
  const display = layer.metadata_json?.display;
  if (!display || typeof display !== "object") return null;
  const meta = display as Record<string, unknown>;
  const crs = String(meta.crs ?? "").toUpperCase();
  if (!crs.includes("4326") && !crs.includes("4490") && crs !== "CRS84") return null;
  const transform = Array.isArray(meta.transform) ? meta.transform.map(Number) : [];
  const width = Number(meta.width);
  const height = Number(meta.height);
  if (transform.length !== 6 || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  const [ox, resx, , oy, , resy] = transform;
  const xs = [ox, ox + width * resx];
  const ys = [oy, oy + height * resy];
  const minx = Math.min(...xs);
  const maxx = Math.max(...xs);
  const miny = Math.min(...ys);
  const maxy = Math.max(...ys);
  if (Math.abs(minx) > 180 || Math.abs(maxx) > 180 || Math.abs(miny) > 90 || Math.abs(maxy) > 90) return null;
  return [minx, miny, maxx, maxy];
}

export function reviewRasterSpecs(
  product: { id: string; flood_event_status?: string | null },
  layers: ProductLayer[],
  fallbackBounds: [number, number, number, number] | null,
): RasterSpec[] {
  const present = new Set(layers.map((layer) => layer.layer_key));
  const allowed = new Set(rasterKeysForStatus(product.flood_event_status));
  return RASTER_ORDER.flatMap((item) => {
    if (!allowed.has(item.key) || !present.has(item.key)) return [];
    const layer = layers.find((row) => row.layer_key === item.key);
    const bounds = (layer ? geographicBounds(layer) : null) ?? fallbackBounds;
    if (!bounds) return [];
    const title =
      product.flood_event_status === "computed"
        ? item.title
        : item.title.includes("本次淹没")
          ? "提取水体（未扣本底）"
          : item.title;
    return [
      {
        id: `${product.id}:raster:${item.key}`,
        title,
        visible: true,
        url: tileUrl(productTilePath(product.id, item.key)),
        bounds,
      },
    ];
  });
}

export async function loadReviewRasters(
  product: { id: string; flood_event_status?: string | null },
  fallbackBounds: [number, number, number, number] | null,
): Promise<RasterSpec[]> {
  try {
    const layers = await api.productLayers(product.id);
    return reviewRasterSpecs(product, layers, fallbackBounds);
  } catch {
    return [];
  }
}
