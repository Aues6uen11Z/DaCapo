# Linux 无头开发

> 相关文件：`backend/server.go`、`backend/service/scheduler_lifecycle.go`、`backend/app/app.go`、`frontend/vite.config.ts`、`frontend/src/lib/backend.ts`、`frontend/src/lib/i18n.ts`

使用独立 Gin 后端与 Vite，可在没有桌面、GTK 或 WebKit 的 Linux 环境开发业务。数据库、实例、设置和日志均以启动后端时的工作目录为准；在独立工作区启动可保留其他目录的运行数据。

```bash
# 项目根目录；Go 会按 go.mod 自动使用 1.26.0。
CGO_ENABLED=0 go run -tags purego -buildvcs=false backend/server.go

# 另一个终端
cd frontend
npm ci
npm run dev
```

浏览器打开 `http://127.0.0.1:33204`（`localhost` 也可用）。Vite 固定绑定 IPv4 回环，浏览器的 HTTP `/api` 与 WebSocket `/api/ws` 均通过代理到 `127.0.0.1:48596`；远程开发将 Vite 转发到本机同一个 `33204` 端口。WS 的 CORS 白名单仅增加固定开发地址 `http://127.0.0.1:33204`。桌面 Wails 保留原有直接连接方式。URL 加 `?demo` 明确使用 mock；后端不可达时浏览器仍沿用演示回退，界面显示演示模式。

`settings.yml` 的 `access_token` 非空时，启动 Vite 前在未提交的 `frontend/.env.local` 配置 `VITE_DACAPO_ACCESS_TOKEN`，值与后端一致。该值会进入浏览器，只用于本地受控开发，不要把带令牌的前端构建公开发布。HTTP 使用 `Authorization: Bearer`，WebSocket 使用 `?token=`。开启局域网监听仍需非空令牌，鉴权与 CORS 校验不变。

浏览器可录制、修改、清除并保存调度器启停和停止当前前台任务的快捷键；独立后端没有 Wails，不注册全局快捷键，浏览器内也不触发这两个操作。

两个入口复用 `service.StartScheduler` 注册实例与全局 cron、结束后动作和启动即运行；Wails 仍等待前端三秒，无头入口直接启动。`close_app` 在无头入口请求正常停机，`SIGINT` / `SIGTERM` 停止 cron 与任务、关闭 HTTP、文件监听、日志和数据库。独立入口的系统开机自启仍沿用 Linux 的空实现。

两个入口也通过 `router.SetupRouter()` 注册 `http://127.0.0.1:48596/mcp`。用支持 Streamable HTTP 的真实 MCP 客户端直接连接该地址；设置页「通用 → 连接 AI agent」可复制连接提示词。MCP 复用现有令牌校验，非空 `access_token` 需要 `Authorization: Bearer`；修改令牌后重启后端。工具和日志路径见 [mcp.md](./mcp.md)。

没有 `wails3` 时，构建前端后可交叉编译桌面入口：

```bash
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -tags production,purego -buildvcs=false -trimpath -ldflags='-w -s -H windowsgui' -o build/bin/DaCapo.exe .
```

普通浏览器无法选取后端机器的原生路径，目录/文件按钮改用输入后端绝对路径；日志目录按钮提供路径供复制。版本显示 `0.0.0-dev`，外部链接用浏览器打开。窗口关闭、最小化和最大化不调用原生绑定，macOS 红绿灯坐标返回空值；Windows 关闭询问只由 Wails 事件触发。

Linux 桌面构建另需 GTK4 与 WebKitGTK 6.0；无头验证不能替代 Windows 10 的关闭窗口、掉帧和 Windows x64 产物实机验证。`AutoClose` 与任务命令的启动、取消、清理均已通过锁同步。
