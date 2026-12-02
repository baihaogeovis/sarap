import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { api, type ImpactSummary } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { MapView } from "../features/map/MapView";
import { collectionCenter, type FeatureCollection } from "../features/map/layers";
import { aoiSpec, rasterSpecs, vectorSpecs } from "../features/map/specs";
import { usePublishedMap } from "../features/map/usePublishedMap";
import { listScenes } from "../scenes/registry";
import { useProject } from "../shell/ProjectContext";
import { areaReadout, formatMonthDay } from "../ui/format";

export function MapPage() {
  const { project, areas } = useProject();
  const { isReadonly } = useAuth();
  const registered = listScenes();
  const [params, setParams] = useSearchParams();
  const present = params.get("present") === "1";
  const [sceneCode, setSceneCode] = useState(registered[0]?.code ?? "");
  const [areaId, setAreaId] = useState("");
  const [idA, setIdA] = useState("");
  const [idB, setIdB] = useState("");
  const [focus, setFocus] = useState<"a" | "b">("b");
  const [swipe, setSwipe] = useState(false);
  const [ratio, setRatio] = useState(0.5);
  const [queryOn, setQueryOn] = useState(false);
  const [baseMap, setBaseMap] = useState(true);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [hit, setHit] = useState<Record<string, unknown> | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!areas.length) {
      setAreaId("");
      return;
    }
    if (areas.some((area) => area.id === areaId)) return;
    setAreaId((areas.find((area) => area.is_pilot) ?? areas[0]).id);
  }, [areas, areaId]);

  const map = usePublishedMap(areaId, project?.id, sceneCode);
  const products = map.payload?.products ?? [];

  useEffect(() => {
    const sorted = [...(map.payload?.products ?? [])].sort((left, right) =>
      String(left.acquisition_start ?? "").localeCompare(String(right.acquisition_start ?? "")),
    );
    const ids = sorted.map((product) => product.id);
    if (!ids.length) {
      setIdA("");
      setIdB("");
      return;
    }
    setIdA((current) => (ids.includes(current) ? current : ids[0]));
    setIdB((current) => (ids.includes(current) ? current : ids[ids.length - 1]));
  }, [map.payload]);

  useEffect(() => {
    if (!present) return;
    if (idA && idB && idA !== idB) setSwipe(true);
  }, [present, idA, idB]);

  const productA = products.find((product) => product.id === idA) ?? null;
  const productB = products.find((product) => product.id === idB) ?? null;
  const focused = swipe ? productB : focus === "a" ? productA : productB;

  const rasterKinds = useMemo(() => {
    const kinds = new Set<string>();
    for (const raster of focused?.rasters ?? []) kinds.add(raster.kind);
    return kinds;
  }, [focused]);

  const built = useMemo(() => {
    const outline = aoiSpec(map.payload, hidden);
    if (swipe && productA && productB) {
      const rightVectors = vectorSpecs(productB, hidden, rasterKinds);
      const rightRasters = rasterSpecs(productB, hidden);
      const clip = [...rightVectors, ...rightRasters]
        .filter((layer) => layer.id.includes(":water") || layer.id.includes(":event") || layer.id.includes(":baseline") || layer.id.includes(":raster:"))
        .map((layer) => layer.id);
      return {
        layers: [...(outline ? [outline] : []), ...vectorSpecs(productA, hidden, rasterKinds), ...rightVectors],
        rasters: [...rasterSpecs(productA, hidden), ...rightRasters],
        clip,
      };
    }
    const vectors = vectorSpecs(focused, hidden, rasterKinds);
    return {
      layers: [...(outline ? [outline] : []), ...vectors],
      rasters: rasterSpecs(focused, hidden),
      clip: [] as string[],
    };
  }, [swipe, productA, productB, focused, hidden, rasterKinds, map.payload]);

  const center = useMemo<[number, number]>(() => {
    return collectionCenter((map.payload?.area.aoi ?? null) as FeatureCollection | null) ?? [116.4, 39.9];
  }, [map.payload]);

  const notice = !project
    ? "正在读取项目…"
    : !areas.length && map.phase !== "loading"
      ? "当前项目还没有区域。"
      : map.phase === "loading"
        ? "正在读取已发布产品…"
        : map.phase === "error"
          ? map.error
          : !products.length
            ? "该区域没有已发布产品。默认一张图只显示已发布范围，已撤回的不出现。"
            : "";

  const readout = focused ? areaReadout(focused) : null;
  const labelA = formatMonthDay(productA?.acquisition_start) || "时相 A";
  const labelB = formatMonthDay(productB?.acquisition_start) || "时相 B";
  const compareTitle = readout?.hasBaseline ? "已发布淹没范围" : "已发布提取水体";

  function toggle(id: string, visible: boolean) {
    setHidden((current) => ({ ...current, [id]: visible }));
  }

  function setPresent(on: boolean) {
    const next = new URLSearchParams(params);
    if (on) {
      next.set("present", "1");
      if (productA && productB && productA.id !== productB.id) setSwipe(true);
    } else {
      next.delete("present");
    }
    setParams(next, { replace: true });
  }

  function dragSwipe(event: ReactPointerEvent) {
    const bounds = stageRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const apply = (clientX: number) => {
      const next = (clientX - bounds.left) / bounds.width;
      setRatio(Math.min(0.92, Math.max(0.08, next)));
    };
    apply(event.clientX);
    const move = (ev: PointerEvent) => apply(ev.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const sampleAt =
    queryOn && focused
      ? async (lon: number, lat: number) => {
          const found = await api.identify(focused.id, lon, lat);
          return found.hits.map((item) => (readout?.hasBaseline ? item.title : item.title.replace("本次淹没", "提取水体")));
        }
      : undefined;

  return (
    <div className="stage" ref={stageRef}>
      <MapView
        bare
        layers={built.layers}
        rasters={built.rasters}
        center={center}
        baseMap={baseMap}
        swipe={swipe}
        swipeRatio={ratio}
        clipLayerIds={built.clip}
        identifyEnabled={queryOn}
        sampleAt={sampleAt}
        onIdentify={setHit}
        fitToken={`${areaId}:${focused?.id ?? ""}:${swipe}:${built.layers.map((layer) => layer.id).join(",")}`}
      />
      {present ? (
        <header className="present-bar">
          <div>
            <h1 className="present-title">
              {map.payload?.area.name ?? "区域"} · {compareTitle}
            </h1>
            <p className="present-sub">
              {project?.name} · 时相对比 {labelA} / {labelB} · 会商投屏
            </p>
          </div>
          <button className="btn ghost" type="button" onClick={() => setPresent(false)}>
            退出投屏
          </button>
        </header>
      ) : (
        <>
          <aside className="panel float layer-card">
            <h3>图层</h3>
            <p className="hint">只显示已发布成果。未发布或已撤回的产品默认不出现在此。</p>
            <label className="check">
              <input type="checkbox" checked={baseMap} onChange={(event) => setBaseMap(event.target.checked)} />
              <span>底图 · 电子地图</span>
            </label>
            <div className="field">
              <label>区域</label>
              <select value={areaId} onChange={(event) => setAreaId(event.target.value)}>
                {areas.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>场景</label>
              <select value={sceneCode} onChange={(event) => setSceneCode(event.target.value)}>
                {registered.map((scene) => (
                  <option key={scene.code} value={scene.code}>
                    {scene.name}
                  </option>
                ))}
              </select>
            </div>
            {built.layers
              .filter((layer) => layer.id !== "area-aoi")
              .map((layer) => (
                <label key={layer.id} className="check">
                  <input type="checkbox" checked={layer.visible} onChange={() => toggle(layer.id, layer.visible)} />
                  <span>{layer.title}</span>
                </label>
              ))}
            {built.rasters.map((raster) => (
              <label key={raster.id} className="check">
                <input type="checkbox" checked={raster.visible} onChange={() => toggle(raster.id, raster.visible)} />
                <span>{raster.title}</span>
              </label>
            ))}
            <label className="check">
              <input
                type="checkbox"
                checked={hidden["area-aoi"] !== true}
                onChange={() => toggle("area-aoi", hidden["area-aoi"] !== true)}
              />
              <span>试点区范围</span>
            </label>
            {swipe && (
              <p className="hint mt8">
                卷帘对比已开启：左侧 {labelA} 时相，右侧 {labelB} 时相。
              </p>
            )}
            {map.payload?.area.analysis_crs && <p className="hint">分析坐标系 {map.payload.area.analysis_crs}</p>}
          </aside>
          <div className="map-tools">
            <div className={`seg ${!swipe && focus === "a" ? "on" : ""}`} onClick={() => { setFocus("a"); setSwipe(false); }}>
              时相 A
              <select
                value={idA}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => {
                  setIdA(event.target.value);
                  setFocus("a");
                  setSwipe(false);
                }}
              >
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {formatMonthDay(product.acquisition_start) || product.title}
                  </option>
                ))}
              </select>
            </div>
            <div className={`seg ${!swipe && focus === "b" ? "on" : ""}`} onClick={() => { setFocus("b"); setSwipe(false); }}>
              时相 B
              <select
                value={idB}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => {
                  setIdB(event.target.value);
                  setFocus("b");
                  setSwipe(false);
                }}
              >
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {formatMonthDay(product.acquisition_start) || product.title}
                  </option>
                ))}
              </select>
            </div>
            <button className={`seg ${swipe ? "accent" : ""}`} type="button" onClick={() => setSwipe((value) => !value)}>
              卷帘对比
            </button>
            <button className={`seg ${queryOn ? "on" : ""}`} type="button" onClick={() => { setQueryOn((value) => !value); setHit(null); }}>
              点选查询
            </button>
            <button className="seg" type="button" onClick={() => setPresent(true)}>
              会商投屏
            </button>
          </div>
          {queryOn && hit && focused && (
            <aside className="panel float identify-card">
              <h3>点选查询</h3>
              <div className="id-row">
                <span>图层</span>
                <strong>{focused.title}</strong>
              </div>
              <div className="id-row">
                <span>类型</span>
                <strong>{String(hit["范围"] ?? readout?.primaryLabel ?? "提取水体")}</strong>
              </div>
              <div className="id-row">
                <span>时相</span>
                <strong>{formatMonthDay(focused.acquisition_start) || "—"}</strong>
              </div>
              <div className="id-row">
                <span>版本</span>
                <strong>已发布 v{focused.version}</strong>
              </div>
              <div className="id-row">
                <span>面积</span>
                <strong>{readout?.primary ?? "—"}</strong>
              </div>
              {focused.s1_product_id && (
                <div className="id-row">
                  <span>Sentinel-1</span>
                  <strong>{focused.s1_product_id}</strong>
                </div>
              )}
              <p className="hint mt8">不展示水深。{isReadonly ? "只读角色仅可查看已发布字段。" : ""}</p>
            </aside>
          )}
        </>
      )}
      {swipe && (
        <>
          <span className="phase-pill" style={{ left: "22%" }}>
            {labelA} 时相
          </span>
          <span className="phase-pill" style={{ left: "62%" }}>
            {labelB} 时相
          </span>
          <div className="swipe-line" style={{ left: `${ratio * 100}%` }} />
          <button className="swipe-handle" style={{ left: `${ratio * 100}%` }} type="button" aria-label="拖动卷帘" onPointerDown={dragSwipe}>
            <i className="chev left" />
            <i className="chev right" />
          </button>
        </>
      )}
      {notice && <div className="map-empty">{notice}</div>}
      <div className={`legend float ${present ? "lg" : ""}`}>
        <div className="legend-row">
          <i className="swatch" /> 河道
        </div>
        {readout?.hasBaseline ? (
          <>
            <div className="legend-row">
              <i className="swatch baseline" /> 本底水
            </div>
            <div className="legend-row">
              <i className="swatch hatch" /> 本次淹没
            </div>
          </>
        ) : (
          <div className="legend-row">
            <i className="swatch hatch" /> 已发布提取水体
          </div>
        )}
        {present && <p className="hint mt8">无水深 · 仅已发布成果</p>}
      </div>
      {focused && !present && <ImpactNote product={focused} />}
    </div>
  );
}

