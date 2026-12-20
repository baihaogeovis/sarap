import { useEffect, useRef, useState } from "react";
import OlMap from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import ImageTile from "ol/ImageTile";
import type Tile from "ol/Tile";
import type Layer from "ol/layer/Layer";
import GeoJSON from "ol/format/GeoJSON";
import { fromLonLat, toLonLat, transformExtent } from "ol/proj";
import { createEmpty, extend, isEmpty, type Extent } from "ol/extent";
import { Fill, Stroke, Style } from "ol/style";
import type { FeatureLike } from "ol/Feature";
import { loadAuthorizedBlob } from "@sarap/api-client";
import type { LayerSpec } from "./layers";
import { attachSwipe } from "./swipe";
import { exportMapPng } from "./exportPng";
import { depthKey } from "../../ui/format";
import type { RasterSpec } from "./specs";

export type { RasterSpec };

type Props = {
  layers: LayerSpec[];
  rasters?: RasterSpec[];
  center?: [number, number];
  zoom?: number;
  fitToken?: string;
  notice?: string;
  compact?: boolean;
  /** Hide the built-in toolbar. Map-first pages draw their own floating chrome. */
  bare?: boolean;
  baseMap?: boolean;
  sampleAt?: (lon: number, lat: number) => Promise<string[]>;
  swipe?: boolean;
  swipeRatio?: number;
  clipLayerIds?: string[];
  identifyEnabled?: boolean;
  onIdentify?: (info: Record<string, unknown> | null) => void;
  onMap?: (map: OlMap | null) => void;
};

const patterns = new globalThis.Map<string, CanvasPattern | null>();

function hatch(color: string): CanvasPattern | null {
  const cached = patterns.get(color);
  if (cached !== undefined) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, 16);
  ctx.lineTo(16, 0);
  ctx.stroke();
  const pattern = ctx.createPattern(canvas, "repeat");
  patterns.set(color, pattern);
  return pattern;
}

function loadAuthTile(tile: Tile, src: string) {
  if (!(tile instanceof ImageTile)) return;
  const image = tile.getImage();
  if (!(image instanceof HTMLImageElement)) return;
  loadAuthorizedBlob(src)
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      image.onload = () => URL.revokeObjectURL(url);
      image.src = url;
    })
    .catch(() => {
      image.src = "";
    });
}

function styleFor(spec: LayerSpec) {
  return (feature: FeatureLike) => {
    const affected = feature.get("affected");
    const muted = affected === false;
    const color = muted ? "#8AA6B2" : spec.color;
    const width = spec.strokeWidth ?? (spec.kind === "road" ? 3 : spec.fill === false ? 2 : 1.6);
    const hatched = !muted && spec.fill !== false && (spec.kind === "water" || spec.kind === "event");
    const pattern = hatched ? hatch(color) : null;
    const styles: Style[] = [];
    if (spec.fill !== false && !muted) {
      styles.push(new Style({ fill: new Fill({ color: `${color}22` }) }));
      if (pattern) styles.push(new Style({ fill: new Fill({ color: pattern }) }));
    }
    styles.push(
      new Style({
        stroke: new Stroke({
          color,
          width,
          lineDash: muted ? [5, 4] : undefined,
        }),
      }),
    );
    return styles;
  };
}

function cleanIdentify(info: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!info) return null;
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(info)) {
    if (key === "geometry" || depthKey(key)) continue;
    next[key] = value;
  }
  return Object.keys(next).length ? next : null;
}

