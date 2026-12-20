import {
  download,
  productCogPath,
  productGeopdfPath,
  productTilePath,
  request,
  requestEnvelope,
  tileUrl,
} from "./http";
import type {
  Area,
  Baseline,
  Briefing,
  BriefingDocument,
  DataAsset,
  DataAssetVersion,
  Dataset,
  Envelope,
  IdentifyHit,
  LoginResult,
  MapGeoJson,
  MapPayload,
  Member,
  Product,
  ProductLayer,
  ProductListQuery,
  Project,
  Scene,
  SceneActivation,
  Task,
  User,
} from "./types";

function query(params: Record<string, string | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export const api = {
  login: (email: string, password: string) =>
    request<LoginResult>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<User>("/auth/me"),
  projects: () => request<Project[]>("/projects"),
  areas: (projectId: string) => request<Area[]>(`/projects/${projectId}/areas`),
  scenes: () => request<Scene[]>("/scenes"),
  activations: (projectId: string) => request<SceneActivation[]>(`/projects/${projectId}/scenes`),
  activateScene: (projectId: string, body: Record<string, unknown>) =>
    requestEnvelope<SceneActivation>(`/projects/${projectId}/scenes`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  createArea: (projectId: string, body: Record<string, unknown>) =>
    requestEnvelope<Area>(`/projects/${projectId}/areas`, { method: "POST", body: JSON.stringify(body) }),
  updateArea: (areaId: string, body: Record<string, unknown>) =>
    requestEnvelope<Area>(`/areas/${areaId}`, { method: "PATCH", body: JSON.stringify(body) }),
  datasets: (projectId: string) => request<Dataset[]>(`/datasets${query({ project_id: projectId })}`),
  createDataset: (body: Record<string, unknown>) =>
    request<Dataset>("/datasets", { method: "POST", body: JSON.stringify(body) }),
  baselines: (projectId: string) => request<Baseline[]>(`/baselines${query({ project_id: projectId })}`),
  dataAssets: (projectId: string, reviewStatus?: string) =>
    request<DataAsset[]>(`/data-assets${query({ project_id: projectId, review_status: reviewStatus })}`),
  createDataAsset: (body: Record<string, unknown>) =>
    request<DataAsset>("/data-assets", { method: "POST", body: JSON.stringify(body) }),
  createDataAssetVersion: (assetId: string, body: Record<string, unknown>) =>
    request<DataAssetVersion>(`/data-assets/${assetId}/versions`, { method: "POST", body: JSON.stringify(body) }),
  publishDataAssetVersion: (versionId: string) =>
    request<DataAssetVersion>(`/data-asset-versions/${versionId}/publish`, {
      method: "POST",
      body: JSON.stringify({ comment: "发布供处理任务引用" }),
    }),
  tasks: (projectId: string) => request<Task[]>(`/tasks${query({ project_id: projectId })}`),
  task: (id: string) => request<Task>(`/tasks/${id}`),
  createTask: (body: Record<string, unknown>) =>
    request<Task>("/tasks", { method: "POST", body: JSON.stringify(body) }),
  retryTask: (id: string) => request<Task>(`/tasks/${id}/retry`, { method: "POST" }),
  cancelTask: (id: string) => request<Task>(`/tasks/${id}/cancel`, { method: "POST" }),
  rerunTask: (id: string) => request<Task>(`/tasks/${id}/rerun`, { method: "POST" }),
  products: (projectId: string, taskId?: string, extra?: Omit<ProductListQuery, "projectId" | "taskId">) =>
    request<Product[]>(
      `/products${query({
        project_id: projectId,
        task_id: taskId,
        area_id: extra?.areaId,
        for_map: extra?.forMap ? true : undefined,
      })}`,
    ),
  productsForMap: (projectId: string, areaId?: string) =>
    request<Product[]>(`/products${query({ project_id: projectId, area_id: areaId, for_map: true })}`),
  mapLayers: (areaId: string, projectId?: string, sceneCode?: string) =>
    request<MapPayload>(`/products/map${query({ area_id: areaId, project_id: projectId, scene_code: sceneCode })}`),
  layerGeojson: (productId: string, layerKey: string) =>
    request<MapGeoJson>(`/products/${productId}/layers/${layerKey}`),
  identify: (productId: string, lon: number, lat: number) =>
    request<{ hits: IdentifyHit[] }>(
      `/products/${productId}/identify${query({ lon: String(lon), lat: String(lat) })}`,
    ),
  download,
  downloadGeopdf: (path: string, filename = "thematic-map.pdf") => download(path, filename),
  productGeopdfPath,
  productTilePath,
  productCogPath,
  tileUrl,
  product: (id: string) => request<Product>(`/products/${id}`),
  productLayers: (id: string) => request<ProductLayer[]>(`/products/${id}/layers`),
  productStats: (id: string) => request<Record<string, unknown>[]>(`/products/${id}/stats`),
  submitProduct: (id: string) => request<Product>(`/products/${id}/submit`, { method: "POST", body: "{}" }),
  rejectProduct: (id: string, comment: string) =>
    request<Product>(`/products/${id}/reject`, { method: "POST", body: JSON.stringify({ comment }) }),
  publishProduct: (id: string, comment = "") =>
    request<Product>(`/products/${id}/publish`, { method: "POST", body: JSON.stringify({ comment }) }),
  withdrawProduct: (id: string, reason: string) =>
    request<Product>(`/products/${id}/withdraw`, { method: "POST", body: JSON.stringify({ reason }) }),
  newVersion: (id: string) => request<Product>(`/products/${id}/new-version`, { method: "POST", body: "{}" }),
  briefings: (projectId: string) => request<Briefing[]>(`/briefings${query({ project_id: projectId })}`),
  briefing: (id: string) => request<Briefing>(`/briefings/${id}`),
  briefingPreview: (projectId: string, areaId: string, sceneCode?: string) =>
    request<BriefingDocument>(
      `/briefings/preview${query({ project_id: projectId, area_id: areaId, scene_code: sceneCode })}`,
    ),
  briefingDocument: (id: string) => request<BriefingDocument>(`/briefings/${id}/document`),
  createBriefing: (body: Record<string, unknown>) =>
    request<Briefing>("/briefings", { method: "POST", body: JSON.stringify(body) }),
  publishBriefing: (id: string) => request<Briefing>(`/briefings/${id}/publish`, { method: "POST" }),
  members: (projectId: string) => request<Member[]>(`/projects/${projectId}/members`),
};

export type { Envelope };
