# 清扬 DataOps v1.0.0 封版

| 仓库 | 封版前应用源码 | 配对标签 |
| --- | --- | --- |
| qing_ai_data_front | `15afe92ba19de6f6dc1059473a432c370f0a4a20` | `dataops-v1.0.0` |
| qing_ai_data_backend | `4f6f8c828b84daf9581d940133f2022fb98f854e` | `dataops-v1.0.0` |

封版基线在隔离环境通过 25 项后端测试、Ruff 和前端类型检查与 ESLint。四条合成 CSV 经 Worker 画像、去重和剔除缺失后发布两条记录，已核对下载后的 Parquet 和血缘。

恢复开发环境时，在两仓检出配对标签，按前端 README 及后端 `platform/README.md` 启动。生产恢复使用对应应用源码或已有部署版本，数据库和对象卷按后端备份恢复流程处理。部署凭证与运行数据由各自环境提供。
