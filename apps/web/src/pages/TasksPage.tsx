import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, api, type DataAsset, type Dataset, type Product, type Task } from "@sarap/api-client";
import { useAuth } from "../auth/AuthContext";
import { useProject } from "../shell/ProjectContext";
import { formatWindow, isInProgress, sceneLabel, taskPhase } from "../ui/format";
import { isActiveTask, taskClock, taskFailureDiagnostic } from "../ui/taskStatus";
import { MiniRiver } from "../ui/MiniRiver";
import { StageTrack } from "../ui/StageBar";
type Filter = "active" | "qc" | "published" | "all";

export function TasksPage() {
  const { project, areas } = useProject();
  const { has, isReadonly } = useAuth();
  const [params, setParams] = useSearchParams();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [assets, setAssets] = useState<DataAsset[]>([]);
  const [title, setTitle] = useState("洪水应急处理");
  const [taskType, setTaskType] = useState("flood_pipeline");
  const [areaId, setAreaId] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [baselineVersionId, setBaselineVersionId] = useState("");
  const [emergency, setEmergency] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("active");

  function reload(silent = false) {
    if (!project) return;
    Promise.all([api.tasks(project.id), api.products(project.id), api.datasets(project.id), api.dataAssets(project.id, "published")])
      .then(([nextTasks, nextProducts, nextDatasets, nextAssets]) => {
        setTasks(nextTasks);
        setProducts(nextProducts);
        setDatasets(nextDatasets);
        setAssets(nextAssets);
        if (!silent) setError("");
      })
      .catch((err) => {
        if (!silent || tasks.length === 0) setError(err.message);
      });
  }

  useEffect(() => {
    reload();
  }, [project]);

  useEffect(() => {
    if (!areaId && areas[0]) setAreaId(areas[0].id);
  }, [areas, areaId]);

  useEffect(() => {
    if (params.get("create") === "1") setOpen(true);
    const dataset = params.get("dataset");
    if (dataset) setDatasetId(dataset);
  }, [params]);

  useEffect(() => {
    if (!project) return;
    if (!tasks.some((task) => isActiveTask(task.status))) return;
    const timer = window.setInterval(() => reload(true), 3000);
    return () => window.clearInterval(timer);
  }, [project, tasks]);

  const area = areas.find((item) => item.id === areaId) ?? null;
  const publishedVersions = useMemo(() => {
    const rows: { id: string; label: string }[] = [];
    for (const asset of assets) {
      if (area && asset.area_id && asset.area_id !== area.id) continue;
      for (const version of asset.versions ?? []) {
        if (version.review_status !== "published") continue;
        rows.push({
          id: version.id,
          label: `${asset.name} ${version.version_no}（${asset.asset_type}）`,
        });
      }
    }
    return rows;
  }, [assets, area]);

  const visible = tasks.filter((task) => {
    const linked = products.filter((product) => product.task_id === task.id);
    if (filter === "all") return true;
    if (filter === "qc") return linked.some((product) => product.status === "pending_qc");
    if (filter === "published") return linked.some((product) => product.status === "published");
    return isInProgress(task, products);
  });

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!project) return;
    if (!has("task.create")) {
      setError("当前角色无权执行该操作");
      return;
    }
    if (!areaId) {
      setError("请选择区域。分析坐标系和 AOI 来自该区域，不在这里写死。");
      return;
    }
    setError("");
    setNotice("");
    try {
      const body: Record<string, unknown> = {
        project_id: project.id,
        area_id: areaId,
        scene_code: "flood",
        task_type: taskType,
        title,
        emergency,
      };
      if (datasetId) body.imagery_dataset_id = datasetId;
      if (baselineVersionId) body.baseline_version_id = baselineVersionId;
      const created = await api.createTask(body);
      setNotice(
        created.status === "queued" || created.status === "running"
          ? `任务已下发：${created.code}。处理完成后进入质检，不能直接发布。`
          : `任务已创建：${created.code}（${created.status}）`,
      );
      setOpen(false);
      setParams({});
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "创建失败");
    }
  }

  async function retry(id: string) {
    setError("");
    try {
      await api.retryTask(id);
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "重跑失败");
    }
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">任务</h1>
        <div className="filters">
          {(
            [
              ["active", "进行中"],
              ["qc", "待质检"],
              ["published", "已发布"],
              ["all", "全部"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={`filter${filter === id ? " active" : ""}`} type="button" onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
          <button
            className="btn accent sm"
            type="button"
            disabled={isReadonly || !has("task.create")}
            onClick={() => setOpen(true)}
          >
            新建任务
          </button>
        </div>
      </div>
      <p className="page-lead">沿找数 → 处理 → 质检 → 发布推进。产品须经质检，不能直接发布。已发布成果不会被重跑覆盖，重跑将生成新版本并重新质检。</p>
      {error && !open && <p className="error">{error}</p>}
      {notice && <p className="hint">{notice}</p>}
      {visible.length === 0 && <p className="empty">这个筛选下还没有任务。</p>}
      <div className="task-list">
        {visible.map((task, index) => {
          const linked = products.filter((product) => product.task_id === task.id);
          const phase = taskPhase(task, linked);
          const areaName = areas.find((item) => item.id === task.area_id)?.name ?? "未指定区域";
          const newest = linked[0];
          const width = phase.complete ? 100 : Math.max(8, Math.min(100, task.progress || (phase.index + 1) * 22));
          return (
            <article className="task-card" key={task.id}>
              <Link to={`/tasks/${task.id}`} className="thumb" aria-label={task.title}>
                <MiniRiver variant={index} />
              </Link>
              <div>
                <Link to={`/tasks/${task.id}`} className="task-title">
                  {task.title}
                </Link>
                <div className="task-meta">
                  {sceneLabel(task.scene_code)} · {areaName}
                  {formatWindow(task.acquisition_start, task.acquisition_end) ? ` · ${formatWindow(task.acquisition_start, task.acquisition_end)}` : ""}
                  {task.s1_product_id ? ` · Sentinel-1 ${task.s1_product_id}` : ""}
                </div>
                {isActiveTask(task.status) && taskClock(task).elapsedLabel && (
                  <div className="task-meta">已用时 {taskClock(task).elapsedLabel}{task.step ? ` · ${task.step}` : ""}</div>
                )}
                {phase.failed && taskFailureDiagnostic(task) && (
                  <div className="task-meta">{taskFailureDiagnostic(task)?.code || task.error_message}</div>
                )}
                <StageTrack index={phase.index} failed={phase.failed} />
              </div>
              <div className="task-aside">
                <div className={`bar${phase.failed ? " fail" : ""}`}>
                  <span style={{ width: `${width}%` }} />
                </div>
                <div className="task-actions">
                  <span className={`chip ${phase.chipClass}`}>{phase.chip}</span>
                  {phase.chip === "待质检" && newest && (
                    <Link className="btn sm ghost" to={`/qc?product=${newest.id}`}>
                      进入质检
                    </Link>
                  )}
                  {phase.failed && (
                    <button className="btn sm accent" type="button" disabled={!has("task.retry")} onClick={() => retry(task.id)}>
                      重跑
                    </button>
                  )}
                  {phase.chip === "找数中" || phase.chip === "处理中" || phase.chip === "草稿" || phase.chip === "处理完成" ? (
                    <Link className="btn sm ghost" to={`/tasks/${task.id}`}>
                      进入处理台
                    </Link>
                  ) : null}
                  {phase.complete && (
                    <Link className="btn sm ghost" to="/map">
                      进入一张图
                    </Link>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <p className="hint mt16">产品状态：草稿 → 提交 → 待质检 → 已发布 / 已打回。处理完成不能直接发布。</p>
      {areas.length === 0 && <p className="warn mt8">当前项目还没有区域。请管理员先在管理页配置区域和 analysis_crs。</p>}

      {open && (
        <div className="modal" role="presentation" onMouseDown={() => setOpen(false)}>
          <form className="panel modal-card" onSubmit={onCreate} onMouseDown={(event) => event.stopPropagation()}>
            <h3>新建应急任务</h3>
            <p className="hint mt8">一键建任务后进入找数。没有已发布本底时只出提取水体，不能标成「本次淹没」。第一版不提供水深。</p>
            <div className="field mt12">
              <label>标题</label>
              <input value={title} onChange={(event) => setTitle(event.target.value)} required />
            </div>
            <div className="field">
              <label>区域</label>
              <select value={areaId} onChange={(event) => setAreaId(event.target.value)} required>
                <option value="">选择区域</option>
                {areas.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}（{item.analysis_crs}）
                  </option>
                ))}
              </select>
            </div>
            {area && <p className="hint">分析坐标系 {area.analysis_crs}，交换坐标系 {area.exchange_crs}，网格 {area.grid_res_m} m。</p>}
            <div className="field">
              <label>已入仓影像（可选）</label>
              <select value={datasetId} onChange={(event) => setDatasetId(event.target.value)}>
                <option value="">不指定，mock 使用合成栅格</option>
                {datasets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.s1_product_id ? ` · Sentinel-1 ${item.s1_product_id}` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>已发布本底版本（可选）</label>
              <select value={baselineVersionId} onChange={(event) => setBaselineVersionId(event.target.value)}>
                <option value="">无已发布本底（只出提取水体）</option>
                {publishedVersions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>处理模板</label>
              <select value={taskType} onChange={(event) => setTaskType(event.target.value)}>
                <option value="flood_pipeline">洪水全流程</option>
                <option value="water_extract">水体提取（默认）</option>
                <option value="change_detect">变化检测</option>
              </select>
            </div>
            <label className="hint">
              <input type="checkbox" checked={emergency} onChange={(event) => setEmergency(event.target.checked)} /> 应急插队
            </label>
            {(isReadonly || !has("task.create")) && <p className="warn">当前角色无权执行该操作。</p>}
            {error && <p className="error">{error}</p>}
            <div className="btn-row mt12">
              <button className="btn accent" type="submit" disabled={isReadonly || !has("task.create")}>
                创建并下发
              </button>
              <button className="btn ghost" type="button" onClick={() => setOpen(false)}>
                取消
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
