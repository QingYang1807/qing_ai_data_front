# 全球数据源地图

在工作台的「常用工具与应用」或「全部工具 → 采集与导入」打开「数据源地图」。页面路径为 `/atlas`。沿用独立字幕页的路由方式，地图只读公开目录，无需取得工作区访问权。页面不读账号、文件或租户资料。

## 查找路径

- 查「2022年中国GDP」或「美国失业率」，打开统计指标，选择经济体，核对指标口径和年份，再下载带来源和接口地址的 CSV。数据来自 [世界银行 WDI](https://datatopics.worldbank.org/world-development-indicators/)，空值保留为空。再利用需留意[第三方指标的说明和署名要求](https://data.worldbank.org/summary-terms-of-use)。
- 查「中国进出口」，打开海关入口，按获取说明进入统计查询。若需要跨国比较，可对照联合国商品贸易数据库。地区加主题会列出部分全球来源，原站是否有对应地区的数据需要另行确认。
- 点地图上的大洲或从下拉框选择国家和地区。地图上的数字是按归属地计算的固定入口数，不包含全球性来源和统计指标。城市词只能辅助检索，不承诺每个城市有单独数据。
- 搜索用本地中英文词表、地区识别和排序，筛选条件在网址片段中，分享前可先清除搜索词。书签只在当前浏览器与站点保存，同机共用浏览器的人可能看到。离线文件与站点不会同步收藏。导出清单是筛选后的目录，不包含各站点原始数据。
- 「联网检索」需要再次点击「开始检索」才发送关键词。浏览器分别访问 [欧盟开放数据](https://data.europa.eu/api/hub/search/)、[OpenAlex](https://openalex.org/)、[Hugging Face](https://huggingface.co/datasets) 和 [NASA Earthdata](https://cmr.earthdata.nasa.gov/search/site/docs/search/api.html)，每库最多展示 12 条，独立处理错误、限流和零结果。英文建议来自本地词表，无账号或付费翻译。不要输入私密数据。
- 读取年度观测值需要联网，点击指标会把地区与指标代码发给世界银行。链接在新窗口打开，原站可能需要注册、申请访问或付费。打开地图时只读取本站目录。后台轮换抽查公开入口，不登录、不提交表单。

## 收录范围和可用性

2026-12-28 的发布快照按 HTTPS 网址去重，合计 42,500 个入口，另有世界银行 WDI 的 1,498 项指标定义。归属地覆盖 214 个国家和地区，另有跨国与全球来源。主题从 13 个扩展为 23 个，允许交叉分类，同一条目只导出一行。名称、机构和标签均参与搜索。仅有机构所在地的仓储按全球来源收录，不推断数据覆盖国。

| 分类 | 数量 | 依据 |
| --- | ---: | --- |
| 精选 | 163 | 人工整理的机构和专题入口，含获取方式和许可提示 |
| 社区门户 | 3,666 | [Opendatasoft 的 Open Data Inception](https://public.opendatasoft.com/explore/dataset/open-data-sources/information/)，公共领域。初版在 3,778 条中保留 3,709 条，再去除与精选重复的 43 条。保留原 ID 与原址供长期复核 |
| 科研仓储 | 2,848 | [re3data 的 CC0 元数据](https://www.re3data.org/data)，从 3,553 条中过滤下线、完全关闭及格式异常等记录，再与在先来源去重 |
| 公共目录 | 35,823 | [Dateno / Common Data Index · v1.28.0](https://github.com/datenoio/dataportals-registry/tree/v1.28.0)，2026 年，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。对 43,606 条元数据做筛选、类别翻译、主题与地区整理、字段裁剪和去重 |

目录许可仅适用于来源元数据。各站文件、API 和商用许可独立。底图由 [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) 的公开轮廓生成，用于导航。网址去重统一 www、HTTPS 默认端口和末尾斜线，同机构可有多个入口。未登记的网站、小型地方库、仅 HTTP、非标准端口、需要申请或登录的数据库均可能遗漏。

按「收录来源 → Open Data Inception」查看原始 3,666 个入口，再选「门户状态 → 连续失效」检查失效链接。点击条目能看到检测时间、响应、原网址和备用入口。筛选后导出 CSV 会保留所有主题、来源、检测与备用信息。控制台的筛选结果随检测而变化。

- 检测器执行只读 HTTPS GET，逐跳验证公开地址并固定解析结果，最多取 128 KiB 响应样本。仅保留状态、时间与少量元数据。无需账号或密钥，不绕过证书、验证页或限流。
- 初次逐一检测 3,666 个独立入口，其中 1,977 个异常做了第二次检测。连续两次 404 或 410 归入连续失效。其余异常按网络、超时、访问限制、登录、证书、异常跳转等区分。文件或数据特征也可能是假阳性。没有验证每个数据集的文件质量、完整下载和授权。
- 优先查找原站其他入口、[ArcGIS Hub](https://hub.arcgis.com/) 官方站点记录和同名机构，再查同地区目录、领域与国际专题来源。仅推荐最近 40 天内检测到页面、数据特征或文件响应的候选。部分依赖 JavaScript 的 ArcGIS 门户另外核实了标题和官方站点记录。匹配关系是查找线索，需按原始地区、时间和口径复核。停放域名和不安全入口不提供直接按钮。

## 自动维护

[GitHub Actions 运行记录](https://github.com/QingYang1807/qing_ai_data_front/actions/workflows/atlas-refresh.yml)可核对每次成功、异常和来源统计。按 UTC 每天 19:37 调度，约为北京时间次日 03:37。每次优先未测和最久未检测的入口，原始组 550 个、扩展组 1,500 个、参考来源 90 个。按当前规模，分别需要约 7、26、5 次成功运行完成一轮。每周一北京时间同时检查 Dateno 最新发布版与 re3data 导出，新增合规条目、更新元数据并重新匹配。精选与 WDI 定义按版本维护。

手动执行工作流默认仍会刷新两个注册表，并从三个队列各抽查 8 个入口。取消 quick 会跑当日完整批次。调度以平台实际执行为准。[GitHub 的调度说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)指出，高负载会延后运行，公开仓库连续 60 天不活跃可能触发停用。可在运行记录核对最近成功时间。

- 注册表下载、许可、完整性或解析出错时保留对应来源的上一版并警告。大幅减少、检测网络整体异常和验证不通过都会中止发布。网址改变会丢弃旧检测结果，连续失效的原始入口继续复查。
- 每次仅提交 `atlas-feed` 分支的 `feed.json.gz`，不改主分支和站点代码。工作流仅在发布步骤使用仓库令牌。页面通过固定的同源 `/atlas/updates` 读取，失败时使用 `/atlas/index.json` 发布快照并标注。缓存可能延迟新数据。离线 HTML 固定在发布时。
- 回退时先暂停该工作流，在数据分支恢复指定的历史文件再普通提交。主站回退可用部署平台之前的 main 版本，不涉及业务数据库。恢复调度前检查失败来源并手动跑一次。

## 开发与复验

使用 Python 3.11+、curl 以及项目的 Node 环境。在前端仓库根目录执行下列检查。最后两条命令生成本地预演文件及离线页面，不发布。

```sh
python3 -m unittest discover -s scripts -p 'test_atlas*.py'
npm test
npm run check
npm run build
python3 scripts/atlas_refresh.py /tmp/atlas-preview.json.gz --quick --discover
node scripts/atlas-portable.mjs ../全球数据源地图.html
```

`scripts/atlas-index.py` 单独输出原始社区和 WDI 基础数据到 `public/atlas/atlas-base.json` 并更新底图。核对版本后再合并，切勿覆盖完整索引。精选来源见 `src/components/atlas/local.json` 与 `topics.json`。检索词表和主题规则见 `catalog.ts`、`taxonomy.ts`。单文件打包用固定版本 esbuild 并保留依赖许可。