export function MapView({
  layers,
  rasters = [],
  center = [116.5, 39.85],
  zoom = 9,
  fitToken = "",
  notice,
  compact = false,
  bare = false,
  baseMap = true,
  sampleAt,
  swipe,
  swipeRatio,
  clipLayerIds,
  identifyEnabled = true,
  onIdentify,
  onMap,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const [internalSwipe, setInternalSwipe] = useState(false);
  const [internalRatio, setInternalRatio] = useState(0.5);
  const [identify, setIdentify] = useState<Record<string, unknown> | null>(null);
  const [tileState, setTileState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const ratioRef = useRef(swipeRatio ?? internalRatio);
  const fittedToken = useRef("");
  const pendingFit = useRef<{ token: string; extent: Extent } | null>(null);
  const sampleRef = useRef(sampleAt);
  const identifyRef = useRef(onIdentify);
  const enabledRef = useRef(identifyEnabled);
  sampleRef.current = sampleAt;
  identifyRef.current = onIdentify;
  enabledRef.current = identifyEnabled;
  const swipeOn = swipe ?? internalSwipe;
  const clipKey = clipLayerIds?.join(",") ?? "";
  ratioRef.current = swipeRatio ?? internalRatio;

  const fitPending = () => {
    const map = mapRef.current;
    const pending = pendingFit.current;
    if (!map || !pending) return false;
    if (fittedToken.current === pending.token) return true;
    map.updateSize();
    const size = map.getSize();
    if (!size || size[0] < 2 || size[1] < 2 || isEmpty(pending.extent)) return false;
    fittedToken.current = pending.token;
    map.getView().fit(pending.extent, { padding: [48, 48, 48, 48], maxZoom: 16, duration: 0 });
    return true;
  };

  useEffect(() => {
    if (!host.current) return;
    const map = new OlMap({
      target: host.current,
      layers: [new TileLayer({ source: new OSM() })],
      view: new View({ center: fromLonLat(center), zoom }),
      controls: [],
    });
    map.on("singleclick", (event) => {
      if (!enabledRef.current) return;
      let found: Record<string, unknown> | null = null;
      map.forEachFeatureAtPixel(event.pixel, (feature) => {
        found = { ...(feature.getProperties() as Record<string, unknown>) };
        delete found.geometry;
        return true;
      });
      const [lon, lat] = toLonLat(event.coordinate);
      const sample = sampleRef.current;
      const publish = (info: Record<string, unknown> | null) => {
        const cleaned = cleanIdentify(info);
        identifyRef.current?.(cleaned);
        setIdentify(cleaned);
      };
      if (!sample) {
        publish(found);
        return;
      }
      sample(lon, lat)
        .then((titles) => {
          const next: Record<string, unknown> = { ...(found ?? {}) };
          if (titles.length) next["范围"] = titles.join("、");
          publish(Object.keys(next).length ? next : null);
        })
        .catch(() => publish(found));
    });
    mapRef.current = map;
    onMap?.(map);
    const observer = new ResizeObserver(() => {
      fitPending();
    });
    observer.observe(host.current);
    return () => {
      observer.disconnect();
      onMap?.(null);
      map.setTarget(undefined);
      mapRef.current = null;
    };
    // The view is created once. Later area changes refit from `fitToken`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    mapRef.current?.getLayers().item(0)?.setVisible(baseMap);
  }, [baseMap]);

  useEffect(() => {
    ratioRef.current = swipeRatio ?? internalRatio;
    mapRef.current?.render();
  }, [swipeRatio, internalRatio]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const existing = map.getLayers().getArray().slice(1);
    existing.forEach((layer) => map.removeLayer(layer));
    const format = new GeoJSON();
    const created: VectorLayer<VectorSource>[] = [];
    const rasterBounds: Array<[number, number, number, number]> = [];
    const visibleRasters = rasters.filter((spec) => spec.visible && spec.url);
    let pending = 0;
    let failed = 0;
    let loaded = 0;
    const publishTiles = () => {
      if (!visibleRasters.length) {
        setTileState("idle");
        return;
      }
      if (pending > 0) setTileState("loading");
      else if (failed > 0 && loaded === 0) setTileState("error");
      else if (failed > 0) setTileState("error");
      else setTileState("ready");
    };
    if (visibleRasters.length) setTileState("loading");
    else setTileState("idle");
    visibleRasters.forEach((spec) => {
      rasterBounds.push(spec.bounds);
      const extent = transformExtent(spec.bounds, "EPSG:4326", "EPSG:3857");
      const source = new XYZ({
        url: spec.url,
        wrapX: false,
        maxZoom: 19,
        tileLoadFunction: loadAuthTile,
        transition: 0,
      });
      source.on("tileloadstart", () => {
        pending += 1;
        publishTiles();
      });
      source.on("tileloadend", () => {
        pending = Math.max(0, pending - 1);
        loaded += 1;
        publishTiles();
      });
      source.on("tileloaderror", () => {
        pending = Math.max(0, pending - 1);
        failed += 1;
        publishTiles();
      });
      map.addLayer(
        new TileLayer({
          source,
          extent,
          properties: { id: spec.id, kind: "raster" },
        }),
      );
    });
    const visible = layers.filter((spec) => spec.visible && spec.geojson);
    visible.forEach((spec) => {
      const source = new VectorSource({
        features: format.readFeatures(spec.geojson, {
          dataProjection: "EPSG:4326",
          featureProjection: "EPSG:3857",
        }),
      });
      const layer = new VectorLayer({
        source,
        style: styleFor(spec),
        properties: { id: spec.id, kind: spec.kind },
      });
      map.addLayer(layer);
      created.push(layer);
    });
    if (fitToken && fitToken !== fittedToken.current && (created.length || rasterBounds.length)) {
      const productLayers = created.filter((_, index) => visible[index]?.kind !== "other");
      const extent = createEmpty();
      productLayers.forEach((layer) => extend(extent, layer.getSource()?.getExtent() ?? createEmpty()));
      rasterBounds.forEach((bounds) => extend(extent, transformExtent(bounds, "EPSG:4326", "EPSG:3857")));
      if (isEmpty(extent)) {
        created.forEach((layer) => extend(extent, layer.getSource()?.getExtent() ?? createEmpty()));
      }
      pendingFit.current = { token: fitToken, extent };
      fittedToken.current = "";
      fitPending();
    }
    if (!swipeOn) return undefined;
    const clip = new Set(clipLayerIds ?? []);
    const targets = map.getLayers().getArray().filter((layer) => {
      const id = String(layer.get("id") ?? "");
      if (clip.size) return clip.has(id);
      return layer.get("kind") === "event";
    });
    const disposers = targets.map((layer) => attachSwipe(map, layer as Layer, () => ratioRef.current));
    return () => disposers.forEach((dispose) => dispose());
    // clipKey is the stable identity of clipLayerIds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, rasters, swipeOn, fitToken, clipKey]);

  const tileNotice =
    tileState === "loading"
      ? "正在加载 Sentinel-1 栅格瓦片…"
      : tileState === "error"
        ? "部分栅格瓦片加载失败。可刷新页面后重试，矢量范围仍可查看。"
        : "";

  return (
    <div className={`${compact ? "map-wrap compact" : "map-wrap"}${bare ? " bare" : ""}`}>
      {!bare && (
        <div className="map-toolbar">
          <button className={`btn sm ${internalSwipe ? "accent" : "ghost"}`} onClick={() => setInternalSwipe((value) => !value)} type="button">
            {internalSwipe ? "关闭卷帘" : "卷帘对比"}
          </button>
          {internalSwipe && (
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={internalRatio}
              onChange={(event) => setInternalRatio(Number(event.target.value))}
              aria-label="卷帘位置"
            />
          )}
          <button className="btn sm ghost" type="button" onClick={() => mapRef.current && exportMapPng(mapRef.current)}>
            导出 PNG
          </button>
        </div>
      )}
      {!bare && notice && <div className="map-empty">{notice}</div>}
      {tileNotice && <div className={`map-tile-status${tileState === "error" ? " fail" : ""}`}>{tileNotice}</div>}
      {!bare && identify && (
        <div className="identify-pop">
          <strong>点选查询</strong>
          {Object.entries(identify).map(([key, value]) => (
            <div key={key}>
              <span className="hint">{key}</span>
              <div>{String(value)}</div>
            </div>
          ))}
          <p className="hint">不展示水深。</p>
        </div>
      )}
      <div ref={host} className="map-host" />
    </div>
  );
}
