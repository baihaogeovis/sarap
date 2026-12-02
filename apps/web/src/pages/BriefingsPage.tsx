import { FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type Map from "ol/Map";
import { ApiError, api, type Briefing, type BriefingDocument } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { BriefingSheet } from "../features/briefing/BriefingSheet";
import { exportMapPng } from "../features/map/exportPng";
import { useProject } from "../shell/ProjectContext";

export function BriefingsPage() {
  const { project, areas } = useProject();
  const { has, isReadonly } = useAuth();
  const [items, setItems] = useState<Briefing[]>([]);
  const [areaId, setAreaId] = useState("");
  const [preview, setPreview] = useState<BriefingDocument | null>(null);
  const [title, setTitle] = useState("洪水应急简报");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const mapRef = useRef<Map | null>(null);

  useEffect(() => {
    if (!areas.length) {
      setAreaId("");
      return;
    }
    if (areas.some((area) => area.id === areaId)) return;
    setAreaId((areas.find((area) => area.is_pilot) ?? areas[0]).id);
  }, [areas, areaId]);

  function reload() {
    if (!project) return;
    api.briefings(project.id).then(setItems).catch((err) => setError(err.message));
  }
  useEffect(reload, [project]);

  useEffect(() => {
    if (!project || !areaId) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    api
      .briefingPreview(project.id, areaId, "flood")
      .then((doc) => {
        if (cancelled) return;
        setPreview(doc);
        setTitle(doc.title);
        setSummary(doc.conclusion);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [project, areaId]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!project) return;
    try {
      await api.createBriefing({
        project_id: project.id,
        scene_code: "flood",
        title,
        content_json: {
          summary,
          conclusion: summary,
          limitations: ["第一版不提供水深", "非小时级重访"],
        },
        product_ids: preview?.product ? [preview.product.id] : [],
      });
      reload();
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "创建失败");
    }
  }

  return (
    <div className="brief-layout">
      <div>
        {preview ? (
          <BriefingSheet document={preview} title={title} conclusion={summary} onMap={(map) => { mapRef.current = map; }} />
        ) : (
          <p className="empty">正在读取已发布产品…</p>
        )}
      </div>
      <aside className="panel editor">
        <h2>编辑与导出</h2>
        <p className="hint">主图取自已发布产品，不能插入未发布或已撤回图层。建议 4 小时出图为作业建议，非合同时效。</p>
        <form onSubmit={onCreate}>
          <div className="field mt12">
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
            <label>标题</label>
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </div>
          <div className="field">
            <label>结论</label>
            <textarea rows={6} value={summary} onChange={(event) => setSummary(event.target.value)} />
          </div>
          <div className="btn-row">
            <button
              className="btn"
              type="button"
              disabled={!preview?.geopdf_path}
              onClick={() => {
                setDownloadError("");
                api.download(preview?.geopdf_path || "", "emergency-map.pdf").catch(() => setDownloadError("GeoPDF 下载失败"));
              }}
            >
              导出 PDF
            </button>
            <button
              className="btn ghost"
              type="button"
              onClick={() => {
                if (mapRef.current) exportMapPng(mapRef.current, "briefing.png");
              }}
            >
              导出 PNG
            </button>
          </div>
          {!preview?.geopdf_path && <p className="hint mt8">已发布产品带有 GeoPDF 时才能导出 PDF。</p>}
          <button className="btn ghost mt12" type="submit" disabled={isReadonly || !has("briefing.write")}>
            保存草稿
          </button>
          {(isReadonly || !has("briefing.write")) && <p className="warn">当前角色无权执行该操作。</p>}
          {error && <p className="error">{error}</p>}
          {downloadError && <p className="error">{downloadError}</p>}
        </form>
        <div className="mt16">
          <h3>简报列表</h3>
          {items.length === 0 && <p className="empty">还没有简报。</p>}
          <ul className="stack">
            {items.map((item) => (
              <li key={item.id}>
                <Link to={`/briefing/${item.id}`}>{item.title}</Link>{" "}
                <span className={`chip ${item.status === "published" ? "pub" : "draft"}`}>{item.status === "published" ? "已发布" : "草稿"}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
