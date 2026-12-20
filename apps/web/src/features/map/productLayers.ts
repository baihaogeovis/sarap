import { api, type MapGeoJson } from "@sarap/api-client";
import { colorFor } from "./specs";
import type { FeatureCollection, GeoFeature, LayerSpec } from "./layers";

const VECTOR_KEYS = [
  "water_current_poly",
  "flood_event_poly",
  "impact_road",
  "impact_settlement",
  "impact_admin_poly",
  "impact_cropland",
] as const;

function classCode(feature: GeoFeature): number | null {
  const raw = feature.properties?.class_code;
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(value) ? value : null;
}

function collection(features: GeoFeature[]): FeatureCollection {
  return { type: "FeatureCollection", features };
}

function push(
  specs: LayerSpec[],
  id: string,
  title: string,
  kind: LayerSpec["kind"],
  features: GeoFeature[],
) {
  if (!features.length) return;
  specs.push({
    id,
    title,
    kind,
    color: colorFor(kind),
    visible: true,
    fill: kind !== "admin" && kind !== "road",
    strokeWidth: kind === "road" ? 3 : kind === "admin" ? 2 : undefined,
    geojson: collection(features),
  });
}

/**
 * Vectors for a product the duty officer is reviewing.
 * Without a published baseline, class 2/3 are not drawn as 本次淹没.
 */
export async function loadReviewLayers(product: { id: string; flood_event_status?: string | null }): Promise<LayerSpec[]> {
  let keys: string[] = [...VECTOR_KEYS];
  try {
    const rows = await api.productLayers(product.id);
    const present = new Set(rows.map((row) => row.layer_key));
    keys = VECTOR_KEYS.filter((key) => present.has(key));
  } catch {
    keys = ["water_current_poly"];
  }
  if (product.flood_event_status !== "computed") {
    keys = keys.filter((key) => key !== "flood_event_poly");
  }
  const specs: LayerSpec[] = [];
  for (const key of keys) {
    let geojson: MapGeoJson;
    try {
      geojson = await api.layerGeojson(product.id, key);
    } catch {
      continue;
    }
    const features = (geojson.features ?? []) as GeoFeature[];
    if (!features.length) continue;
    if (key === "impact_cropland") {
      push(specs, `${product.id}:cropland`, "耕地", "cropland", features);
      continue;
    }
    if (key === "impact_road") {
      push(specs, `${product.id}:road`, "道路", "road", features);
      continue;
    }
    if (key === "impact_settlement") {
      push(specs, `${product.id}:settlement`, "居民点", "settlement", features);
      continue;
    }
    if (key === "impact_admin_poly") {
      push(specs, `${product.id}:admin`, "行政区", "admin", features);
      continue;
    }
    if (key === "flood_event_poly" && product.flood_event_status === "computed") {
      push(specs, `${product.id}:event`, "本次淹没", "event", features);
      continue;
    }
    if (product.flood_event_status === "computed" && key === "water_current_poly") {
      const baseline = features.filter((feature) => classCode(feature) === 2);
      const event = features.filter((feature) => classCode(feature) === 3);
      const extracted = features.filter((feature) => classCode(feature) === 5);
      push(specs, `${product.id}:baseline`, "本底水体", "baseline", baseline);
      if (!keys.includes("flood_event_poly")) push(specs, `${product.id}:event`, "本次淹没", "event", event);
      push(specs, `${product.id}:water`, "当期水体", "water", extracted);
      continue;
    }
    const extracted = features.filter((feature) => {
      const code = classCode(feature);
      return code == null || code === 5;
    });
    const label = product.flood_event_status === "baseline_missing" ? "提取水体（未扣本底）" : "提取水体 / 当期水体";
    push(specs, `${product.id}:water`, label, "water", extracted.length ? extracted : features.filter((feature) => {
      const code = classCode(feature);
      return code !== 2 && code !== 3 && code !== 0 && code !== 1;
    }));
  }
  return specs;
}
