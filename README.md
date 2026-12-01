# 青扬 DataOps 工作台

网站入口为 `/dashboard`，登录地址为 `/login`。工作台使用蓝白卡片、左侧导航和现有的中文命名。文件上传、处理状态、数据集和审计记录均读取同源 DataOps API。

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
