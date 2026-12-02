import { useMemo } from "react";
import type Map from "ol/Map";
import { api, apiBase, type BriefingDocument, type MapLayerKind, type MapRasterLayer } from "../../api/client";
import { MapView, type RasterSpec } from "../map/MapView";
import { COLORS, collectionCenter, type FeatureCollection, type LayerSpec } from "../map/layers";
import { formatArea, formatShanghai } from "../../ui/format";

function colorFor(kind: MapLayerKind): string {
  if (kind === "event") return COLORS.event;
  if (kind === "baseline") return COLORS.baseline;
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

export function BriefingSheet({
  document,
  title,
  conclusion,
  onMap,
}: {
  document: BriefingDocument;
  title?: string;
  conclusion?: string;
  onMap?: (map: Map | null) => void;
}) {
  const rasterKinds = useMemo(() => new Set((document.rasters ?? []).map((raster) => raster.kind)), [document]);
  const rasters = useMemo<RasterSpec[]>(() => {
    return (document.rasters ?? []).flatMap((raster) => {
      const bounds = rasterBounds(raster);
      if (!bounds) return [];
      return [
        {
          id: `raster:${raster.layer_key}`,
          title: raster.title,
          visible: true,
          url: `${apiBase()}${raster.tile_template}`,
          bounds,
        },
      ];
    });
  }, [document]);
  const layers = useMemo<LayerSpec[]>(() => {
    const specs: LayerSpec[] = [];
    if (document.area.aoi?.features?.length) {
      specs.push({
        id: "area-aoi",
        title: "区域范围",
        kind: "other",
        color: COLORS.other,
        visible: true,
        fill: false,
        geojson: document.area.aoi as FeatureCollection,
      });
    }
    for (const layer of document.layers) {
      if (layer.kind === "cropland" && !layer.geojson?.features?.length) continue;
      if (rasterKinds.has(layer.kind) && (layer.kind === "water" || layer.kind === "event" || layer.kind === "baseline")) {
        continue;
      }
      const flood = document.flood_event_status === "computed";
      const layerTitle = !flood && layer.title.includes("本次淹没") ? "提取水体（未扣本底）" : layer.title;
      specs.push({
        id: `${layer.layer_key}:${layer.kind}`,
        title: layerTitle,
        kind: layer.kind,
        color: colorFor(layer.kind),
        visible: true,
        fill: layer.fill !== false && layer.kind !== "admin" && layer.kind !== "road",
        strokeWidth: layer.kind === "road" ? 3 : undefined,
        geojson: layer.geojson as FeatureCollection,
      });
    }
    return specs;
  }, [document, rasterKinds]);

  const center = useMemo<[number, number]>(() => {
    const raster = (document.rasters ?? []).map(rasterBounds).find((bounds) => bounds != null);
    if (raster) return [(raster[0] + raster[2]) / 2, (raster[1] + raster[3]) / 2];
    const focus = document.layers.find((layer) => layer.kind === "event" || layer.kind === "water") ?? document.layers[0];
    return (
      collectionCenter((focus?.geojson ?? null) as FeatureCollection | null) ??
      collectionCenter((document.area.aoi ?? null) as FeatureCollection | null) ??
      [116.4, 39.9]
    );
  }, [document]);

  const stats = document.stats;
  const fitToken = `${document.product?.id ?? "empty"}:${layers.map((layer) => layer.id).join(",")}:${rasters.map((raster) => raster.id).join(",")}`;
  const acquired = document.product?.acquisition_start
    ? formatShanghai(document.product.acquisition_start, { year: "numeric", month: "2-digit", day: "2-digit" })
    : "";

  return (
    <article className="brief-sheet">
      <p className="sheet-kicker">SARAP · 应急简报</p>
      <h3>{title || document.title}</h3>
      <p className="sheet-meta">
        项目 {document.area.name || "未选区域"}
        {document.area.analysis_crs ? ` · ${document.area.analysis_crs}` : ""}
        {acquired ? ` · 时相 ${acquired}` : ""}
        {document.product ? ` · 产品 v${document.product.version}（${document.product.status === "published" ? "已发布" : document.product.status}）` : ""}
        {document.basis_label ? ` · ${document.basis_label}` : ""}
      </p>
      <MapView
        bare
        compact
        layers={layers}
        rasters={rasters}
        center={center}
        zoom={15}
        fitToken={fitToken}
        onMap={onMap}
        identifyEnabled={false}
        sampleAt={
          document.product
            ? async (lon, lat) => {
                const found = await api.identify(document.product?.id || "", lon, lat);
                return found.hits.map((item) => item.title);
              }
            : undefined
        }
      />
      {document.empty && <p className="sheet-note">{document.notice}</p>}
      {stats.inundation_label && (
        <p className="sheet-note">
          {stats.inundation_label} {formatArea(stats.inundation_ha)}
          {document.flood_event_status === "computed" ? ` · 当期水体 ${formatArea(stats.water_current_ha)}` : ""}
        </p>
      )}
      <div className="sheet-conclusion">
        <strong>结论</strong>
        <p>{conclusion ?? document.conclusion}</p>
      </div>
      {document.omitted_product_ids.length > 0 && <p className="sheet-note">有引用产品未发布或已撤回，未画入本简报。</p>}
      <p className="sheet-note">{document.source_note}</p>
      <ul className="sheet-note">
        {document.footnotes.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </article>
  );
}
