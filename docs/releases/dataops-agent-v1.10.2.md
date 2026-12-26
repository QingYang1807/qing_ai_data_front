## 修复 DataOps 别名登录和工具访问

从 [dataops.qingyang.ai](https://dataops.qingyang.ai) 打开首页、工作台、登录页、欢迎页或视频字幕页时，浏览器会先跳转到 [data.qingyang.ai](https://data.qingyang.ai/dashboard)。登录和后续操作都在原有主域完成，避免别名的请求因来源不匹配而失败。

页面跳转使用 HTTP 307，保留链接查询参数。已有主域会话可以继续使用。主域的登录流程、工作台布局和工具行为保持原样。API 与静态文件不做跨域跳转，后端、数据库和 DNS 无需改动。
