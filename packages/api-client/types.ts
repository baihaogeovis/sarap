import type { components } from "./index";

export type Envelope<T> = {
  data: T;
  error: { code: string; message: string; details?: unknown } | null;
  meta: Record<string, unknown>;
};

export type User = {
  id: string;
  email: string;
  name: string;
  status: string;
  roles: string[];
  permissions: string[];
  org_id: string | null;
};

export type Project = {
  id: string;
  org_id: string;
  code: string;
  name: string;
  status: string;
  default_crs: string;
  bbox_json: { crs?: string; minx: number; miny: number; maxx: number; maxy: number } | null;
  aoi_wkt: string | null;
};

export type Area = {
  id: string;
  project_id: string;
  code: string;
  name: string;
  is_pilot: boolean;
  analysis_crs: string;
  exchange_crs: string;
  grid_res_m: number;
  grid_origin_x: number;
  grid_origin_y: number;
  timezone?: string;
  aoi_geojson: Record<string, unknown> | null;
  bbox_json: Project["bbox_json"];
  config_json: Record<string, unknown>;
};

export type Scene = {
  id: string;
  code: string;
  name: string;
  description: string;
  version: string;
  status: string;
  manifest_json: Record<string, unknown>;
};

export type SceneActivation = {
  id: string;
  project_id: string;
  scene_id: string;
  status: string;
  config_json: Record<string, unknown>;
};

export type Dataset = {
  id: string;
  project_id: string | null;
  code: string;
  name: string;
  dataset_type: string;
  crs: string;
  status: string;
  source: string;
  storage_uri: string;
  s1_product_id: string;
  time_start: string | null;
  time_end: string | null;
};

export type Baseline = {
  id: string;
  code: string;
  name: string;
  category: string;
  version: string;
  review_status: string;
  applicable_area_name: string;
};

export type Task = {
  id: string;
  project_id: string;
  area_id: string | null;
  scene_code: string;
  code: string;
  title: string;
  task_type: string;
  status: string;
  priority: string;
  emergency: boolean;
  progress: number;
  progress_json?: Record<string, unknown>;
  step: string;
  error_message: string;
  error_code: string;
  log_uri?: string;
  engine_job_id: string;
  s1_product_id: string;
  baseline_version_id: string | null;
  created_at: string;
  submitted_at?: string | null;
  started_at?: string | null;
  processed_at?: string | null;
  finished_at?: string | null;
  acquisition_start?: string | null;
  acquisition_end?: string | null;
};

export type Product = {
  id: string;
  project_id: string;
  area_id?: string | null;
  task_id: string | null;
  scene_code: string;
  code: string;
  title: string;
  product_type: string;
  version: number;
  status: string;
  flood_event_status: string;
  extracted_water_ha: number | null;
  water_current_ha: number | null;
  flood_event_ha: number | null;
  s1_product_id: string;
  metadata_json: Record<string, unknown>;
  review_comment: string;
  reject_reason?: string;
  withdraw_reason: string;
  re_qc_required: boolean;
  published_at: string | null;
  suggested_target_minutes?: number;
  acquisition_start?: string | null;
  acquisition_end?: string | null;
  baseline_version?: string;
  processed_at?: string | null;
};

export type ProductLayer = {
  id?: string;
  product_id?: string;
  layer_key: string;
  media_type?: string;
  storage_uri?: string;
  metadata_json?: Record<string, unknown>;
};

export type DataAssetVersion = {
  id: string;
  asset_id: string;
  version_no: string;
  review_status: string;
  storage_uri: string;
  crs: string;
  applicable_area_name: string;
  valid_from: string | null;
  valid_to: string | null;
};

export type DataAsset = {
  id: string;
  project_id: string | null;
  area_id: string | null;
  asset_code: string;
  name: string;
  asset_type: string;
  default_crs: string;
  versions?: DataAssetVersion[];
};

export type MapGeoJson = {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: Record<string, unknown>;
    geometry: { type: string; coordinates: unknown };
  }[];
};

export type MapLayerKind = "water" | "event" | "baseline" | "qc" | "admin" | "road" | "settlement" | "cropland" | "other";

export type ImpactSummary = {
  impact_configured?: boolean;
  scope?: string;
  affected_road_count?: number;
  affected_road_length_m?: number;
  affected_settlement_count?: number;
  affected_settlement_area_ha?: number;
  affected_admin_count?: number;
  affected_admin_area_ha?: number;
};

export type MapProductLayer = {
  layer_key: string;
  title: string;
  kind: MapLayerKind;
  fill?: boolean;
  geojson: MapGeoJson;
};

/** Raster overlay from the generated OpenAPI schema. */
export type MapRasterLayer = components["schemas"]["MapRasterOut"];

export type MapPayload = {
  area: {
    id: string;
    name: string;
    analysis_crs: string;
    exchange_crs: string;
    aoi: MapGeoJson | null;
  };
  products: {
    id: string;
    title: string;
    status: string;
    flood_event_status: string;
    baseline_version?: string;
    baseline_version_id?: string | null;
    version: number;
    scene_code: string;
    extracted_water_ha?: number | null;
    water_current_ha?: number | null;
    flood_event_ha?: number | null;
    acquisition_start?: string | null;
    s1_product_id?: string;
    layers: MapProductLayer[];
    rasters?: MapRasterLayer[];
    geopdf_path?: string | null;
    impact?: ImpactSummary;
    impact_including_lowconf?: ImpactSummary;
    emergency_map?: Record<string, unknown> | null;
  }[];
};

export type BriefingDocument = {
  title: string;
  status: string;
  briefing_id: string | null;
  empty: boolean;
  notice: string;
  summary: string;
  conclusion: string;
  basis_label: string;
  flood_event_status: string | null;
  product: {
    id: string;
    title: string;
    version: number;
    status: string;
    published_at: string | null;
    acquisition_start: string | null;
    s1_product_id: string;
    baseline_version?: string;
    baseline_version_id?: string | null;
  } | null;
  omitted_product_ids: string[];
  stats: ImpactSummary & {
    inundation_ha?: number | null;
    inundation_label?: string;
    water_current_ha?: number | null;
    extracted_water_ha?: number | null;
    flood_event_ha?: number | null;
    including_lowconf?: ImpactSummary;
  };
  limitation: string;
  footnotes: string[];
  area: {
    id: string | null;
    name: string;
    analysis_crs: string;
    aoi: MapGeoJson | null;
  };
  layers: MapProductLayer[];
  rasters?: MapRasterLayer[];
  geopdf_path?: string | null;
  emergency_map: Record<string, unknown> | null;
  source_note: string;
};

export type Briefing = {
  id: string;
  project_id: string;
  scene_code: string;
  code: string;
  title: string;
  status: string;
  content_json: Record<string, unknown>;
  product_ids: string[];
  published_at: string | null;
};

export type IdentifyHit = { layer_key: string; title: string; kind: string };

export type Member = { id: string; user_id: string; role_code: string };

export type LoginResult = {
  tokens: { access_token: string; refresh_token: string };
  user: User;
};

export type ProductListQuery = {
  projectId?: string;
  taskId?: string;
  areaId?: string;
  /** Default one-map listing: published products only. */
  forMap?: boolean;
};