function ImpactNote({
  product,
}: {
  product: {
    flood_event_status: string;
    impact?: ImpactSummary;
    geopdf_path?: string | null;
  };
}) {
  const impact = product.impact;
  const [pdfError, setPdfError] = useState("");
  if (!impact?.impact_configured && !product.geopdf_path) return null;
  return (
    <aside className="panel float" style={{ left: 16, bottom: 16, width: 260, top: "auto" }}>
      {impact?.impact_configured && (
        <>
          <div className="stat-line">
            <span>受影响道路</span>
            <strong>
              {impact.affected_road_count ?? 0} 条 / {impact.affected_road_length_m ?? 0} m
            </strong>
          </div>
          <div className="stat-line">
            <span>受影响居民点</span>
            <strong>{impact.affected_settlement_count ?? 0} 个</strong>
          </div>
        </>
      )}
      {product.geopdf_path && (
        <button
          className="btn sm mt8"
          type="button"
          onClick={() => {
            setPdfError("");
            api.download(product.geopdf_path || "", "emergency-map.pdf").catch(() => setPdfError("GeoPDF 下载失败"));
          }}
        >
          下载 GeoPDF
        </button>
      )}
      {pdfError && <p className="error">{pdfError}</p>}
      <p className="hint mt8">统计基于雷达提取范围，不含水深。分析用区域坐标系。</p>
    </aside>
  );
}
