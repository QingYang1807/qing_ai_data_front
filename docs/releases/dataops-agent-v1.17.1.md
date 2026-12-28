# 清扬 DataOps v1.17.1 · 全球数据源地图扩容与定期检测

[打开地图](https://data.qingyang.ai/atlas)　[查看原始社区门户](https://data.qingyang.ai/atlas#origin=Open+Data+Inception)　[查看连续失效的原始入口](https://data.qingyang.ai/atlas#origin=Open+Data+Inception&health=%E8%BF%9E%E7%BB%AD%E5%A4%B1%E6%95%88)

- 2026 年 12 月 28 日发布快照包含 42,500 个去重入口，另有 1,498 项世界银行指标。按 23 个主题、来源、可用状态、地区、访问条件和格式组合查询。覆盖 214 个国家和地区及跨国来源。
- 逐一检测初版 3,666 个社区门户，复测 1,977 个异常。596 个响应出现数据特征、文件或接口，228 个普通网页可达，245 个连续两次返回 404 或 410，另有 2,597 个待复核。超时、访问受限和证书异常单列。
- 245 个连续失效的入口均有通过响应检查的备用线索。其中 151 个为原站其他入口，12 个为同机构迁移或同名机构，34 个为同地区目录或领域参考，48 个为全球专题或领域参考。请在原站核对覆盖范围及许可，未确认具体数据集完全相同。
- 本次共检测扩展目录与原始门户中的 6,674 个入口。其余标注未检测。[定期更新](https://github.com/QingYang1807/qing_ai_data_front/actions/workflows/atlas-refresh.yml)按日轮检、按周发现并更新目录。线上状态会随检测结果变化。

元数据来自 Open Data Inception、世界银行 WDI、[re3data](https://www.re3data.org/data) 和 [Dateno / Common Data Index](https://github.com/datenoio/dataportals-registry/tree/v1.28.0)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，已筛选、翻译、分类、去重）。详见[检测方法与收录范围](https://github.com/QingYang1807/qing_ai_data_front/blob/dataops-agent-v1.17.1/docs/atlas.md)。

附件包含可离线检索的 HTML、完整目录 CSV、逐项核验 CSV 和从 v1.17.0（4616042）开始的前端补丁。可用 SHA256SUMS 核对四个附件。
