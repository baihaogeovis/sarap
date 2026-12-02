import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type Map from "ol/Map";
import { ApiError, api, type Briefing, type BriefingDocument } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { BriefingSheet } from "../features/briefing/BriefingSheet";
import { exportMapPng } from "../features/map/exportPng";

export function BriefingPage() {
  const { id = "" } = useParams();
  const { has } = useAuth();
  const [item, setItem] = useState<Briefing | null>(null);
  const [document, setDocument] = useState<BriefingDocument | null>(null);
  const [error, setError] = useState("");
  const mapRef = useRef<Map | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .briefing(id)
      .then((row) => {
        if (!cancelled) setItem(row);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    api
      .briefingDocument(id)
      .then((doc) => {
        if (!cancelled) setDocument(doc);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function publish() {
    try {
      const next = await api.publishBriefing(id);
      setItem(next);
      setDocument(await api.briefingDocument(id));
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "发布失败");
    }
  }

  if (!item && !document && !error) return <p className="empty">加载简报…</p>;
  if (!item && !document) return <p className="error">{error}</p>;

  return (
    <div className="brief-layout">
      <div>{document && <BriefingSheet document={document} onMap={(map) => { mapRef.current = map; }} />}</div>
      <aside className="panel editor">
        <h2>编辑与导出</h2>
        <p className="hint">
          <Link to="/briefings">返回简报列表</Link>
          {item ? ` · ${item.status === "published" ? "已发布" : "草稿"}` : ""}
        </p>
        <p className="hint mt8">主图只取已发布产品。未经质检发布的成果不得进入简报。</p>
        <div className="btn-row mt16">
          <button
            className="btn"
            type="button"
            disabled={!document?.geopdf_path}
            onClick={() => api.download(document?.geopdf_path || "", "emergency-map.pdf").catch(() => setError("GeoPDF 下载失败"))}
          >
            导出 PDF
          </button>
          <button className="btn ghost" type="button" onClick={() => mapRef.current && exportMapPng(mapRef.current, "briefing.png")}>
            导出 PNG
          </button>
        </div>
        {item?.status === "draft" && (
          <div className="mt12">
            <button className="btn accent" type="button" disabled={!has("briefing.publish")} onClick={publish}>
              发布简报
            </button>
            {!has("briefing.publish") && <p className="warn">当前角色无权执行该操作。</p>}
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </aside>
    </div>
  );
}
