# 工作台交互与 V1.2.1 候选

## 候选基线

前端从 V1.1 提交 5e87e3f 继续开发。候选后端为 pipeline-core 的 4dc9698，Git 祖先包含 V1.1 的 6ce0f66。候选前后端配对使用本地注释标签 dataops-v1.2.1-rc.1。生产所用 API 和 Worker 镜像一致，镜像中 20 个 Python 模块的 SHA-256 均与 4f6f8c8 匹配。

## 控件规范

| 控件 | 使用方式 |
| --- | --- |
| 固定选项 | 复用 FieldSelect，包含表单原有的 name、必填、默认值和禁用状态。适用于角色、菜单继承、状态筛选、处理方式、大小写和 OCR 语言。 |
| 可搜索选择 | 使用 FieldSelect 的搜索面板。租户和工作区在选项超过七个时开启。资产可查找分页中的文件，打开面板才继续读取后续页。 |
| 字段建议 | 使用同一列表样式的 FieldNameInput，显示表格列建议并保留手工输入。 |
| 多选与确认 | 保留现有复选框、内联确认和按钮。复用原状态、权限和请求。 |
| 状态 | 复用原有加载、空结果和 ErrorNotice。搜索结果为空或资产列表加载下一页时才出现相应提示。 |

输入和选择器共用控件边框、38px 高度和 8px 圆角。长名称在触发器内带省略号，完整名称在选项中换行。下拉面板用现有白色背景、蓝色选中态和焦点色，支持键盘、滚动和屏幕边缘定位。触屏选项行高至少 44px。选择器通过 React Aria 的 Select、Autocomplete 和 ComboBox 实现。

参考 Linear 的键盘搜索和 Vercel 的上下文切换，两处均沿用清扬现有视觉 Token。 [Linear 搜索](https://linear.app/docs/search) · [Vercel 工作台导航](https://vercel.com/changelog/dashboard-navigation-redesign-rollout) · [React Aria Select](https://react-aria.adobe.com/Select)

## 工作流入口

业务控制台的工作流沿用 jobs 菜单。编辑者还需 assets 才能保存和运行，发布继续要求 datasets。页面支持校验并保存 JSON 定义、预览编译结果、绑定资产、提交运行、按运行编号查看详情、打开节点作业及产物、重试和取消。工作流的 YAML 入口沿用 CLI。

浏览器反复提交同一失败请求时沿用冻结的请求体和幂等键。发布候选依据后端编译结果中的终点、产物端口与质检要求生成。API 继续执行权限、幂等与质量校验。

## V1.2.1 验收记录

在候选工作树运行 npm run check 和生产构建。工作区外的 .acceptance/ui-polish/audit.py 负责启动本机 API 和独立 Worker，使用合成账号运行桌面与移动端 Chrome。工作区的截图目录保存改造前后和展开状态。候选使用 PostgreSQL 17.12 复跑工作流与 CLI。运行脚本的 before 读取 frontend-operators 构建，after 读取 frontend-polish 构建。

最终候选通过前端类型、ESLint、生产构建和 47 项后端测试。1440px 和 390px Chrome 覆盖登录、欢迎页、Agent、概览、资产、处理任务、算子、数据集、工作区治理、租户和工作流。登录及欢迎页前后逐像素一致。展开菜单的截图用当前视口保存。键盘选中、Escape 焦点返回、跨页资产搜索、字段手工输入、成员表单、状态筛选均通过。真实浏览器提交字段转换和 DAG，在 PostgreSQL 17.12 上由独立 Worker 执行，CLI 复查同一 Run。已验证只读账号的运行查看、撤销 jobs 后的深链接拒绝，以及断线重试只发布一个版本。

S1 基准使用单个 4 列合成 CSV 和 table.workflow，实测 10,000 行。Worker 从第 1 次中断恢复到第 2 次执行，剔除 556 条缺失和 944 条重复，输出 8,500 行，下载后的 Parquet 主键集合与预期完全一致。该次本机恢复加执行耗时 0.44 秒，子进程峰值 RSS 约 111 MiB。工作区 .acceptance/ui-polish/benchmark-s1.json 附执行环境、文件字节数、CPU 时间和复现脚本。此记录覆盖单文件 S1。


## 在配对候选上重跑交互验收

使用配对后端 platform 的开发环境（包含 Playwright 与 dataops），前端在仓库根目录执行以下命令。

```sh
npm ci
npm run check
DATAOPS_BACKEND_URL=http://127.0.0.1:19420 npm run build
PYTHONPATH="$BACKEND/platform/src" "$BACKEND/platform/.venv/bin/python" scripts/check-workbench.py /tmp/dataops-browser-evidence
```

将 BACKEND 设为后端仓库绝对路径。在该 Python 环境安装 Playwright Chromium，或者设置 CHROME_EXECUTABLE 指向本机 Chrome。脚本在回环端口 19400 与 19420 启动临时服务，使用独立 SQLite、临时账号、合成资产和独立 Worker。运行完会停止服务。桌面与手机宽度截图保存到指定目录。若有同环境基线截图，可设置 WORKBENCH_BASELINE 对 welcome 和 login 的桌面与移动快照做像素比较。

## 规模化候选的操作入口

在业务控制台打开处理任务，选取文件后可用的处理方式由服务端按工作区、权限和文件格式返回。内置表单沿用原有字段控件，其他算子提供参数示例及可展开的 JSON Schema。工作流页支持重开已保存版本、版本差异、节点进度和此前的尝试。概览向工作区管理员展示资产逻辑大小、在用 Worker、任务预留的内存与暂存空间，以及当前 UTC 日的推理计量覆盖。

在 Agent 工作台引用表格、输入受支持的清洗要求后，可先试跑前 1,000 行并打开样本质检报告。浏览器刷新后仍可使用保存的计划。确认正式发布后，运行详情展示全量数据质检和产物。样本与正式运行分别保存。

完整浏览器验收同时覆盖普通任务与工作流响应丢失后的重试、参数填写与拒绝、真实 Parquet 胜出记录、质量契约、计划刷新及权限收回。测试使用合成资产，未向外部模型传送数据。

实测快照使用临时账号与合成数据。1440 px 桌面保存了[展开的选择器](releases/scale-rc/after-1440-operation-open.png)及[试跑后的生产计划](releases/scale-rc/after-1440-agent-plan.png)。手机任务表可查看[旧版 390 px](releases/scale-rc/before-390-jobs.png)、[候选 390 px](releases/scale-rc/after-390-job-table.png)及[候选 320 px](releases/scale-rc/after-320-job-table.png)。两种手机宽度实测表格均保持四列，详情入口可通过键盘访问。

## 表单编排

在业务控制台进入工作流，选择已有表格，再用表格清洗模板或逐步添加处理方式。每一步可以选择原始表格或上游步骤的表格产物。选中输入后，清洗字段从预览列中选择。保存版本后使用原来的运行与发布审批。清洗、表格画像、质量流水线、快照及按键去重由现有工作区算子目录提供。

已有复杂版本打开后可查看步骤并直接运行。高级 JSON 可继续编辑多输入、条件、缓存等高级配置。新表单可往返查看 JSON，只有可以无损打开的定义会进入表单。实际 Chrome 验收覆盖 1440 px 和 390 px，表单发布结果用 DuckDB 逐行核对。
