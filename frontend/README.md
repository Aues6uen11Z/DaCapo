# DaCapo 前端

使用 Node.js 20.19+ 或 22.12+（Node 20/22）。从本目录运行：

```sh
npm ci
npm run dev
```

开发地址为 `http://localhost:33204/`，与 Go 的 CORS 白名单一致；`/api` 代理到 `http://127.0.0.1:48596`。
桌面联调从仓库根目录运行 `wails3 dev`（它会通过 `WAILS_VITE_PORT` 指定端口）；
浏览器访问 `http://localhost:33204/?demo` 可预览界面，不会访问 DaCapo 后端。

```sh
npm run build
npm run typecheck
```

Vite 输出的 `dist/index.html` 由 Wails 嵌入。接口与功能对照见[前端概览](../docs/dev/frontend/overview.md)。
