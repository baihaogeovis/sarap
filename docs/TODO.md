# SARAP TODO

按第一版里程碑排列（Asia/Shanghai，编码与 M1 起算日 2026-11-14）。编目本底、场景开通、质检发布、简报留在第一版必做；通知、多期对比、自动入库不进第一版必做。

## 进行中 / 马上要做

- [x] 补 `engine/Dockerfile`，让 `docker compose --profile engine up --build` 能以 mock 拉起引擎并后台跑任务。缺 `gpt` 的真实模式仍以 `GPT_NOT_FOUND` 失败。
- [x] mock 值班主路径：按项目区域（analysis_crs / AOI 可配）创建洪水任务，可选已入仓影像和已发布本底；mock 引擎跑完后，任务列表、任务详情和质检页能看到 succeeded 与 draft 产品。不下载 Sentinel-1，不需要 SNAP。
- [x] 钉死第一版产品发布路径：`draft → submit → pending_qc → publish`（或 reject 回 `draft`）。`draft` 不能直接发布，管理员也不行；GIS v1.1.1 的 P0 最短发布不是 v1 路径。未质检产品不进默认一张图和简报。撤回仅管理员、再发布必须新版本且 `re_qc_required`、时效用 `suggested_target_minutes=240`，这些保持不变。
- [x] 一张图默认视图展示所选区域已发布产品的淹没/水体矢量。mock 把 GeoJSON 随入库回传，API 按该区域 `analysis_crs` 转到 `EPSG:4326` 给 OpenLayers。草稿、待质检、已撤回不进默认图；没有已发布产品时显示空状态。
- [x] 影响对象、应急图和简报：在分析网格上把道路、居民点、行政区叠到淹没或提取水体上，算出面积和影响统计；一张图和默认简报只用已发布产品。演示用仓内 `fixture:public_validation_window`，不入库 Sen1Floods11，也不把某个国内流域写成已有标注。已发布产品可下载 GeoPDF。国内 Sentinel-1 实景和 SNAP `gpt` 仍未做。
- [x] 一张图 COG 瓦片：已发布产品的本次淹没 / 提取水体 / 本底水体以 RGBA COG 提供，默认地图用 XYZ 瓦片缩放。点选可识别栅格类。PNG 仍是应急图预览，正式出图是 GeoPDF。国内实景和 SNAP 正射不在此项。
- [x] `packages/api-client` 由 OpenAPI 生成。Web 的地图栅格类型从这里引用；其余调用仍在 `apps/web/src/api/client.ts`。
- [x] 继续完成 M1（至 2026-11-27）：登录三角色、项目/区域、场景开通、编目与本底库的可演示闭环。管理员在本底库发布常年水体（栅格路径可留空），值班员用该已发布 `baseline_version_id` 建洪水任务并发布产品后，默认一张图和简报显示本次淹没。mock 数字见部署说明。SNAP 与国内实景仍未做。已发布产品的应急图可以下载 GeoPDF。
- [x] 质检页在产品撤回后提供「创建下一版本」，调用已有 `POST /products/{id}/new-version`。新版本仍是 `draft`，`re_qc_required=true`，不能跳过质检。CI 可跑的值班主路径见 [acceptance-v1.md](acceptance-v1.md)。
- [ ] M2（2026-11-28 至 12-11）：任务中心 + SNAP 真链 + 简单质检发布闭环。任务中心和强制质检发布已在 mock 上跑通；SNAP `gpt` 真链仍未做。
- [ ] M3（2026-12-12 至 12-18）：一张图与简报收口，第一版验收。联调验收已开始，mock 主路径可在 CI 里重复跑。SNAP/gpt 和国内试点数据仍挡住验收完成。

## 引擎与处理

- [ ] 在有 SNAP `gpt` 的环境中跑通真实处理链；缺 `gpt` 时必须报 `GPT_NOT_FOUND`，不得偷跑 mock。当前 CI 和本地 mock 都不安装 SNAP，不能把这条写成已完成。
- [x] 正式引用本底时只认已发布的 `baseline_version_id`；多版本冲突按 `preferred_version_id` 解析，否则失败，禁止静默任选。未发布版本返回 `BASELINE_NOT_PUBLISHED`。旧 `/baselines` 不参与洪水判定。
- [ ] 产品和任务稳定返回成像时间与 `s1_product_id`。
- [ ] 工作目录、对象存储和失败现场的保留策略按规范落地，避免已发布成果被覆盖。

## 平台与前端

- [ ] 生产环境关闭 `SARAP_SEED_ON_STARTUP`，更换 `SARAP_SECRET_KEY`、数据库密码、MinIO 密钥和内部令牌；JWT 测试密钥过短的警告一并处理。
- [ ] 管理端完善成员、区域停用、场景关闭后的任务规则（禁止新建，进行中可跑完，历史可查）。
- [x] 简报默认视图引用已发布产品（含影响统计和应急图层）；只读看不到未发布简报记录。已发布产品可从简报下载 GeoPDF。版式是单页应急图，不是分幅图集。
- [ ] 高保真效果图如已出，对照补齐前端细节。

## 文档与发布

- [x] 本地第一版骨架（API、Web、引擎 mock）。
- [x] 本仓库的功能说明、架构说明、TODO、部署说明。
- [ ] 如需仓库改为私有：当前 GitHub 仓库是公开的，README 中的演示账号对所有人可见，确认是否要在 GitHub 上改为 Private。
- [ ] 试点区、目标用户（应急 / 水利）、单租户还是多租户，待产品确认后再写进配置，不在代码里写死承诺。

## 明确不进第一版必做

- 通知、多期对比、自动入库（需求 P1）。
- 精细水深。
- 引擎内下载 Sentinel-1。
- 并行 Java 后端。
