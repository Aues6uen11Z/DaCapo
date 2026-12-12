# 架构概览

> 相关文件：`main.go`、`backend/server.go`、`backend/router/router.go`、`backend/service/service_manager.go`、`backend/service/scheduler.go`、`backend/service/scheduler_lifecycle.go`、`backend/service/websocket.go`、`backend/utils/ws_manager.go`、`backend/app/app.go`、`backend/app/close.go`

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面框架 | Wails v3.1（Go 后端 + 内嵌 web 前端） |
| 后端语言 | Go 1.26 |
| Web 框架 | Gin，监听 `:48596` |
| 数据库 | SQLite，经 `gormlite` + GORM |
| 定时任务 | `robfig/cron/v3` |
| WebSocket | `gorilla/websocket` |
| MCP | 官方 `modelcontextprotocol/go-sdk v1.9.1`，Streamable HTTP |
| 自更新 | `fynelabs/selfupdate` |
| 前端 | React 19 + TypeScript + Vite + Tailwind CSS |
| 状态管理 | Zustand |

## 进程结构

`main.go` 做三件事，顺序固定：

1. `model.InitDB()` — 初始化 SQLite/GORM。
2. `router.SetupRouter()` — 启动 Gin 服务（`go r.Run(":48596")`，后台 goroutine）。
3. `application.New(...).Run()` — 创建主窗口、托盘并阻塞运行，内嵌 `frontend/dist`。

系统托盘只保留启动调度器、停止调度器和退出。`SchedulerService` 在全局调度器状态变化时通知
`main.go`，同步启动/停止菜单项的可用状态，避免运行态重复启动或停止态无效停止。

关闭窗口的行为由 `main.go` 的 `Common.WindowClosing` 钩子统一处理，自绘关闭按钮、Alt+F4 和任务栏关闭都走这里：

- macOS / Linux：隐藏到托盘，调度和任务继续运行，不询问。
- Windows：按 `settings.yml` 的 `close_action` 执行。`background` 隐藏到托盘，`quit` 调用
  `App.Quit()` 走 Wails 正常停机（`ServiceShutdown` 停止调度器、文件监听并关闭数据库）；
  `ask`（默认，旧配置缺少该键时也是它）向前端发 `close:ask` 事件弹窗询问，前端保存选择后调用
  `App.ResolveClose` 执行。同一时刻只保留一个弹窗，前端 10 秒内未响应则允许下一次关闭重新询问。
- 托盘菜单的「退出」在所有平台都直接退出。

前端同时通过两条通道与后端通信：

- **HTTP**：`fetch` 请求 `http://localhost:48596/api/*`（见 `frontend/src/lib/backend.ts`）。
- **WebSocket**：连接 `ws://localhost:48596/api/ws`，接收实时状态/队列/日志推送。

普通浏览器通过 Vite 的同源 `/api` 与 `/api/ws` 代理访问独立 `backend/server.go` 后端。
两个入口共用 `service.StartScheduler`；无头入口处理 `SIGINT` / `SIGTERM` 并释放 cron、任务、文件监听和数据库，见 [Linux 无头开发](./linux-headless.md)。

> 注意：Wails 绑定（`backend/app`）目前主要用于版本查询、读取访问令牌和原生对话框，
> 业务交互基本走 Gin HTTP + WS，而非 Wails 的方法绑定。
>
> CORS：Windows webview 的来源是 `http://wails.localhost`，macOS / Linux 是自定义 scheme
> `wails://localhost`；后者只能通过 gin-cors 的 `AllowOriginFunc` 放行（见 `router.go`），
> 否则内嵌界面的请求会被 403 拒绝。

## 后端分层

```
controller/  HTTP 处理器，薄层，解析请求并调用 service
service/     业务逻辑
model/       GORM 模型 + 数据库访问；全局 scheduler 单例
router/      路由注册 + Gin 中间件（CORS、日志、recovery）
app/         Wails ServiceStartup/ServiceShutdown、DomReady 与原生绑定
utils/       日志(zap)、WSManager、版本、自更新、symlink 等工具
```

请求链路：`HTTP 请求 → router → controller → service → model`，结果原路返回；
副作用（状态变化、日志）通过 WebSocket 异步推给前端。

## 服务层与依赖注入

`service.ServiceManager` 是单例（`service.GetServiceManager()`），
在 `init()` 中按依赖顺序构造各服务：

```
WebSocketService          （无依赖，最先建）
  └─ NotificationService  （可选，需 settings.ServerChanSendKey）
       └─ SchedulerService  （依赖 ws + notification）
InstanceService           （无依赖）
InstanceUpdaterService    （依赖 scheduler + ws）
```

controller 通过 `controller.Services`（即该单例）或直接 `service.GetServiceManager()`
获取服务。`ReloadNotificationService()` 在设置变更后重建通知服务并回填给 scheduler。

> 关键点：服务在启动时一次性注入。若新增需要通知/WS 的服务，
> 在 `ServiceManager.init()` 里加依赖并暴露 getter。

## 路由总览

HTTP 业务路由挂在 `/api` 下；AI agent 连接同一端口的 `/mcp`，复用同一个访问令牌校验和业务服务（见 [mcp.md](./mcp.md)）。桌面和无头入口均在 `SetupRouter` 注册。

| 分组 | 示例 | 说明 |
| --- | --- | --- |
| `/api/instance` | `GET/PATCH/DELETE /:name`、`POST /local|template|remote` | 实例 CRUD 与创建来源 |
| `/api/template` | `GET`、`DELETE /:name` | 模板读取/删除 |
| `/api/scheduler` | `PATCH /queue`、`PATCH /state`、`POST /cron` | 任务队列、启停、调度 cron |
| `/api/updater/:name` | `GET` | 触发实例仓库更新 |
| `/api/settings` | `GET`、`PATCH` | 全局设置 |
| `/api/app/check-update` | `POST` | 应用自更新检查 |
| `/api/ws` | `GET`（升级） | WebSocket 入口 |
| `/api/openapi.json` | `GET` | OpenAPI 契约（放在鉴权组外，用于接口排查） |
| `/mcp` | Streamable HTTP | MCP 工具入口 |

## WebSocket 实时通信

- 连接：前端 `new WebSocket("ws://localhost:48596/api/ws")`；
  后端 `WebSocketService.HandleConnection` 把连接注册进 `utils.WSManager`（单例）。
- 广播：service 调 `wsService.BroadcastState/Queue/Log` → `WSManager.BroadcastJSON` → 遍历所有连接 `WriteJSON`。
- 消息 `type` 字段取值：

| `type` | 含义 | 触发方 |
| --- | --- | --- |
| `state` | 实例状态或全局调度器状态 | `BroadcastState(name, status)`；`name` 为空表示全局 |
| `queue` | 实例任务队列（Running/Waiting/Stopped） | `BroadcastQueue(name)` |
| `log` | 任务执行日志行 | `BroadcastLog(name, content)`（同时落盘） |
| `instances_changed` | 实例集合变化，客户端应重载实例列表 | `broadcastInstancesChanged()`（实例创建/删除成功后） |

前端收到后更新 Zustand store，由 React 订阅刷新界面；`ws.onclose` 后 5 秒重连并保留已注册的回调。\n前端 Wails binding 由 `wails3 generate bindings` 输出到 `frontend/bindings/`，窗口运行时使用 `@wailsio/runtime`。
