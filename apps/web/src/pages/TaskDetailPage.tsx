import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError, api, type Product, type Task } from "@sarap/api-client";
import { useAuth } from "../auth/AuthContext";
import { MapView } from "../features/map/MapView";
import { collectionCenter, type FeatureCollection } from "../features/map/layers";
import { loadReviewLayers } from "../features/map/productLayers";
import { boundsFromGeojson, loadReviewRasters } from "../features/map/reviewRasters";
import { aoiSpec } from "../features/map/specs";
import { usePublishedMap } from "../features/map/usePublishedMap";
import type { LayerSpec } from "../features/map/layers";
import type { RasterSpec } from "../features/map/specs";
import { useProject } from "../shell/ProjectContext";
import { formatWindow, sceneLabel, taskPhase } from "../ui/format";
import { isActiveTask, productQcWarnings, taskClock, taskFailureDiagnostic } from "../ui/taskStatus";
import { Stepper } from "../ui/StageBar";

const TEMPLATE: Record<string, string> = {
  flood_pipeline: "洪水应急 / 全流程（默认）",
  water_extract: "洪水应急 / 水体提取（默认）",
  change_detect: "洪水应急 / 变化检测",
};

export function TaskDetailPage() {
  const { id = "" } = useParams();
  const { has } = useAuth();
  const { project, areas } = useProject();
  const [task, setTask] = useState<Task | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [review, setReview] = useState<LayerSpec[]>([]);
  const [rasters, setRasters] = useState<RasterSpec[]>([]);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stop = false;
    let timer = 0;
    async function tick(silent: boolean) {
      try {
        const next = await api.task(id);
        if (stop) return;
        setTask(next);
        const rows = await api.products(next.project_id, next.id);
        if (stop) return;
        setProducts(rows);
        if (!silent) setError("");
        if (isActiveTask(next.status)) timer = window.setTimeout(() => tick(true), 2000);
      } catch (err) {
        if (!stop) setError(err instanceof ApiError ? err.message : "加载失败");
        if (!stop && silent) timer = window.setTimeout(() => tick(true), 4000);
      } finally {
        if (!stop) setRefreshing(false);
      }
    }
    tick(false);
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [id]);

  useEffect(() => {
    if (!task || !isActiveTask(task.status)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [task?.status]);

  const product = products[0] ?? null;
  useEffect(() => {
    if (!product) {
      setReview([]);
      setRasters([]);
      return;
    }
    let cancelled = false;
    loadReviewLayers(product)
      .then(async (layers) => {
        if (cancelled) return;
        setReview(layers);
        const fallback =
          layers.map((layer) => boundsFromGeojson(layer.geojson)).find((bounds) => bounds != null) ?? null;
        const nextRasters = await loadReviewRasters(product, fallback);
        if (!cancelled) setRasters(nextRasters);
      })
      .catch(() => {
        if (!cancelled) {
          setReview([]);
          setRasters([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [product?.id, product?.flood_event_status]);

  const map = usePublishedMap(task?.area_id ?? "", project?.id);
  const outline = aoiSpec(map.payload, {});
  const layers = useMemo(() => {
    const vectors = rasters.length
      ? review.filter((layer) => layer.kind !== "water" && layer.kind !== "event" && layer.kind !== "baseline")
      : review;
    return outline ? [outline, ...vectors] : vectors;
  }, [outline, review, rasters.length]);
  const center = useMemo<[number, number]>(() => {
    return collectionCenter((map.payload?.area.aoi ?? null) as FeatureCollection | null) ?? [116.4, 39.9];
  }, [map.payload]);

  async function act(kind: "retry" | "cancel" | "refresh") {
    setError("");
    setRefreshing(true);
    try {
      if (kind === "refresh") {
        const next = await api.task(id);
        setTask(next);
        setProducts(await api.products(next.project_id, next.id));
        return;
      }
      const next = kind === "retry" ? await api.retryTask(id) : await api.cancelTask(id);
      setTask(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "操作失败");
    } finally {
      setRefreshing(false);
    }
  }

  if (!task && !error) return <p className="empty">加载任务…</p>;
  if (!task) return <p className="error">{error}</p>;

  const phase = taskPhase(task, products);
  const failed = phase.failed;
  const windowText = formatWindow(task.acquisition_start, task.acquisition_end);
  const clock = taskClock(task, now);
  const diagnostic = taskFailureDiagnostic(task);
  const warnings = productQcWarnings(product?.metadata_json);
  return (
    <div className="stage">
      <MapView
        bare
        layers={layers}
        rasters={rasters}
        center={center}
        fitToken={`${task.area_id}:${product?.id ?? ""}:${layers.map((layer) => layer.id).join(",")}:${rasters.map((raster) => raster.id).join(",")}`}
      />
      <Stepper index={phase.index} failed={failed} complete={phase.complete} />
      <aside className="panel float desk-card">
        <h2>{task.title}</h2>
        <p className="hint">
          {sceneLabel(task.scene_code)}
          {windowText ? ` · ${windowText}` : ` · ${task.code}`}
        </p>
        {task.s1_product_id && <p className="hint">Sentinel-1 {task.s1_product_id}</p>}
        {clock.startedLabel && (
          <p className="hint">
            {task.status === "queued" ? "排队开始" : "处理开始"} {clock.startedLabel}
            {clock.elapsedLabel ? ` · 已用时 ${clock.elapsedLabel}` : ""}
          </p>
        )}
        {task.step && isActiveTask(task.status) && <p className="hint">当前步骤 {task.step}</p>}
        {diagnostic && (
          <div className="banner fail">
            {diagnostic.title}
            {diagnostic.code ? `（${diagnostic.code}）` : ""}：{diagnostic.detail}
            可按原参数重跑。已发布成果不会被重跑覆盖。
          </div>
        )}
        {phase.chip === "待质检" && <div className="banner warn">处理已完成，须经质检后才能发布。不能跳过质检。</div>}
        {warnings.map((line) => (
          <div className="banner warn" key={line}>
            质控提示：{line}
          </div>
        ))}
        <div className="field mt12">
          <label>处理模板</label>
          <select value={task.task_type} disabled>
            <option value={task.task_type}>{TEMPLATE[task.task_type] ?? task.task_type}</option>
          </select>
        </div>
        <div className="progress-meta">
          <span>进度 {task.progress}%</span>
          <span>引擎作业 {task.engine_job_id || "—"}</span>
        </div>
        <div className={`bar${failed ? " fail" : ""}`}>
          <span style={{ width: `${Math.max(0, Math.min(100, task.progress))}%` }} />
        </div>
        <div className="btn-row mt16">
          <button className={`btn ${failed ? "accent" : ""}`} type="button" disabled={!has("task.retry") || refreshing} onClick={() => act("retry")}>
            重跑
          </button>
          <button className="btn ghost" type="button" disabled={!has("task.cancel") || refreshing} onClick={() => act("cancel")}>
            取消任务
          </button>
          <button className="btn ghost" type="button" disabled={refreshing} onClick={() => act("refresh")}>
            刷新状态
          </button>
          {product?.status === "pending_qc" && (
            <Link className="btn ghost" to={`/qc?product=${product.id}`}>
              进入质检
            </Link>
          )}
          {product?.status === "draft" && (
            <Link className="btn ghost" to={`/qc?product=${product.id}`}>
              提交质检
            </Link>
          )}
        </div>
        {(!has("task.retry") || !has("task.cancel")) && <p className="warn mt8">当前角色无权执行部分操作。</p>}
        {error && <p className="error">{error}</p>}
        <p className="hint mt12">未完成质检前不可跳到发布。第一版不输出水深。</p>
        <p className="hint">
          <Link to="/tasks">返回任务列表</Link>
          {areas.find((item) => item.id === task.area_id) ? ` · ${areas.find((item) => item.id === task.area_id)?.name}` : ""}
        </p>
      </aside>
    </div>
  );
}
