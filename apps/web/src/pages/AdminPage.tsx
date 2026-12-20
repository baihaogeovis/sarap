import { FormEvent, useEffect, useState } from "react";
import { api, type Area, type DataAsset, type Scene, type SceneActivation } from "@sarap/api-client";
import { useAuth } from "../auth/AuthContext";
import { useProject } from "../shell/ProjectContext";
import { ROLE_LABEL } from "../ui/format";

type Member = { id: string; user_id: string; role_code: string };

function warningLines(meta: Record<string, unknown> | undefined): string[] {
  const warnings = meta?.warnings;
  if (!Array.isArray(warnings)) return [];
  return warnings
    .map((item) => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object" && "message" in item) return String((item as { message?: unknown }).message ?? "");
      return "";
    })
    .filter(Boolean);
}

export function AdminPage() {
  const { project, areas, refreshAreas } = useProject();
  const { canManage, has, user } = useAuth();
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [activations, setActivations] = useState<SceneActivation[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [assets, setAssets] = useState<DataAsset[]>([]);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [areaId, setAreaId] = useState("");
  const [sceneCode, setSceneCode] = useState("flood");
  const [baselineId, setBaselineId] = useState("");
  const [template, setTemplate] = useState("water_extract");
  const [areaOpen, setAreaOpen] = useState<"create" | "edit" | null>(null);
  const [tab, setTab] = useState<"area" | "scene" | "people">("area");

  function reload() {
    if (!project) return;
    Promise.all([api.scenes(), api.activations(project.id), api.members(project.id), api.dataAssets(project.id, "published")])
      .then(([nextScenes, nextActivations, nextMembers, nextAssets]) => {
        setScenes(nextScenes);
        setActivations(nextActivations);
        setMembers(nextMembers);
        setAssets(nextAssets);
        setSceneCode(nextScenes[0]?.code ?? "flood");
      })
      .catch((err: Error) => setError(err.message));
  }

  useEffect(() => {
    reload();
  }, [project]);

  useEffect(() => {
    if (!areaId && areas[0]) setAreaId(areas[0].id);
  }, [areas, areaId]);

  if (!canManage) {
    return <div className="card empty">当前角色无权访问管理页。只有管理员可以配置项目、区域、成员和场景开通。</div>;
  }

  const versions = assets.flatMap((asset) =>
    (asset.versions ?? [])
      .filter((version) => version.review_status === "published")
      .map((version) => ({ id: version.id, label: `${asset.name} ${version.version_no}` })),
  );
  const enabled = activations.filter((item) => item.status === "enabled");

  async function onActivate(event: FormEvent) {
    event.preventDefault();
    if (!project) return;
    setError("");
    setWarnings([]);
    setNotice("");
    try {
      const envelope = await api.activateScene(project.id, {
        scene_code: sceneCode,
        config_json: {
          area_id: areaId || undefined,
          template,
          suggested_target_minutes: 240,
          publish: { auto_publish_flood_event: false },
          ...(baselineId ? { default_baseline_version_id: baselineId } : {}),
        },
      });
      const lines = warningLines(envelope.meta);
      setWarnings(lines);
      setNotice(lines.length ? "场景已开通。缺本底时仍可继续，面积按提取水体计。" : "场景已开通。值班员可以接该场景任务。");
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "开通失败");
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">管理</h1>
          <p className="page-lead">配置项目与区域、开通场景、维护人员角色。试点区是区域属性，名称与边界由管理员配置，界面不写死流域。</p>
        </div>
        <div className="tabs">
          <button className={`tab${tab === "area" ? " active" : ""}`} type="button" onClick={() => setTab("area")}>
            项目与区域
          </button>
          <button className={`tab${tab === "scene" ? " active" : ""}`} type="button" onClick={() => setTab("scene")}>
            场景开通
          </button>
          <button className={`tab${tab === "people" ? " active" : ""}`} type="button" onClick={() => setTab("people")}>
            人员角色
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="hint">{notice}</p>}
      {warnings.map((line) => (
        <div className="banner warn" key={line}>
          {line}
        </div>
      ))}
      <div className="admin-grid">
        <section className="panel">
          <h3>项目与区域</h3>
          <p className="hint mt8">当前项目：{project?.name ?? "未选择"}</p>
          {areas.length === 0 && <p className="empty">尚未登记区域。</p>}
          {areas.map((area) => (
            <div className="area-row" key={area.id}>
              <div>
                <strong>{area.name}</strong>
                <div className="hint">
                  试点 {area.is_pilot ? "是" : "否"} · {area.analysis_crs}
                </div>
              </div>
            </div>
          ))}
          <div className="btn-row mt16">
            <button className="btn" type="button" disabled={!has("area.manage")} onClick={() => setAreaOpen("create")}>
              新增区域
            </button>
            <button className="btn ghost" type="button" disabled={!has("area.manage") || !areas.length} onClick={() => setAreaOpen("edit")}>
              编辑边界
            </button>
          </div>
        </section>
        <section className="panel">
          <h3>场景开通</h3>
          <form onSubmit={onActivate}>
            <div className="field mt12">
              <label>区域</label>
              <select value={areaId} onChange={(event) => setAreaId(event.target.value)}>
                {areas.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>场景包</label>
              <select value={sceneCode} onChange={(event) => setSceneCode(event.target.value)}>
                {scenes.map((scene) => (
                  <option key={scene.id} value={scene.code}>
                    {scene.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>默认本底</label>
              <select value={baselineId} onChange={(event) => setBaselineId(event.target.value)}>
                <option value="">无已发布本底（先入库再绑定）</option>
                {versions.map((version) => (
                  <option key={version.id} value={version.id}>
                    {version.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>处理模板</label>
              <select value={template} onChange={(event) => setTemplate(event.target.value)}>
                <option value="water_extract">水体提取（默认）</option>
                <option value="change_detect">变化检测</option>
                <option value="flood_pipeline">洪水全流程</option>
              </select>
            </div>
            <button className="btn" type="submit" disabled={!has("scene.configure")}>
              开通
            </button>
            {!has("scene.configure") && <p className="warn mt8">当前角色不能开通场景。</p>}
          </form>
          <p className="hint mt12">
            已开通：
            {enabled.length
              ? enabled
                  .map((item) => scenes.find((scene) => scene.id === item.scene_id)?.name ?? item.scene_id)
                  .join("、")
              : "暂无"}
            。开通后值班员才能接该场景任务。缺本底时仍可开通，面积标为提取水体，不会自动发布「本次淹没」。
          </p>
        </section>
        <section className="panel">
          <h3>人员角色</h3>
          {members.length === 0 && <p className="empty">无法列出成员或尚无成员。</p>}
          {members.map((member) => {
            const role = ROLE_LABEL[member.role_code] ?? member.role_code;
            const self = member.user_id === user?.id;
            return (
              <div className="person" key={member.id}>
                <span className="avatar sm">{(self ? user?.name : role).slice(0, 1)}</span>
                <div className="grow">
                  <strong>{self ? user?.name : role}</strong>
                  <span className="hint">{role}</span>
                </div>
                <span className={`chip ${member.role_code === "admin" ? "pub" : member.role_code === "readonly" ? "draft" : "run"}`}>{role}</span>
              </div>
            );
          })}
          <p className="hint mt12">仅管理员可撤回已发布产品。只读看不到未发布或已撤回成果。</p>
        </section>
      </div>
      {areaOpen && project && (
        <AreaDialog
          mode={areaOpen}
          areas={areas}
          onClose={() => setAreaOpen(null)}
          onDone={async (text, lines) => {
            setNotice(text);
            setWarnings(lines);
            setAreaOpen(null);
            refreshAreas();
          }}
        />
      )}
    </>
  );
}

function AreaDialog({
  mode,
  areas,
  onClose,
  onDone,
}: {
  mode: "create" | "edit";
  areas: Area[];
  onClose: () => void;
  onDone: (notice: string, warnings: string[]) => void;
}) {
  const { project } = useProject();
  const [targetId, setTargetId] = useState(areas[0]?.id ?? "");
  const current = areas.find((area) => area.id === targetId) ?? null;
  const [code, setCode] = useState("");
  const [name, setName] = useState(mode === "edit" ? current?.name ?? "" : "");
  const [pilot, setPilot] = useState(current?.is_pilot ?? false);
  const [crs, setCrs] = useState(current?.analysis_crs ?? "");
  const [aoiText, setAoiText] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (mode === "edit" && current) {
      setName(current.name);
      setPilot(current.is_pilot);
      setCrs(current.analysis_crs);
    }
  }, [mode, current]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!project) return;
    setError("");
    let aoi: Record<string, unknown> | null | undefined;
    if (aoiText.trim()) {
      try {
        const parsed = JSON.parse(aoiText) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object") throw new Error("invalid");
        aoi = parsed;
      } catch {
        setError("边界需要是 JSON 对象。留空则保持现有范围。");
        return;
      }
    }
    try {
      if (mode === "create") {
        const envelope = await api.createArea(project.id, {
          code,
          name,
          is_pilot: pilot,
          timezone: "Asia/Shanghai",
          analysis_crs: crs || undefined,
          exchange_crs: "EPSG:4490",
          aoi_geojson: aoi ?? null,
          config_json: { suggested_target_minutes: 240, publish: { auto_publish_flood_event: false } },
        });
        onDone(`已新增区域 ${envelope.data.name}。`, warningLines(envelope.meta));
        return;
      }
      if (!current) return;
      const envelope = await api.updateArea(current.id, {
        code: current.code,
        name,
        is_pilot: pilot,
        timezone: current.timezone ?? "Asia/Shanghai",
        aoi_geojson: aoi ?? current.aoi_geojson,
        bbox_json: current.bbox_json,
        analysis_crs: crs || current.analysis_crs,
        exchange_crs: current.exchange_crs,
        grid_res_m: current.grid_res_m,
        grid_origin_x: current.grid_origin_x,
        grid_origin_y: current.grid_origin_y,
        config_json: current.config_json ?? {},
      });
      onDone(`已更新 ${envelope.data.name}。`, warningLines(envelope.meta));
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    }
  }

  return (
    <div className="modal" onMouseDown={onClose}>
      <form className="panel modal-card" onSubmit={onSubmit} onMouseDown={(event) => event.stopPropagation()}>
        <h3>{mode === "create" ? "新增区域" : "编辑边界"}</h3>
        <p className="hint mt8">试点是区域上的配置，不是单独的区域类型。边界用 GeoJSON，坐标系按区域填写。</p>
        {mode === "edit" && (
          <div className="field mt12">
            <label>区域</label>
            <select value={targetId} onChange={(event) => setTargetId(event.target.value)}>
              {areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {mode === "create" && (
          <div className="field mt12">
            <label>编码</label>
            <input value={code} onChange={(event) => setCode(event.target.value)} required />
          </div>
        )}
        <div className="field">
          <label>名称</label>
          <input value={name} onChange={(event) => setName(event.target.value)} required />
        </div>
        <div className="field">
          <label>分析 CRS（可留空，由范围推算）</label>
          <input value={crs} onChange={(event) => setCrs(event.target.value)} placeholder="例如 EPSG:4548" />
        </div>
        <label className="hint">
          <input type="checkbox" checked={pilot} onChange={(event) => setPilot(event.target.checked)} /> 试点区
        </label>
        <div className="field mt12">
          <label>边界 GeoJSON（可选）</label>
          <textarea className="input" value={aoiText} onChange={(event) => setAoiText(event.target.value)} placeholder='{"type":"Polygon","coordinates":[...]}' />
        </div>
        {error && <p className="error">{error}</p>}
        <div className="btn-row">
          <button className="btn" type="submit">
            保存
          </button>
          <button className="btn ghost" type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </div>
  );
}
