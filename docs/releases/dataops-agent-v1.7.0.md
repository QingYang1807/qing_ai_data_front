## ChatBI 逐条变更

在「实时分析」选择来源，打开「查看变更流」。支持前后值、操作筛选、净变化、暂停续读、指定游标重放和最近 200 条 JSON 导出。工作区任务和文件自动启用。PostgreSQL、MySQL、MariaDB 的外部基表由管理员安装源端触发器。其他数据源可接收上游连接器按序投递的行事件，支持密钥撤销和重复批次识别。

本轮在 TiDB 8.5.3、Trino 475、StarRocks 4.2.1、Apache Doris 4.1.3 和 Greenplum 7.1.0 独立实例实测直连、聚合、追加后重查、筛选和快照。累计 10/16 种已连接真实引擎。SQL Server、Oracle、Snowflake、BigQuery、Databricks SQL 和 Redshift 尚未完成真实实例验收。

## Spider 授权采集和公共商店

- 管理员可配置精确 HTTPS 来源的 Cookie 或 Bearer 只读会话。支持加密、到期和撤销。授权版本仅供本工作区使用。
- 隔离浏览器支持最多 5 个额外 HTTPS 来源、12 个点击、等待、滚动与内嵌页面切换步骤。限已授权的 GET 请求，保留页面访问限制。
- 已上架的无授权版本可选择在组织内或跨组织公开。其他组织可复验并安装为独立草稿。历史任务、计划、凭据和采集结果不随规则分发。

配套前后端版本均为 dataops-agent-v1.7.0。安装说明、事件格式和验证范围见后端 platform/docs/live-analysis.md。
