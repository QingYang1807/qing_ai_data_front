# 全球数据源地图

在工作台的「常用工具与应用」或「全部工具 → 采集与导入」打开「数据源地图」。页面路径为 `/atlas`。沿用独立字幕页的路由方式，地图只读公开目录，无需取得工作区访问权。页面不读账号、文件或租户资料。

## 查找路径

- 查「2022年中国GDP」或「美国失业率」，打开统计指标，选择经济体，核对指标口径和年份，再下载带来源和接口地址的 CSV。数据来自 [世界银行 WDI](https://datatopics.worldbank.org/world-development-indicators/)，空值保留为空。再利用需留意[第三方指标的说明和署名要求](https://data.worldbank.org/summary-terms-of-use)。
- 查「中国进出口」，打开海关入口，按获取说明进入统计查询。若需要跨国比较，可对照联合国商品贸易数据库。地区加主题会列出部分全球来源，原站是否有对应地区的数据需要另行确认。
- 点地图上的大洲或从下拉框选择国家和地区。地图上的数字是按归属地计算的固定入口数，不包含全球性来源和统计指标。城市词只能辅助检索，不承诺每个城市有单独数据。
- 搜索用本地中英文词表、地区识别和排序，筛选条件在网址片段中，分享前可先清除搜索词。书签只在当前浏览器与站点保存，同机共用浏览器的人可能看到。离线文件与站点不会同步收藏。导出清单是筛选后的目录，不包含各站点原始数据。
- 「联网检索」需要再次点击「开始检索」才发送关键词。浏览器分别访问 [欧盟开放数据](https://data.europa.eu/api/hub/search/)、[OpenAlex](https://openalex.org/)、[Hugging Face](https://huggingface.co/datasets) 和 [NASA Earthdata](https://cmr.earthdata.nasa.gov/search/site/docs/search/api.html)，每库最多展示 12 条，独立处理错误、限流和零结果。英文建议来自本地词表，无账号或付费翻译。不要输入私密数据。
- 读取年度观测值需要联网，点击指标会把地区与指标代码发给世界银行。链接在新窗口打开，原站可能需要注册、申请访问或付费。页面未接入受限数据库，也不会自动抓取第三方网站。

## 目录维护

2026-12-28 初版含 163 个精选入口、3,666 个社区门户和 1,498 个统计指标。门户和精选入口来自 195 个国家或地区以及跨国机构。地区选择器还提供仅能从全球指标库查询的地区。217 个经济体有世界银行代码。有代码也不代表一定有观测值。

| 文件 | 用途 |
| --- | --- |
| `src/components/atlas/local.json` 与 `topics.json` | 精选来源。保留稳定的 id，写明可获得的数据、访问条件、下载办法和发布者。 |
| `src/components/atlas/checks.json` | 首次检查未顺利访问的精选入口和 API。复核后更新详情提示和检查日期。 |
| `scripts/atlas-index.py` | 请求中英文指标、经济体和门户列表，检查分页、许可和地区映射，生成目录与点阵底图。 |
| `public/atlas/index.json` | 目录快照。页面加载时按网址去重，精选优先。 |
| `src/components/atlas/catalog.ts` | 地区识别、同义词、指标排序、年度记录校验与 CSV 转义。 |
| `src/components/atlas/remote.ts` | 公共目录适配器。联网请求不带站内凭据，结果网址从目录标识生成。 |

门户源为 [Opendatasoft 的 Open Data Inception](https://public.opendatasoft.com/explore/dataset/open-data-sources/information/)。本次从 3,778 条记录中过滤已报告问题、网址格式异常、未使用标准 HTTPS 等情况，保留 3,709 条，和精选来源合并后余 3,666 条。网址去重不等同于机构去重。此索引属公共领域，所链接的数据另有许可。底图由 [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) 公开矢量轮廓生成，只用于导航。

以 [World Bank Open Data](https://data.worldbank.org/) 的指标与经济体组合方式组织年度查询，参考 Open Data Inception 的地理导航，将地图和领域筛选放在同一检索页。桌面使用三列卡片，同时提供紧凑列表。手机将主题分类改为可横向滑动的按钮。蓝色用于交互和已选状态，访问条件均带文字说明。

在前端仓库根目录使用现有依赖。以下命令按需更新数据和生成独立副本，没有自动调度。

```sh
python3 scripts/atlas-index.py
npm test
npm run check
npm run build
node scripts/atlas-portable.mjs ../全球数据源地图.html
```

更新前后比较条目数、跨国标签及高频关键词。新增地区或上游返回不完整时脚本会停止，需要先核对来源。单文件打包使用 npm 执行固定版本的 esbuild，保留依赖许可证。常规站点构建使用相对工作台路径。仅供本地预览的构建可设置 `NEXT_PUBLIC_ATLAS_PREVIEW=1`，让「工作台」返回正式域名。独立 HTML 始终如此。

本次未涉及服务端迁移、环境凭据和定时任务。将来移除时可撤下工作台与工具库的两个入口，连同别名重定向和独立页面一并移除，无需更改数据库。
