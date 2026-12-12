# DaCapo HTTP API

> 相关文件：`backend/router/router.go`、`backend/controller/instance_ctrl.go`、`backend/model/response.go`、`backend/model/scheduler.go`、`backend/controller/openapi.yaml`、`backend/controller/openapi_ctrl.go`、`frontend/vite.config.ts`

DaCapo 后端是 Gin，监听 `:48596`。HTTP 业务接口挂在 `/api` 下，返回 JSON。
AI agent 通过内置 [MCP 服务](./mcp.md) 连接；HTTP 契约保留用于应用前端和接口排查。

开发来源允许 `http://localhost:9245` 与 `http://127.0.0.1:9245`（`wails3 dev` 默认端口），以及无头开发的 `http://localhost:33204` 与 `http://127.0.0.1:33204`，HTTP 与 WebSocket 共用白名单。无头开发时，Vite 将浏览器同源 `/api`（含 WebSocket）代理到后端，保留 Wails 的原有来源。

## 运行时自省

```bash
curl http://127.0.0.1:48596/api/openapi.json   # 完整 OpenAPI 3.0 契约
```

该端点无需鉴权，可拿到路径、请求/响应 schema、鉴权方式与 WebSocket 说明。

## 鉴权

- `settings.yml` 中 `access_token` 为空时无需鉴权；非空时请求需带 `Authorization: Bearer <access_token>`，本地监听也执行此校验。
- `listen_remote` 只控制监听范围；局域网监听必须设置非空令牌。
- WebSocket：浏览器外的客户端无法自定义请求头，令牌通过 `ws://.../api/ws?token=<token>` 传递。

```bash
curl -H "Authorization: Bearer <token>" http://127.0.0.1:48596/api/settings
```

## 通用响应

多数接口返回统一信封 `{code, message, detail}`，`code == 0` 表示成功，非 0 表示业务错误
（`detail` 为具体原因）。`GET /api/settings` 直接返回设置对象，不带信封。

## 常用示例

### 实例

`GET /api/instance/<name>` 成功响应额外返回字符串 `state`，通过 `Scheduler.TaskState` 加锁读取内存中的 `TaskManager.Status`，与 WebSocket 状态同源。可轮询该接口：`pending` 为待运行（正常结束或手动停止后也回到此状态），`running` 为运行中，`updating` 为更新中，`failed` 为任务出错；先观察到 `running`，再等待 `pending` 或 `failed` 判断本轮结束。失败原因读取本地实例日志。列表和错误响应不带 `state`。

```bash
# 列出所有实例
curl http://127.0.0.1:48596/api/instance

# 获取单个实例
curl http://127.0.0.1:48596/api/instance/<name>

# 从本地模板创建
curl -X POST http://127.0.0.1:48596/api/instance/local \
  -H "Content-Type: application/json" \
  -d '{"instance_name":"demo","template_name":"tpl","template_path":"/path/to/tpl"}'

# 修改字段（value 可为 bool/number/string/object/array）
curl -X PATCH http://127.0.0.1:48596/api/instance/<name> \
  -H "Content-Type: application/json" \
  -d '{"menu":"Project","task":"General","group":"_Base","item":"background","value":true}'

# 调整顺序
curl -X PATCH http://127.0.0.1:48596/api/instance/order \
  -H "Content-Type: application/json" \
  -d '{"names":["a","b"]}'
```

### 模板

```bash
curl http://127.0.0.1:48596/api/template
curl -X DELETE http://127.0.0.1:48596/api/template/<name>
```

### 调度器

```bash
# 启动全部（不传 instance）或单个实例
curl -X PATCH http://127.0.0.1:48596/api/scheduler/state \
  -H "Content-Type: application/json" \
  -d '{"type":"start","instance_name":""}'

# 停止
curl -X PATCH http://127.0.0.1:48596/api/scheduler/state \
  -H "Content-Type: application/json" \
  -d '{"type":"stop","instance_name":""}'

# 设置 cron
curl -X POST http://127.0.0.1:48596/api/scheduler/cron \
  -H "Content-Type: application/json" \
  -d '{"cron_expr":"0 9 * * *"}'

# 空闲时按任务的启用状态和优先级重建队列；省略 instance_name 则重建全部实例。
# 调度器或该实例正在运行 / 更新，或定时轮次已预约等待启动时返回 409，队列不变。
# 定时轮次和上一轮已跑完的手动启动会在开始时自行准备队列，这个接口用于空闲时手动重置，见 scheduler.md。
curl -X POST "http://127.0.0.1:48596/api/scheduler/queue/reset?instance_name=demo"
```

### 设置

```bash
curl http://127.0.0.1:48596/api/settings          # 读取
curl -X PATCH http://127.0.0.1:48596/api/settings \
  -H "Content-Type: application/json" \
  -d '{"listenRemote":true,"accessToken":"secret"}'   # 更新（只更新传入字段）
```

注意：开启局域网监听时必须同时传入 `accessToken`，否则后端会拒绝保存。

`closeAction`（`ask` / `background` / `quit`）决定 Windows 上关闭窗口的行为，其他值会被拒绝；
它只影响桌面窗口，通过 API 修改后下一次关闭窗口即生效。

`schedulerShortcut` 默认 `F8`，`stopForegroundShortcut` 默认 `F9`；持久化到 `scheduler_shortcut` / `stop_foreground_shortcut`，空字符串禁用。桌面端保存后立即更新 Wails 全局注册，浏览器端只保存。`shortcutErrors` 为只读的注册错误映射，键名对应两个快捷键字段；注册失败仍保留设置并在界面提示。
它通过窗口内现有按钮启停调度器，输入控件和弹窗内暂停。

### 更新仓库 / 应用更新

```bash
curl http://127.0.0.1:48596/api/updater/<name>         # 触发实例仓库/环境更新
curl -X POST "http://127.0.0.1:48596/api/app/check-update?manual=true"
```

应用内自更新仅支持 Windows，其他平台返回 `501`。在 macOS 上从 GitHub Releases 下载 macOS 包，退出应用后替换整个 `DaCapo.app`。实例仓库更新不受影响。

## WebSocket

连接到 `ws://127.0.0.1:48596/api/ws`（局域网模式加 `?token=<token>`）。握手后立即收到初始快照：
每个实例的 `queue` 与 `state`，以及调度器整体 `state`（`instance_name` 为空）。

推送消息类型（`type` 字段）：

| type | 结构 | 说明 |
| --- | --- | --- |
| `queue` | `RspTaskQueue` | 实例任务队列（running/waiting/stopped） |
| `state` | `RspSchedulerState` | 实例或调度器状态（pending/running/updating/failed） |
| `log` | `RspLogMessage` | 实例执行日志（逐行） |
| `file_change` | `RspFileChange` | 配置文件变更 |
| `update_*` / `*restart*` / `*upgrade*` | `RspUpdateMessage` | 应用自更新相关消息 |
| `instances_changed` | - | 实例集合变化（API 创建/删除实例后广播），客户端应重载实例列表 |

完整 schema 见 `/api/openapi.json` 或 `backend/controller/openapi.yaml`。
