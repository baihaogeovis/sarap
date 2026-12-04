import { apiBase, type MapPayload, type MapRasterLayer } from "../../api/client";
import { COLORS, type FeatureCollection, type LayerSpec } from "./layers";

export type RasterSpec = {
  id: string;
  title: string;
  visible: boolean;
  url: string;
  bounds: [number, number, number, number];
};

export function colorFor(kind: LayerSpec["kind"]): string {
  if (kind === "event") return COLORS.event;
  if (kind === "baseline") return COLORS.baseline;
  if (kind === "qc") return COLORS.qc;
  if (kind === "admin") return COLORS.admin;
  if (kind === "road") return COLORS.road;
  if (kind === "settlement") return COLORS.settlement;
  if (kind === "cropland") return COLORS.cropland;
  if (kind === "water") return COLORS.water;
  return COLORS.other;
}

function rasterBounds(raster: MapRasterLayer): [number, number, number, number] | null {
  const [minx, miny, maxx, maxy] = raster.bounds ?? [];
  if (![minx, miny, maxx, maxy].every((value) => Number.isFinite(value))) return null;
  if (Math.abs(minx) > 180 || Math.abs(maxx) > 180 || Math.abs(miny) > 90 || Math.abs(maxy) > 90) return null;
  return [minx, miny, maxx, maxy];
}

function safeTitle(title: string, floodStatus: string): string {
  if (floodStatus === "computed") return title;
  if (title.includes("本次淹没")) return "提取水体（未扣本底）";
  return title;
}

export function rasterSpecs(
  product: MapPayload["products"][number] | null | undefined,
  hidden: Record<string, boolean>,
): RasterSpec[] {
  if (!product) return [];
  return (product.rasters ?? []).flatMap((raster) => {
    const bounds = rasterBounds(raster);
    if (!bounds) return [];
    const id = `${product.id}:raster:${raster.layer_key}`;
    return [
      {
        id,
        title: safeTitle(raster.title, product.flood_event_status),
        visible: hidden[id] !== true,
        url: `${apiBase()}${raster.tile_template}`,
        bounds,
      },
    ];
  });
}

export function vectorSpecs(
  product: MapPayload["products"][number] | null | undefined,
  hidden: Record<string, boolean>,
  rasterKinds: Set<string>,
): LayerSpec[] {
  if (!product) return [];
  const specs: LayerSpec[] = [];
  for (const layer of product.layers ?? []) {
    if (layer.kind === "cropland" && !layer.geojson?.features?.length) continue;
    if (rasterKinds.has(layer.kind) && (layer.kind === "water" || layer.kind === "event" || layer.kind === "baseline")) {
      continue;
    }
    const id = `${product.id}:${layer.layer_key}:${layer.kind}`;
    specs.push({
      id,
      title: safeTitle(layer.title, product.flood_event_status),
      kind: layer.kind,
      color: colorFor(layer.kind),
      visible: hidden[id] !== true,
      fill: layer.fill !== false && layer.kind !== "admin" && layer.kind !== "road",
      strokeWidth: layer.kind === "road" ? 3 : layer.kind === "admin" ? 2 : undefined,
      geojson: layer.geojson as FeatureCollection,
    });
  }
  return specs;
}

export function aoiSpec(payload: MapPayload | null, hidden: Record<string, boolean>): LayerSpec | null {
  const aoi = payload?.area.aoi;
  if (!aoi?.features?.length) return null;
  return {
    id: "area-aoi",
    title: "试点区范围",
    kind: "other",
    color: COLORS.other,
    visible: hidden["area-aoi"] !== true,
    fill: false,
    geojson: aoi as FeatureCollection,
  };
}
