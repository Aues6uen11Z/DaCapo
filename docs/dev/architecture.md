# 架构概览

> 相关文件：`main.go`、`backend/router/router.go`、`backend/service/service_manager.go`、`backend/service/websocket.go`、`backend/utils/ws_manager.go`、`backend/app/app.go`、`backend/platform/`

## 技术栈

| 层 | 技术 |
| --- | --- |
| 桌面框架 | Wails v2（Go 后端 + 内嵌 web 前端） |
| 后端语言 | Go 1.23 |
| Web 框架 | Gin，监听 `:48596` |
| 数据库 | SQLite，经 `gormlite` + GORM |
| 定时任务 | `robfig/cron/v3` |
| WebSocket | `gorilla/websocket` |
| 自更新 | `fynelabs/selfupdate` |
| 前端 | React 19 + TypeScript + Vite 7 + Tailwind CSS v4 |
| 状态管理 | Zustand |

## 平台构建

- 在对应平台准备 [Wails v2 构建依赖](https://wails.io/docs/gettingstarted/installation/)，从仓库根目录运行 `wails build`。Linux 使用 GTK 3 和 WebKitGTK 4.0；只有 WebKitGTK 4.1 时使用 `wails build -tags webkit2_41`。macOS 需要 Xcode 命令行工具；Windows 运行时使用 WebView2。
- 无系统 WebView 开发库时，可用 `go build ./backend/...` 单独检查后端；先生成 `frontend/dist`，再用 `go build -tags bindings ./...` 检查包含 Wails 入口的 Go 代码。`bindings` 构建用于 Wails 生成绑定，不能启动桌面窗口。
- Windows 启动时唤醒屏幕；Linux/macOS 将该调用留空。打开日志路径分别使用 `explorer.exe`、`xdg-open`、`open`。

## 进程结构

`main.go` 做三件事，顺序固定：

1. `model.InitDB()` — 初始化 SQLite/GORM。
2. `router.SetupRouter()` — 启动 Gin 服务（`go r.Run(":48596")`，后台 goroutine）。
3. `wails.Run(...)` — 阻塞，创建桌面窗口并内嵌 `frontend/dist`。

前端同时通过两条通道与后端通信：

- **HTTP**：Fetch 请求 `http://localhost:48596/api/*`（见 `frontend/src/lib/backend.ts`）。
- **WebSocket**：连接 `ws://localhost:48596/api/ws`，接收实时状态/队列/日志推送。

> Wails 绑定用于版本查询、原生文件和目录选择、打开日志目录；外链使用 Wails Runtime。

## 后端分层

```
controller/  HTTP 处理器，薄层，解析请求并调用 service
service/     业务逻辑
model/       GORM 模型 + 数据库访问；全局 scheduler 单例
router/      路由注册 + Gin 中间件（CORS、日志、recovery）
app/         Wails 绑定与生命周期回调（Startup/DomReady/Shutdown）
platform/    操作系统适配（子进程、唤醒、文件管理器、电源动作）；仅依赖 Go 标准库
utils/       日志(zap)、WSManager、symlink 等共享工具
```

请求链路：`HTTP 请求 → router → controller → service → model`，结果原路返回；
副作用（状态变化、日志）通过 WebSocket 异步推给前端。

`app` 负责 Wails 生命周期、退出应用和日志路径选择；`app` 与 `service` 调用 `platform`，
`platform` 不接触 Wails、业务状态或 HTTP。`service` 决定更新与外部工具的分发策略；
`controller` 只解析 HTTP/WebSocket 并转发给服务。

## 服务层与依赖注入

`service.ServiceManager` 是单例（`service.GetServiceManager()`），
在 `init()` 中按依赖顺序构造各服务：

```
WebSocketService          （无依赖，最先建）
  └─ NotificationService  （可选，需 settings.ServerChanSendKey）
       └─ SchedulerService  （依赖 ws + notification）
InstanceService           （无依赖）
InstanceUpdaterService    （依赖 scheduler + ws）
AppUpdaterService         （依赖 ws；Wails 启动时传入当前版本）
```

controller 通过 `controller.Services`（即该单例）或直接 `service.GetServiceManager()`
获取服务。`ReloadNotificationService()` 在设置变更后重建通知服务并回填给 scheduler。

> 关键点：服务在启动时一次性注入。若新增需要通知/WS 的服务，
> 在 `ServiceManager.init()` 里加依赖并暴露 getter。

## 路由总览

所有业务路由挂在 `/api` 下（`backend/router/router.go`）：

| 分组 | 示例 | 说明 |
| --- | --- | --- |
| `/api/instance` | `GET/PATCH/DELETE /:name`、`POST /local|template|remote` | 实例 CRUD 与创建来源 |
| `/api/template` | `GET`、`DELETE /:name` | 模板读取/删除 |
| `/api/scheduler` | `PATCH /queue`、`PATCH /state`、`POST /cron` | 任务队列、启停、调度 cron |
| `/api/updater/:name` | `GET` | 触发实例仓库更新 |
| `/api/settings` | `GET`、`PATCH` | 全局设置 |
| `/api/app/check-update` | `POST` | 应用自更新检查 |
| `/api/ws` | `GET`（升级） | WebSocket 入口 |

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

前端收到后更新 Zustand store，由 React 刷新界面；`ws.onclose` 后 5 秒重连并保留已注册的回调。
