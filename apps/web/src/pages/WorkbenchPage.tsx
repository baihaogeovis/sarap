import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type Product, type Scene, type SceneActivation, type Task } from "@sarap/api-client";
import { useAuth } from "../auth/AuthContext";
import { MapView } from "../features/map/MapView";
import { collectionCenter } from "../features/map/layers";
import { aoiSpec, rasterSpecs, vectorSpecs } from "../features/map/specs";
import { usePublishedMap } from "../features/map/usePublishedMap";
import { useProject } from "../shell/ProjectContext";
import { crsText, formatToday, isInProgress, sceneLabel, suggestedHours, taskPhase } from "../ui/format";

export function WorkbenchPage() {
  const { project, areas } = useProject();
  const { canQc, has } = useAuth();
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [activations, setActivations] = useState<SceneActivation[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [error, setError] = useState("");
  const area = areas.find((item) => item.is_pilot) ?? areas[0];
  const map = usePublishedMap(area?.id ?? "", project?.id);

  function reload(silent = false) {
    if (!project) return;
    Promise.all([api.tasks(project.id), api.products(project.id), api.activations(project.id), api.scenes()])
      .then(([nextTasks, nextProducts, nextActivations, nextScenes]) => {
        setTasks(nextTasks);
        setProducts(nextProducts);
        setActivations(nextActivations);
        setScenes(nextScenes);
        if (!silent) setError("");
      })
      .catch((err: Error) => {
        if (!silent || tasks.length === 0) setError(err.message);
      });
  }

  useEffect(() => {
    reload();
  }, [project]);

  useEffect(() => {
    if (!tasks.some((task) => task.status === "queued" || task.status === "running")) return;
    const timer = window.setInterval(() => reload(true), 4000);
    return () => window.clearInterval(timer);
  }, [project, tasks]);

  const product = map.payload?.products[0] ?? null;
  const rasterKinds = useMemo(() => new Set((product?.rasters ?? []).map((raster) => raster.kind)), [product]);
  const layers = useMemo(() => {
    const specs = vectorSpecs(product, {}, rasterKinds);
    const outline = aoiSpec(map.payload, {});
    return outline ? [outline, ...specs] : specs;
  }, [product, rasterKinds, map.payload]);
  const rasters = useMemo(() => rasterSpecs(product, {}), [product]);
  const center = useMemo<[number, number]>(() => {
    return collectionCenter(map.payload?.area.aoi ?? null) ?? [116.4, 39.9];
  }, [map.payload]);

  const running = tasks.filter((task) => isInProgress(task, products)).length;
  const pendingQc = products.filter((item) => item.status === "pending_qc").length;
  const published = products.filter((item) => item.status === "published").length;
  const enabled = activations.filter((item) => item.status === "enabled");
  const sceneName = scenes.find((item) => item.id === enabled[0]?.scene_id)?.name ?? sceneLabel(scenes[0]?.code);
  const configured = area?.config_json?.suggested_target_minutes;
  const minutes = typeof configured === "number" ? configured : 240;
  const hasFlood = product?.flood_event_status === "computed";

  const todos = buildTodos(tasks, products, canQc, has("task.retry"));

  async function retry(id: string) {
    try {
      await api.retryTask(id);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "重跑失败");
    }
  }

  return (
    <div className="stage">
      <MapView
        bare
        layers={layers}
        rasters={rasters}
        center={center}
        fitToken={`${area?.id ?? ""}:${product?.id ?? ""}:${layers.length}`}
      />
      <div className="float stage-copy">
        <div className="kicker">
          {project?.name ?? "未选择项目"} · {formatToday()}
        </div>
        <h1 className="stage-title">今日应急态势</h1>
        <p>
          分析坐标 {crsText(area?.analysis_crs ?? project?.default_crs)}。试点区可在管理中配置，未写死流域。建议 {suggestedHours(minutes)}
          内完成出图，此为作业建议，非合同时效。第一版不提供水深。
        </p>
      </div>
      <div className="float stage-actions">
        <button className="btn accent lg" type="button" onClick={() => navigate("/tasks?create=1")}>
          + 新建应急任务
        </button>
      </div>
      <aside className="panel float float-card">
        <div className="float-head">
          <h3>值班待办</h3>
          <span className="hint">今日优先</span>
        </div>
        {error && <p className="error mt8">{error}</p>}
        {todos.length === 0 && <p className="empty">暂无待办。可从右上角新建应急任务，沿找数、处理、质检后发布。</p>}
        {todos.map((item) => (
          <div className="todo" key={item.id}>
            <div className="todo-title">{item.title}</div>
            <div className="todo-side">
              <span className={`chip ${item.chipClass}`}>{item.chip}</span>
              {item.action === "qc" && (
                <Link className="linkish" to={`/qc?product=${item.productId ?? ""}`}>
                  进入质检
                </Link>
              )}
              {item.action === "retry" && (
                <button className="btn sm accent" type="button" onClick={() => retry(item.taskId ?? "")}>
                  重跑
                </button>
              )}
              {item.action === "open" && (
                <Link className="linkish" to={`/tasks/${item.taskId}`}>
                  进入处理台
                </Link>
              )}
            </div>
            <div className="todo-meta">{item.meta}</div>
          </div>
        ))}
      </aside>
      <div className="float pills">
        <span className="pill">
          <em>{running}</em> 进行中任务
        </span>
        <span className="pill">
          <em className="accent">{pendingQc}</em> 待质检产品
        </span>
        <span className="pill">
          <em className="ok">{published}</em> 已发布产品
        </span>
        <span className="pill">
          <em>{enabled.length}</em> 已开通场景{sceneName ? ` · ${sceneName}` : ""}
        </span>
      </div>
      <div className="legend float">
        {hasFlood ? (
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
        <div className="legend-row">
          <i className="swatch" /> 河道 / 湖泊
        </div>
      </div>
    </div>
  );
}

type Todo = {
  id: string;
  title: string;
  chip: string;
  chipClass: string;
  meta: string;
  action: "qc" | "retry" | "open";
  taskId?: string;
  productId?: string;
};

function buildTodos(tasks: Task[], products: Product[], canQc: boolean, canRetry: boolean): Todo[] {
  const items: Todo[] = [];
  for (const product of products) {
    if (product.status !== "pending_qc") continue;
    items.push({
      id: product.id,
      title: product.title,
      chip: "待质检",
      chipClass: "qc",
      meta: "建议今日完成",
      action: canQc ? "qc" : "open",
      productId: product.id,
      taskId: product.task_id ?? undefined,
    });
  }
  for (const task of tasks) {
    const phase = taskPhase(task, products);
    if (!phase.failed) continue;
    items.push({
      id: task.id,
      title: task.title,
      chip: phase.chip,
      chipClass: phase.chipClass,
      meta: "可按原参数重跑。已发布成果不会被覆盖。",
      action: canRetry ? "retry" : "open",
      taskId: task.id,
    });
  }
  for (const task of tasks) {
    if (task.status !== "queued" && task.status !== "running") continue;
    items.push({
      id: task.id,
      title: task.title,
      chip: taskPhase(task, products).chip,
      chipClass: "run",
      meta: "处理进行中",
      action: "open",
      taskId: task.id,
    });
  }
  return items.slice(0, 4);
}
