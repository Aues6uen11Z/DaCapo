# 实例生命周期

> 相关文件：`backend/service/scheduler.go`、`backend/model/scheduler.go`、`backend/model/instance_info.go`、`backend/model/response.go`、`backend/service/instance.go`、`backend/controller/instance_ctrl.go`、`frontend/src/components/settings/InstancesPane.tsx`

## 状态机

实例状态是字符串常量（`backend/model/scheduler.go`）：

| 状态 | 含义 |
| --- | --- |
| `pending` | 空闲，可启动 |
| `running` | 正在执行任务 |
| `updating` | 仓库/环境更新中，禁止启动 |
| `failed` | 上次执行出错，需手动重启 |

注意：`ready` 不是状态，而是 `InstanceInfo.Ready` 布尔字段（实例是否配置完成、可参与调度）。
实例 `General.ready` 保存成功后重载定时规则：启用时注册已保存的 `cron_expr`，禁用时移除对应运行 job。
`waiting` 也不是状态，而是 `TaskQueue.Waiting` 任务列表。

状态流转：

```
pending --StartOne--> running --正常结束--> pending
running --出错--> failed
failed  --手动启动--> running   (startOne 允许重启 failed 实例)
任意    --触发更新--> updating --更新完成--> pending/failed
任意    --手动停止--> pending
```

## 运行时结构

每个实例有一个 `TaskManager`（`model/scheduler.go`），由全局 `Scheduler.TaskManagers` map 持有：

```go
type TaskManager struct {
    InstanceName string
    Status       string          // pending/running/updating/failed
    Queue        TaskQueue       // Running + Waiting[] + Stopped[]
    Cmd          *exec.Cmd       // 当前子进程，用于手动 kill
    ManualStop   bool            // 手动停止标记
    LastError    string          // 失败原因，用于通知和重启校验
}
```

`TaskManager.queueMu` 保护队列切换、移除、读取快照及用户调整；`Scheduler.mu` 保护实例状态、启动和删除。

`Scheduler`（单例，`model.GetScheduler()`）还有 `IsRunning`、`CronExpr`、`AutoClose`、`CloseFunc`。
`SyncWithDatabase()` 会让 `TaskManagers` 与数据库中的实例保持一致（新增/移除）。

`GET /api/instance/:instance_name` 成功响应的 `state` 通过 `Scheduler.TaskState` 在 `Scheduler.mu` 内读取 `TaskManager.Status`，与 WebSocket 状态同源；正常结束和手动停止返回 `pending`，任务出错返回 `failed`。列表和错误响应不带该字段，失败原因读取本地实例日志。

## 启动单个实例：StartOne

`SchedulerService.StartOne(name)` -> `startOne(name)`（`scheduler.go`）：

1. `validateTaskManager(name, allowFailed=true)` - 失败实例也允许重启。
2. `Scheduler.BeginRound` 在实例锁内检查运行 / 更新 / 预约状态、准备队列并置 `running`，全局调度还校验轮次归属。
3. 清空 `LastError`，广播状态与队列。
4. 循环 `tm.SwitchRun()` 从 `Waiting` 取下一个任务：
   - 任务命令若以 `py ` 开头，替换为虚拟环境的 python（`utils.GetVenvPython`）。
   - `runCommand(ctx, tm, cmd, workDir)` 执行，stdout/stderr 流式处理后广播为 `log`。
   - 出错 -> `stopOne(name, err)` 置 `failed`，存 `LastError`，广播错误日志，返回。
   - 手动停止（`ErrManualStop`）-> 直接返回，不改状态（停止状态由 stopOne 的手动分支处理）。
5. 队列清空后置 `pending`。

任务 stdout/stderr 按行读取、广播并写入实例日志；EOF 同时返回的非空末段也会处理，命令最后一行无需换行。输出读取完成后再调用 `cmd.Wait()`，避免快速退出时管道提前关闭。

## 停止：两条路径

- **手动停止**：`UpdateSchedulerState("stop", name)` -> `stopOne(name, nil)`（err 为 nil）。
  `CancelTask` 终止任务进程树并置 `ManualStop=true`，状态置 `pending`，`RemoveRun` 把当前任务移入 `Stopped`。
- **任务失败**：`startOne` 内 `failWithError` -> `stopOne(name, err)`（err 非 nil）。
  状态置 `failed`，记录 `LastError`，广播日志。

`TaskManager.cmdMu` 同步 `Cancel`、`StartCommand` 与 `CommandFinished`：进程启动、创建平台跟踪资源和写入 `Cmd` 在同一把锁下完成，启动前收到停止则不再启动；结束后释放跟踪资源、清空 `Cmd` 并消费 `ManualStop`，新一轮开始时也清掉旧标记，避免影响后续任务的真实错误。`CommandContext.Cancel` 同样调用 `TaskManager.Cancel`，超时结束整个进程树，返回原来的实例超时错误。平台实现与边界见 [任务进程树](./scheduler.md#任务进程树)。

## 实例超时

实例通用设置 `Project.General._Base.instance_timeout` 为非负整数分钟数，默认 0 不限制。`startOne` 在实例真正开始执行任务前读取一次 `InstanceTimeout`，创建实例共用的 `context.WithTimeout`；排队等待、更新等待及后台并发限流等待不计时，前台与后台实例各自独立计时。所有任务的 `exec.CommandContext` 共用该截止时间，修改从下次实例运行生效。

到期后结束当前进程并返回 `instance timed out after N minutes`，复用任务失败路径：实例置 `failed`、记录 `LastError`、写入并广播错误日志，当前任务移入 `Stopped`，剩余任务留在 `Waiting`，本轮该实例停止。每次取下一个任务前也检查截止时间，避免超时后启动剩余任务。手动停止仍优先返回 `ErrManualStop`；本轮结束释放定时器。更新流程的 `RunCommand` 沿用无超时执行，实例超时不限制环境安装。

## 全部启动：StartAll

调度级编排（前后台分组、并发限流、结束后动作）见 [scheduler.md](./scheduler.md)。
单实例执行机制（上文 StartOne/stopOne）本文已覆盖，二者不重复。

## 删除实例

`InstanceService.DeleteInstance` 委托 `Scheduler.DeleteInstance`，在与 `BeginRound`、`BeginUpdate` 相同的 `s.mu` 内检查并删除数据库记录、配置及任务管理器。运行 / 更新中的实例返回 `StatusBusy`（1007）和实际状态，删除前后的间隙无法插入启动。设置页 `InstancesPane` 同时禁用删除按钮和已打开确认框里的确认按钮；停止后可以正常删除。`stopOne` 通过 `Scheduler.StopTask` 原子更新状态和队列，实例已移除时直接结束，避免空指针。
