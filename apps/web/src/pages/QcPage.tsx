import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError, api, type Product } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { MapView } from "../features/map/MapView";
import { collectionCenter, type FeatureCollection, type LayerSpec } from "../features/map/layers";
import { loadReviewLayers } from "../features/map/productLayers";
import { aoiSpec } from "../features/map/specs";
import { usePublishedMap } from "../features/map/usePublishedMap";
import { useProject } from "../shell/ProjectContext";
import { areaReadout, sceneLabel } from "../ui/format";
import { Stepper } from "../ui/StageBar";

const QUEUE = new Set(["draft", "pending_qc", "published", "withdrawn"]);
const STATUS_LABEL: Record<string, string> = {
  draft: "草稿",
  pending_qc: "待质检",
  published: "已发布",
  withdrawn: "已撤回",
};

export function QcPage() {
  const { project, areas } = useProject();
  const { has, canQc } = useAuth();
  const [params] = useSearchParams();
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedId, setSelectedId] = useState(params.get("product") ?? "");
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [review, setReview] = useState<LayerSpec[]>([]);

  function reload() {
    if (!project) return;
    api.products(project.id).then(setProducts).catch((err) => setError(err.message));
  }
  useEffect(reload, [project]);

  const queue = products.filter((product) => QUEUE.has(product.status));
  const product = queue.find((item) => item.id === selectedId) ?? queue.find((item) => item.status === "pending_qc") ?? queue[0] ?? null;

  useEffect(() => {
    if (product && product.id !== selectedId) setSelectedId(product.id);
  }, [product, selectedId]);

  useEffect(() => {
    if (!product) {
      setReview([]);
      return;
    }
    let cancelled = false;
    loadReviewLayers(product)
      .then((layers) => {
        if (!cancelled) setReview(layers);
      })
      .catch(() => {
        if (!cancelled) setReview([]);
      });
    return () => {
      cancelled = true;
    };
  }, [product?.id, product?.status, product?.flood_event_status]);

  const map = usePublishedMap(product?.area_id ?? areas[0]?.id ?? "", project?.id);
  const outline = aoiSpec(map.payload, {});
  const layers = useMemo(() => {
    if (review.length) return outline ? [outline, ...review] : review;
    return outline ? [outline] : [];
  }, [outline, review]);
  const center = useMemo<[number, number]>(() => {
    return collectionCenter((map.payload?.area.aoi ?? null) as FeatureCollection | null) ?? [116.4, 39.9];
  }, [map.payload]);

  async function act(kind: "submit" | "reject" | "publish" | "withdraw") {
    if (!product) return;
    if ((kind === "reject" || kind === "withdraw") && !comment.trim()) {
      setError(kind === "reject" ? "打回必须填写原因" : "撤回需要填写原因");
      return;
    }
    setError("");
    try {
      if (kind === "submit") await api.submitProduct(product.id);
      if (kind === "reject") await api.rejectProduct(product.id, comment.trim());
      if (kind === "publish") await api.publishProduct(product.id, comment.trim());
      if (kind === "withdraw") await api.withdrawProduct(product.id, comment.trim());
      setComment("");
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "操作失败");
    }
  }

  const readout = product ? areaReadout(product) : null;
  const missingBaseline = product != null && product.flood_event_status !== "computed";
  const published = product?.status === "published";
  const pending = product?.status === "pending_qc";
  const draft = product?.status === "draft";

  return (
    <div className="stage">
      <MapView
        bare
        layers={layers}
        center={center}
        fitToken={`${product?.id ?? "empty"}:${layers.map((layer) => layer.id).join(",")}`}
      />
      <Stepper index={published ? 3 : 2} complete={published} />
      <aside className="panel float desk-card">
        {queue.length > 1 && (
          <div className="field">
            <label>质检队列</label>
            <select value={product?.id ?? ""} onChange={(event) => setSelectedId(event.target.value)}>
              {queue.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} · {STATUS_LABEL[item.status] ?? item.status}
                </option>
              ))}
            </select>
          </div>
        )}
        {!product && <p className="empty">暂无待处理产品。处理完成的草稿会出现在这里，提交后才能发布。</p>}
        {product && (
          <>
            <div className="float-head">
              <h2>{product.title}</h2>
            </div>
            <p className="hint mt8">
              <span className={`chip ${pending ? "qc" : published ? "pub" : draft ? "draft" : "reject"}`}>
                {pending ? "待质检" : published ? "已发布" : draft ? "草稿" : "已撤回"}
              </span>{" "}
              · {sceneLabel(product.scene_code)}
            </p>
            {missingBaseline && (
              <div className="banner warn">
                该区域暂无已发布的常年水体本底。当前只展示「提取水体 / 当期水体」，不得标注为「本次淹没」。
              </div>
            )}
            <div className="banner info">第一版不提供水深。通过后发布到一张图；已发布成果不能被后续重跑静默覆盖。</div>
            {readout && (
              <div className="stat-line">
                <span>{readout.primaryLabel}</span>
                <strong>{readout.primary}</strong>
              </div>
            )}
            <div className="field mt12">
              <label>质检意见（打回必填）</label>
              <textarea className="input" value={comment} onChange={(event) => setComment(event.target.value)} placeholder="通过可写简要说明；打回必须填写原因" />
            </div>
            {!canQc && <p className="warn">当前角色无权执行质检或发布。</p>}
            <div className="btn-row">
              {draft && (
                <button className="btn" type="button" disabled={!has("product.submit")} onClick={() => act("submit")}>
                  提交质检
                </button>
              )}
              {pending && (
                <>
                  <button className="btn accent" type="button" disabled={!has("product.publish")} onClick={() => act("publish")}>
                    通过并发布
                  </button>
                  <button className="btn ghost" type="button" disabled={!has("product.qc")} onClick={() => act("reject")}>
                    打回
                  </button>
                </>
              )}
              {published && has("product.withdraw") && (
                <button className="btn danger" type="button" onClick={() => act("withdraw")}>
                  撤回
                </button>
              )}
            </div>
            <p className="hint mt12">值班员不能撤回已发布产品。撤回仅管理员可见。</p>
            {error && <p className="error">{error}</p>}
          </>
        )}
      </aside>
      <div className="legend float">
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
            <i className="swatch hatch" /> 提取水体 / 当期水体
          </div>
        )}
        <div className="legend-row">
          <i className="swatch" /> 河道
        </div>
      </div>
    </div>
  );
}
