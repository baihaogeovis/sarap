import { FormEvent, useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { ApiError, api, type Baseline, type DataAsset, type Dataset } from "@sarap/api-client";
import { useAuth } from "../auth/AuthContext";
import { useProject } from "../shell/ProjectContext";
import { formatMonthDay } from "../ui/format";

const ASSET_LABEL: Record<string, string> = {
  permanent_water: "常年水体",
  seasonal_water: "季节水体",
};

function reviewChip(status: string): { label: string; className: string } {
  if (status === "published") return { label: "已审核", className: "pub" };
  if (status === "rejected") return { label: "已打回", className: "reject" };
  return { label: "未入库", className: "draft" };
}

export function CatalogPage() {
  return <ResourcesPage />;
}

export function BaselinesPage() {
  return <ResourcesPage />;
}

function ResourcesPage() {
  const { project, areas } = useProject();
  const { has } = useAuth();
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [assets, setAssets] = useState<DataAsset[]>([]);
  const [legacy, setLegacy] = useState<Baseline[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [datasetOpen, setDatasetOpen] = useState(false);
  const [baselineOpen, setBaselineOpen] = useState(false);

  function reload() {
    if (!project) return;
    Promise.all([api.datasets(project.id), api.dataAssets(project.id), api.baselines(project.id)])
      .then(([nextDatasets, nextAssets, nextLegacy]) => {
        setDatasets(nextDatasets);
        setAssets(nextAssets);
        setLegacy(nextLegacy);
      })
      .catch((err: Error) => setError(err.message));
  }

  useEffect(() => {
    reload();
  }, [project]);

  const versions = assets.flatMap((asset) => (asset.versions ?? []).map((version) => ({ asset, version })));
  const publishedAreas = new Set(
    versions.filter((row) => row.version.review_status === "published" && row.asset.asset_type === "permanent_water").map((row) => row.asset.area_id),
  );
  const missing = areas.filter((area) => !publishedAreas.has(area.id) && !publishedAreas.has(null));

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">资源</h1>
          <p className="page-lead">数据编目可检索影像与成果并挂到当前任务。本底库是正式资产，必须有版本和审核状态。</p>
        </div>
        <div className="tabs">
          <NavLink to="/catalog" end className={({ isActive }) => `tab${isActive ? " active" : ""}`}>
            数据编目
          </NavLink>
          <NavLink to="/catalog/baseline" className={({ isActive }) => `tab${isActive ? " active" : ""}`}>
            本底库
          </NavLink>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="hint">{notice}</p>}
      <div className="resource-grid">
        <section>
          <div className="section-head">
            <h2 className="section-label">数据编目</h2>
            <button className="btn sm" type="button" disabled={!has("dataset.write")} onClick={() => setDatasetOpen(true)}>
              登记影像
            </button>
          </div>
          {datasets.length === 0 && <p className="empty">暂无编目数据。管理员可登记已入仓的 Sentinel-1 或 mock 路径。引擎不会下载影像。</p>}
          <div className="asset-grid">
            {datasets.map((row, index) => (
              <article className="asset-card" key={row.id}>
                <div className={`asset-art ${index % 3 === 1 ? "dots" : index % 3 === 2 ? "waves" : ""}`} />
                <div className="asset-body">
                  <strong>{row.name}</strong>
                  <p className="hint">
                    {formatMonthDay(row.time_start) || "成像时间未填"} · {row.crs}
                  </p>
                  {row.s1_product_id && <p className="hint">Sentinel-1 {row.s1_product_id}</p>}
                  <NavLink to={`/tasks?create=1&dataset=${row.id}`}>加入任务</NavLink>
                </div>
              </article>
            ))}
          </div>
        </section>
        <section>
          <div className="section-head">
            <h2 className="section-label">本底库</h2>
            <button className="btn sm ghost" type="button" disabled={!(has("baseline.write") && has("baseline.publish"))} onClick={() => setBaselineOpen(true)}>
              登记本底
            </button>
          </div>
          {versions.length === 0 && <p className="empty">暂无数据资产版本。没有本底时仍可出提取水体，不能把当期水体写成「本次淹没」。</p>}
          <div className="baseline-list">
            {versions.map(({ asset, version }) => {
              const chip = reviewChip(version.review_status);
              return (
                <article className="baseline-row" key={version.id}>
                  <div className="asset-art waves" />
                  <div>
                    <strong>{asset.name}</strong>
                    <p className="hint">
                      版本 {version.version_no} · {version.applicable_area_name || "未填区域"} · {ASSET_LABEL[asset.asset_type] ?? asset.asset_type}
                    </p>
                  </div>
                  <span className={`chip ${chip.className}`}>{chip.label}</span>
                </article>
              );
            })}
          </div>
          {legacy.length > 0 && <p className="hint mt12">另有 {legacy.length} 条旧本底记录。洪水任务不使用它们，只使用已发布的数据资产版本。</p>}
          {missing.length > 0 && (
            <p className="hint mt12">
              {missing.map((area) => area.name).join("、")}尚无已发布水体本底。质检与一张图中只展示提取水体，不标注「本次淹没」。
            </p>
          )}
        </section>
      </div>
      {datasetOpen && (
        <DatasetForm
          crs={project?.default_crs ?? "EPSG:4490"}
          canWrite={has("dataset.write")}
          onClose={() => setDatasetOpen(false)}
          onCreated={(text) => {
            setNotice(text);
            setDatasetOpen(false);
            reload();
          }}
          onError={setError}
          projectId={project?.id ?? ""}
        />
      )}
      {baselineOpen && (
        <BaselineForm
          canWrite={has("baseline.write") && has("baseline.publish")}
          areas={areas}
          onClose={() => setBaselineOpen(false)}
          onCreated={(text) => {
            setNotice(text);
            setBaselineOpen(false);
            reload();
          }}
          onError={setError}
          projectId={project?.id ?? ""}
        />
      )}
    </>
  );
}

