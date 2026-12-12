# DaCapo MCP

> 相关文件：`backend/controller/mcp.go`、`backend/model/request.go`、`backend/router/router.go`、`backend/service/instance.go`、`backend/service/settings.go`、`main.go`、`backend/server.go`、`frontend/src/components/settings/OtherPanes.tsx`、`frontend/src/lib/i18n.ts`、`go.mod`

AI agent 通过内置 MCP 操作 DaCapo。服务器名称为 `dacapo`，地址为 `http://127.0.0.1:48596/mcp`，传输方式为 Streamable HTTP，使用官方 `github.com/modelcontextprotocol/go-sdk v1.9.1`。

桌面和无头入口共用 `router.SetupRouter()`，路由用 `gin.WrapH(controller.NewMCPHandler())` 注册官方 HTTP handler。工具直接复用服务和模型；实例配置修改、设置查询与修改也供 HTTP controller 调用，创建和删除仍广播 `instances_changed`。

`/mcp` 和 `/api` 共用 `authMiddleware(settings.AccessToken)`。`access_token` 为空时本机直接连接；非空时发送 `Authorization: Bearer <access_token>`。监听范围和令牌在路由启动时读取，修改后重启 DaCapo 生效。保留 SDK 默认的 localhost DNS rebinding 保护和 Gin 来源白名单。

## 工具

| 工具 | 后端功能 |
| --- | --- |
| `list_instances` | `InstanceService.GetAllInstances` |
| `get_instance` | `InstanceService.GetSingleInstance` + `Scheduler.TaskState`，含布局、就绪状态、模板错误和运行状态 |
| `create_local_instance` | `InstanceService.CreateFromLocal` |
| `create_template_instance` | `InstanceService.CreateFromTemplate` |
| `create_remote_instance` | `InstanceService.CreateFromRemote` |
| `update_instance` | `InstanceService.UpdateConfig`，复用 `UpdateInstance` / `InstanceConf.SetValue` 和配置软链接处理 |
| `delete_instance` | `InstanceService.DeleteInstance` |
| `reorder_instances` | `InstanceService.UpdateOrder` |
| `list_templates` | `model.GetAllTplNames` |
| `delete_template` | `model.DeleteTplInfoByName` |
| `start_scheduler` / `stop_scheduler` | `SchedulerService.UpdateSchedulerState`；省略 `instance_name` 操作全局调度器 |
| `get_task_queue` | `Scheduler.GetTaskQueue` / `GetTaskQueues` 返回锁内快照；HTTP 同源数据经 WebSocket 推送 |
| `update_task_queue` | `SchedulerService.UpdateTaskQueue` |
| `reset_task_queue` | `SchedulerService.ResetQueues`；省略 `instance_name` 重置全部，繁忙时拒绝 |
| `set_scheduler_cron` | `SchedulerService.SetSchedulerCron`；空字符串禁用 |
| `get_settings` / `update_settings` | `service.GetSettings` / `UpdateSettings`，保留 cron、快捷键和通知重载 |
| `update_instance_repo` | `InstanceUpdaterService.UpdateRepo` |

工具参数使用现有请求模型，SDK 生成并校验 JSON Schema，随后复用 Gin 的 binding 校验。可选请求字段使用 `omitempty`，保持 HTTP 解码语义；业务失败作为 MCP tool error 返回。

`update_instance.value` 保持任意 JSON 类型；字段描述让 SDK 输出对象形式的 schema，避免空 schema 被序列化为 `true` 后，官方 TypeScript SDK 的工具列表解析失败。

## 设置页连接

设置 → 通用 →「连接 AI agent」复用 `Group`、`SRow`、`Button`。「复制提示词」通过浏览器剪贴板复制当前语言文字；原生 `details` 显示名称和地址，支持键盘操作。提示词说明服务连接、列出工具、查询运行状态以及日志路径；已配置令牌时提示安全提供 Authorization，不插入令牌明文。

应用日志在后端启动目录的 `logs/dacapo.log`，实例执行日志在 `logs/<instance_name>/<YYYY-MM-DD>.log`。实例脚本日志目录来自 `get_instance` 布局的 `Project/General/_Base/log_path`。先观察 `running`，再等待 `pending` 或 `failed` 判断本轮结束；`pending` 也可能是手动停止，结果结合日志确认。

脚本适配继续使用 `.agents/skills/dacapo-adapter`。
