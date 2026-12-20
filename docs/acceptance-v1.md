# 第一版联调验收（CI 可跑部分）

M3 联调验收已经开始。这一页只记录**不依赖 SNAP、不依赖国内实景影像**就能重复的部分。SNAP `gpt` 和国内试点数据仍然挡住验收完成，不要把下面的勾选理解成第一版已经验收通过。

本地全栈仍是 `docker compose --profile engine up --build`。演示账号不变：`admin@sarap.local` / `admin123`，`duty@sarap.local` / `duty123`，`readonly@sarap.local` / `readonly123`。手工步骤见 [部署说明](deployment.md) 第 4 节。

## CI 里会跑的

```bash
cd apps/api && pytest -q tests/test_v1_duty_acceptance.py
cd apps/web && npm test
cd engine && SARAP_ENGINE_MODE=mock pytest -q
```

API 这条测试用种子账号走完值班主路径。引擎没有在这个进程里启动：测试把一份带矢量、显示栅格、GeoPDF 和道路统计的产品经内部入库接口写回，形状与 mock 回传一致。公顷数字沿用公开夹具 `fixture:public_validation_window` 的 mock 结果（本次淹没 6.75 ha），不把某个国内流域写进请求，也不把 Sen1Floods11 栅格入库。

引擎测试单独保证：mock 任务可以成功；`SARAP_ENGINE_MODE=snap` 且找不到 `gpt` 时失败码是 `GPT_NOT_FOUND`，不会改走 mock。

Web 测试锁定质检页按钮：只有 `withdrawn` 出现「创建下一版本」，权限是已有的 `product.draft`。没有新接口。

## 验收清单

- [x] 值班员登录后创建洪水任务，并引用一份已发布的 `baseline_version_id`。
- [x] 任务成功后产品是 `draft`，出现在该任务的产品列表里。`suggested_target_minutes` 仍是 240。
- [x] 值班员和管理员都不能从 `draft` 直接发布（409 `invalid_transition`）。区域配置 `auto_publish_flood_event` 仍是 false。
- [x] 提交质检后可以打回 `draft`（必须写原因）。打回不是撤回。
- [x] 再次提交并发布后，默认一张图有本次淹没矢量（经纬度）和 `flood_event` COG 瓦片；默认简报采用这份产品；只读用户可以下载 GeoPDF。
- [x] 草稿、待质检、已撤回不进默认一张图和默认简报。
- [x] 值班员不能撤回。管理员撤回后，地图、简报和 GeoPDF 都不再给出这份产品，也不能就地再发布。
- [x] 值班员对已撤回产品调用 `POST /products/{id}/new-version`（质检页按钮「创建下一版本」）。新版本是 `draft`，`re_qc_required=true`，版本号加一，图层和影响统计随版本复制。直接发布被拒绝；重新提交、发布后，默认图和简报改看新版本。

## 这次留下的小缺口

- 已撤回的那一行在下一版本创建之后仍显示「创建下一版本」。接口允许从同一条已撤回记录再克隆一版，再点一次会得到更高版本号。请求进行中按钮会禁用，避免同一次连点。

## 仍然挡住验收完成

- [ ] 有 `gpt` 的环境跑通 SNAP 真链。缺 `gpt` 时必须是 `GPT_NOT_FOUND`，当前镜像不安装 SNAP。
- [ ] 国内试点影像和试点区配置。代码里不写死流域名，也不把 Sen1Floods11 当成本底或标注入库。
- [ ] 产品和任务稳定返回成像时间与 `s1_product_id` 的剩余缺口，以及工作目录、对象存储和失败现场的保留策略。见 [TODO](TODO.md)。
