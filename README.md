# 清扬 DataOps 工作台

网站入口为 `/dashboard`，登录地址为 `/login`。具有 Agent、资产库与处理任务权限的用户默认进入[数据加工厂](docs/data-factory.md)。支持自然语言委托、固定流程、知识检索、训练与评测数据交付、应用授权。旧版对话助手和业务控制台的链接仍可用。

[从第一份文件开始](docs/studio.md)涵盖清洗下载、自动化和跨应用协作。新首页的委托、追问和运行结果写入数据库，刷新可恢复。原有对话助手仍按页面会话运行，刷新会开始新对话。

## 租户与权限

侧栏可切换租户和工作区。租户管理员在「租户管理」创建或添加账号、调整租户角色、设置租户菜单和成员菜单，并查看审计。成员加入租户后，需要获得工作区角色才能访问其中的数据。

页面使用服务端返回的有效菜单。直接打开尚未开通的页面会显示访问受限提示。租户管理员可以随时打开租户管理页面重新开通菜单。

## 运行

需要 Node.js 22 或更高版本。先按后端仓库 `platform/README.md` 启动 API 和 Worker，再运行：

```bash
npm ci
DATAOPS_BACKEND_URL=http://127.0.0.1:9200 npm run dev
```

使用 `http://localhost:5000`。后端 `DATAOPS_ORIGIN` 需与浏览器地址一致。生产构建时也需设置 `DATAOPS_BACKEND_URL`，除非由入口代理直接转发 `/api/dataops/`。

```bash
npm run check
DATAOPS_BACKEND_URL=http://127.0.0.1:9200 npm run build
```

Next.js 从仓库根目录的 `app/` 加载上线页面。历史设计和示例位于 `src/app/`，完整旧版依赖及启动方式可从 `snapshot-2026-12-01` 恢复。

## Vercel 前端与 VPS 后端

`data.qingyang.ai` 继续绑定原 Vercel 项目。Vercel 的 `/api/dataops/` 路由转发至 `https://api.qingyang.ai/api/dataops/`，并从仅限生产环境的 `DATAOPS_ORIGIN_SECRET` 添加内部请求头。变量值与 VPS 生产实例一致。Vercel 配置完成后重新部署，使路由读取该变量。生产访客的会话 Cookie 仍由 `data.qingyang.ai` 接收，API 响应不缓存。

本机预览和 VPS 验收镜像继续通过 `DATAOPS_BACKEND_URL` 使用内部地址。Vercel 项目由 `vercel.json` 处理外部 API 转发。

## 视频字幕

[打开视频字幕](https://data.qingyang.ai/subtitles)可在浏览器本地识别、校对并压制视频。工作台「全部工具」、视频文件详情和转写任务的 SRT 结果也有入口。直接选择电脑上的视频不需要登录，工作区文件仍需相应读取权限。

首次运行 `npm run dev` 或 `npm run build` 会准备约 100 MB 的模型和运行时到 `public/models`。构建脚本校验固定版本的 SHA-256，可复用已校验文件。使用 Next standalone 时同时复制 `public` 与 `.next/static`，见 Dockerfile。

### 验证视频字幕

进入前端目录执行 `npm test`。画布像素测试需要 Chrome，可用 `CHROME_BIN` 指定路径。以下测试使用合成素材，需准备 Python Playwright、桌面 Chrome、FFmpeg 和 ffprobe。语音合成使用 macOS 的 Samantha 和 Tingting 声音。将示例端口替换为实际站点端口。

```bash
python3 scripts/check-subtitle-studio.py http://localhost:5000 /tmp/subtitle-check
python3 scripts/check-subtitle-recognition.py http://localhost:5000
python3 scripts/check-subtitle-encode.py
python3 scripts/check-subtitle-encode.py --long
```

已发布版本和验证范围见[视频字幕发布说明](docs/releases/dataops-agent-v1.3.0.md)。