function DatasetForm({
  projectId,
  crs: initialCrs,
  canWrite,
  onClose,
  onCreated,
  onError,
}: {
  projectId: string;
  crs: string;
  canWrite: boolean;
  onClose: () => void;
  onCreated: (text: string) => void;
  onError: (text: string) => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [source, setSource] = useState("staged");
  const [crs, setCrs] = useState(initialCrs);
  const [storageUri, setStorageUri] = useState("");
  const [s1ProductId, setS1ProductId] = useState("");
  const [timeStart, setTimeStart] = useState("");
  const [timeEnd, setTimeEnd] = useState("");

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    onError("");
    try {
      const created = await api.createDataset({
        project_id: projectId,
        code,
        name,
        dataset_type: "raster",
        source,
        crs,
        storage_uri: storageUri,
        s1_product_id: s1ProductId,
        time_start: timeStart ? new Date(timeStart).toISOString() : undefined,
        time_end: timeEnd ? new Date(timeEnd).toISOString() : undefined,
        metadata_json: { staged: true, mock_input: source === "mock" },
      });
      onCreated(`已登记 ${created.code}。值班员可在任务里选用这景影像。`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "登记失败");
    }
  }

  return (
    <div className="modal" onMouseDown={onClose}>
      <form className="panel modal-card" onSubmit={onCreate} onMouseDown={(event) => event.stopPropagation()}>
        <h3>登记已入仓影像</h3>
        {!canWrite && <p className="warn">当前角色不能登记编目。</p>}
        <div className="field mt12">
          <label>编码</label>
          <input value={code} onChange={(event) => setCode(event.target.value)} required disabled={!canWrite} />
        </div>
        <div className="field">
          <label>名称</label>
          <input value={name} onChange={(event) => setName(event.target.value)} required disabled={!canWrite} />
        </div>
        <div className="field">
          <label>来源</label>
          <select value={source} onChange={(event) => setSource(event.target.value)} disabled={!canWrite}>
            <option value="staged">已入仓</option>
            <option value="mock">mock 路径</option>
          </select>
        </div>
        <div className="field">
          <label>CRS</label>
          <input value={crs} onChange={(event) => setCrs(event.target.value)} disabled={!canWrite} />
        </div>
        <div className="field">
          <label>存储 URI</label>
          <input value={storageUri} onChange={(event) => setStorageUri(event.target.value)} placeholder="s3:// 或 file://" disabled={!canWrite} />
        </div>
        <div className="field">
          <label>Sentinel-1 PRODUCT-ID（可选，不是平台 scene_id）</label>
          <input value={s1ProductId} onChange={(event) => setS1ProductId(event.target.value)} disabled={!canWrite} />
        </div>
        <div className="field">
          <label>成像开始</label>
          <input type="datetime-local" value={timeStart} onChange={(event) => setTimeStart(event.target.value)} disabled={!canWrite} />
        </div>
        <div className="field">
          <label>成像结束</label>
          <input type="datetime-local" value={timeEnd} onChange={(event) => setTimeEnd(event.target.value)} disabled={!canWrite} />
        </div>
        <div className="btn-row">
          <button className="btn" type="submit" disabled={!canWrite}>
            登记
          </button>
          <button className="btn ghost" type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </div>
  );
}

function BaselineForm({
  projectId,
  areas,
  canWrite,
  onClose,
  onCreated,
  onError,
}: {
  projectId: string;
  areas: { id: string; name: string; analysis_crs: string; aoi_geojson: Record<string, unknown> | null }[];
  canWrite: boolean;
  onClose: () => void;
  onCreated: (text: string) => void;
  onError: (text: string) => void;
}) {
  const [assetCode, setAssetCode] = useState("");
  const [name, setName] = useState("");
  const [assetType, setAssetType] = useState("permanent_water");
  const [areaId, setAreaId] = useState(areas[0]?.id ?? "");
  const [versionNo, setVersionNo] = useState("v1");
  const [storageUri, setStorageUri] = useState("");
  const [crs, setCrs] = useState(areas[0]?.analysis_crs ?? "");
  const area = areas.find((item) => item.id === areaId) ?? null;

  useEffect(() => {
    if (area) setCrs(area.analysis_crs);
  }, [area]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!area) return;
    onError("");
    try {
      const asset = await api.createDataAsset({
        project_id: projectId,
        area_id: area.id,
        asset_code: assetCode,
        name,
        asset_type: assetType,
        default_crs: crs || area.analysis_crs,
      });
      const version = await api.createDataAssetVersion(asset.id, {
        version_no: versionNo,
        crs: crs || area.analysis_crs,
        storage_uri: storageUri,
        applicable_area_name: area.name,
        applicable_area_geojson: area.aoi_geojson,
        source: storageUri ? "staged" : "mock",
      });
      await api.publishDataAssetVersion(version.id);
      onCreated(`已发布 ${asset.asset_code} ${version.version_no}。任务里可以选择这个版本。`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "发布失败");
    }
  }

  return (
    <div className="modal" onMouseDown={onClose}>
      <form className="panel modal-card" onSubmit={onCreate} onMouseDown={(event) => event.stopPropagation()}>
        <h3>登记并发布本底版本</h3>
        {!canWrite && <p className="warn">发布本底需要管理员。</p>}
        <div className="field mt12">
          <label>资产编码</label>
          <input value={assetCode} onChange={(event) => setAssetCode(event.target.value)} required disabled={!canWrite} />
        </div>
        <div className="field">
          <label>名称</label>
          <input value={name} onChange={(event) => setName(event.target.value)} required disabled={!canWrite} />
        </div>
        <div className="field">
          <label>类型</label>
          <select value={assetType} onChange={(event) => setAssetType(event.target.value)} disabled={!canWrite}>
            <option value="permanent_water">常年水体</option>
            <option value="seasonal_water">季节水体</option>
          </select>
        </div>
        <div className="field">
          <label>适用区域</label>
          <select value={areaId} onChange={(event) => setAreaId(event.target.value)} required disabled={!canWrite}>
            <option value="">选择区域</option>
            {areas.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}（{item.analysis_crs}）
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>版本号</label>
          <input value={versionNo} onChange={(event) => setVersionNo(event.target.value)} required disabled={!canWrite} />
        </div>
        <div className="field">
          <label>分析 CRS</label>
          <input value={crs} onChange={(event) => setCrs(event.target.value)} disabled={!canWrite} />
        </div>
        <div className="field">
          <label>栅格 URI（可选）</label>
          <input value={storageUri} onChange={(event) => setStorageUri(event.target.value)} placeholder="留空则 mock 任务使用合成水体" disabled={!canWrite} />
        </div>
        <div className="btn-row">
          <button className="btn" type="submit" disabled={!canWrite || !areaId}>
            发布
          </button>
          <button className="btn ghost" type="button" onClick={onClose}>
            取消
          </button>
        </div>
      </form>
    </div>
  );
}
