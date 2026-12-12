# 调度器与定时

> 相关文件：`backend/service/scheduler.go`、`backend/service/scheduler_lifecycle.go`、`backend/model/scheduler.go`、`backend/model/instance_info.go`、`backend/model/db.go`、`backend/model/priority_migrated.go`、`backend/app/app.go`（`DomReady`）、`backend/server.go`、`backend/model/settings.go`、`backend/controller/scheduler_ctrl.go`、`backend/service/shortcuts.go`、`backend/platform/process_windows.go`、`backend/platform/process_other.go`、`backend/service/websocket.go`

本文讲「何时触发执行」与「结束后做什么」。单实例的执行机制（状态机、`StartOne`/`stopOne`）见
[instance.md](./instance.md)，本文不重复，只覆盖调度编排层。

## Scheduler 单例

`model.GetScheduler()` 返回全局 `Scheduler`（`model/scheduler.go`）：

```go
type Scheduler struct {
    TaskManagers map[string]*TaskManager  // 每实例一个
    IsRunning    bool                      // 全局调度是否在跑
    CronExpr     string                    // 调度器级 cron（settings.scheduler_cron）
    AutoClose    bool                      // 本次运行是否允许结束后动作
    CloseFunc    func()                    // scheduler_end 触发的动作
    mu           sync.Mutex
}
```

`SyncWithDatabase()` 让 `TaskManagers` 与数据库实例保持一致：新实例建 `TaskManager`（初始 `pending`，队列来自 `GetTaskQueue`），已删除实例移除。`GetScheduler()` 每次调用都会同步。

`AutoClose` 通过 `SetAutoClose` / `CanAutoClose` 在 `s.mu` 内读写，手动入口、启动即运行、cron 和 `TriggerCloseFunc` 共用这条同步路径；结束后动作在锁外执行。

## cron 注册（service.StartScheduler）

桌面 `app.DomReady` 和无头 `backend/server.go` 共用 `service.StartScheduler`，创建**一个** `cron.New()`（本机时区，五段表达式），注册以下任务后 `c.Start()`：

1. **实例级运行 cron**：每个 `Ready` 且 `CronExpr != ""` 的实例注册一个 job，到点经
   `ScheduledRun.Start([]string{name}, ...)` 预约该实例后 `StartOneReserved`，开始新一轮（队列在开始时准备，见
   [队列与新一轮](#队列与新一轮)）。注意：走的是单实例启动，**不**置 `AutoClose`，因此不会触发结束后动作。
2. **启动即运行 / 调度器运行 cron**：
   - `settings.RunOnStartup == true`：置 `AutoClose=true`，`go StartAll()`。
   - `settings.SchedulerCron != ""`：注册 cron job，到点经 `ScheduledRun.Start(readyInstanceNames(), ...)`
     预约当前就绪实例后，在启动回调里置 `AutoClose=true` 并 `StartAllReserved`。
     就绪实例列表在 cron 触发时读取；读取失败则本次跳过。
3. **结束后动作**（见下）。

前两类由 `SchedulerService.AddSchedulerCrons(c, instances, settings.SchedulerCron)`（`backend/service/scheduler.go`）注册，
不依赖 Wails，测试里用同一个 `cron.New()` 驱动它。
服务保存这个 timer 和运行 job 的 ID；全局设置、实例 `General.cron_expr` 或 `General.ready` 保存成功后调用 `ReloadSchedulerCrons`，
从设置与数据库重新注册运行 job，旧规则立即移除，结束后动作的 job 保留。`POST /api/scheduler/cron` 同时保存全局规则并重注册，重启后继续使用保存值。
空规则取消对应运行 job；保存前使用 `cron.ParseStandard` 校验非空规则。
桌面入口注册前有 `time.Sleep(3 * time.Second)`，给前端就绪留时间；无头入口直接注册。结束后动作先接线，再启动 cron 和启动即运行；退出时停止 cron。

## 全部启动：StartAll

`StartAll()`（`scheduler.go`）是调度级执行入口：

1. `scheduler.StartRound(reservation)` 在锁内拒绝已运行的调度器并返回当前 `Round`，广播全局 `running`。手动入口 `StartAll()` 不带预约，
   有定时轮次已预约且尚未启动时整轮被拒绝，不会抢走这些实例。
2. 取所有 `Ready` 实例，按 `Background` 字段分前台/后台两组。`failed` 的实例手动轮次跳过，定时轮次会再试（见下）。
3. **后台组**（`Background=true`）：`runBackgroundTasks` 为每个实例起 goroutine 并发执行，
   信号量限流 `settings.max_bg_concurrent`（0=不限）。每个经 `runWithCheck` 循环等待
   `updating` 解除后调用 `startOne`（单实例执行机制见 [instance.md](./instance.md)）。
4. **前台组**（`Background=false`）：`runForegroundTasks` 顺序执行；
   遇 `updating` 的实例重新排队等待。两组之间并行。
5. 全部完成：汇总 `SchedulerResult` -> `NotificationService` 通知 ->
   `scheduler.FinishRound(round)` 校验归属 -> `TriggerCloseFunc()` -> 广播全局 `pending`；已停止的旧轮次只在全局仍空闲时保留收尾的 `pending` 广播。

> 手动启动（`UpdateSchedulerState("start", "")`）在轮次被接受后置 `AutoClose=false`，
> 所以手动跑完不会触发关机/休眠。只有「启动即运行 / 调度器 cron」自动触发才允许结束后动作。

全局启动、停止和完成回调由 `SchedulerService.roundMu` 串行处理；重复 `PATCH /api/scheduler/state` 启动返回 `StatusBusy`（1007），不新建轮次，也不改结束后动作。前后台执行器及实例开始都校验 `Round`，停止会关闭该轮次的 `Done`，立即唤醒更新等待。停止等待该轮次的执行与清理完成；快速重启先等旧轮次退出，再开始新轮次，旧回调无法修改新轮次状态、通知或触发结束后动作。手动继续的队列和定时轮次的重建规则保持不变。

## 全局快捷键

设置页「调度器」提供两个全局快捷键：启停调度器默认 `F8`，停止当前前台实例默认 `F9`。已有配置保留，空字符串禁用。
`AppSettings.SchedulerShortcut` / `StopForegroundShortcut` 保存为 `settings.yml` 的 `scheduler_shortcut` / `stop_foreground_shortcut`，旧文件缺字段时补写默认值；HTTP 读写字段为 `schedulerShortcut` / `stopForegroundShortcut`。

`App.DomReady` 在 Wails 运行后调用 `service.ReloadGlobalShortcuts`，通过 `application.Get().GlobalShortcut.Register` 注册；回调直接执行后端 `SchedulerService.Toggle` / `StopForeground`，窗口无焦点、隐藏或被全屏任务遮挡时仍可触发。`Toggle` 串行切换并沿用手动启动的 `AutoClose=false` 行为。设置保存后立即注销变化的旧绑定并注册新绑定；清除只注销。操作系统拒绝或两个配置冲突时，设置仍保存，`GET /api/settings` 的只读 `shortcutErrors` 返回对应字段的错误，设置页面标明未生效。

录制输入框获得焦点时，经 Wails `App.SetShortcutRecording(true)` 临时释放两个绑定，保证已注册的按键也能录制；输入框或窗口失焦、Esc 或离开页面时恢复，恢复失败也显示错误。全局快捷键占用其他软件的同一按键。Linux Wayland 通过系统 Portal 对话框确认，最终按键以系统选择为准。

`StopForeground` 查询 `Background=false` 且当前运行的第一个实例，复用 `stopOne` → `Scheduler.CancelTask` → `TaskManager.Cancel`，终止该实例当前命令及其进程树，把当前任务移入终止队列，保留该实例未执行的任务；该实例本轮退出，`runForegroundTasks` 继续后续实例，后台任务和调度器保持运行。没有运行中的前台实例时不做操作；单独手动启动的前台实例也可停止。进程终止和启动共用 `TaskManager.cmdMu`。

独立后端加浏览器没有 Wails，全局快捷键只保存，不注册也不在窗口内触发；界面显示需使用桌面应用。

## 任务进程树

默认跟踪任务进程树，无设置项。界面停止、停止当前前台任务快捷键、实例超时、`StopAll` 和程序正常退出共用 `TaskManager.Cancel`；`StopAll` 也结束单独启动的实例。桌面退出通过 `App.ServiceShutdown`，无头退出通过 `backend/server.go` 调用同一入口。

- Windows：启动前创建 Job Object，只设置 `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`，启动后立刻把进程加入 Job，不挂起启动。取消时关闭 Job 句柄，结束 Job 中的进程；正常完成（含命令自行失败）先清除该标志再关闭句柄，保留任务留下的子进程。Job 创建、配置或进程启动失败时关闭句柄；加入 Job 失败时结束并回收已启动的进程、关闭句柄并报告启动错误。支持 Windows 8 以后的嵌套 Job，不限制任务自己创建的子 Job；启动与加入 Job 之间创建的子进程可能未被跟踪。
- macOS / Linux：启动时 `Setpgid=true`，取消时向 `-pid` 发送 `SIGKILL`，结束同一进程组中的所有进程；正常完成只丢弃进程组跟踪。主动 `setsid` 或切换到另一进程组的子进程继续运行。

任务父进程先退出时，`cmd.Wait` 结束并释放跟踪，即使子进程仍在运行；之后的停止和程序退出只处理当前任务，保留下来的子进程继续运行。Unix 上强制杀死 DaCapo 自身时，正常退出清理无法执行。

## 队列与新一轮

队列只存在于内存（`TaskManager.Queue`）：任务跑完后由 `SwitchRun`/`RemoveRun` 移到终止队列。
一轮结束后队列和结果原地保留，不会立刻重置，也不会自动循环执行；下一轮开始时才按需要准备队列，
所以应用打开后可以反复运行，不需要重启。

每一轮都从 `Scheduler.BeginRound(name, reservation, round)`（`model/scheduler.go`）开始，它在同一步里决定并准备队列、
把实例置为 `running`、清掉上一轮的错误，中间插不进别的启动或重置：

| 启动方式 | 队列 |
| --- | --- |
| 应用打开后的第一轮 | 用启动时 `SyncWithDatabase` 按任务启用状态和优先级建好的队列 |
| 定时轮次（实例 cron、调度器 cron，`reservation != nil`） | 总是按数据库重建：上一轮无论是完成、被手动停止、失败还是被用户改过，都不影响下一轮 |
| 手动启动（主页 / 托盘 / API，`StartOne`、`StartAll`），上一轮正常跑完且之后没人改队列 | 按数据库重建，开始新一轮 |
| 手动启动，其余情况 | 队列原样执行：手动停止后继续跑剩下的任务；失败后重试时只跑还在等待的任务；用户拖动或移动过的队列按用户的安排执行 |

「上一轮正常跑完」记在 `TaskManager.RoundDone`（仅内存）：只有 `startOne` 走到队列末尾时置真，手动停止和失败都不置真。
`UpdateQueue`（只被 `PATCH /api/scheduler/queue` 调用，即用户在主页拖动或移动任务）会清掉它，所以用户在某一轮之后
重新安排的队列，包括主动清空的等待队列，下一次手动启动按安排执行，不会被数据库里的任务覆盖。

重建队列的规则与启动时相同：启用的任务按优先级升序进入等待队列（0 最先，数值越大越靠后）；禁用的任务留在终止队列，不会被重新启用。
重建只改队列和错误状态，不清日志、不改任务配置。数据库读取失败时这一轮不开始，实例保持原状。

失败不会挡住之后的定时执行：失败的实例在下一轮定时开始时重建队列并清除 `failed` 状态，再按启用的任务执行一遍；
失败的状态和错误在那一轮开始之前一直保留。手动重试不重建队列，失败的任务留在终止队列，想让它再跑可以点重置按钮。

### 1.4.0 优先级迁移

`InitDB` 在表结构和实例顺序迁移后调用 `migratePriority`，早于文件监听、HTTP 和调度启动。
`settings.yml` 的内部布尔字段 `priority_migrated` 缺失或为 `false` 时，把数据库 `TaskInfo.Priority`（含软删除记录）及已有实例配置 `_Base.priority` 的旧值 0 到 31 转为 `31 − 旧值`，保持这些任务的原执行顺序；大于 31 的旧值直接转为 0，排在最前面；没有 `_Base.priority` 的配置保持原样。配置优先级解析失败时迁移报错并停止启动，日志包含任务及失败原因，优先级保持原值；迁移后的新优先级允许大于等于 0 的整数。
实例配置通常只存自定义项，内置优先级由数据库注入布局；迁移也兼容保存了 `_Base.priority` 的旧配置。脚本的 `config_path` 符号链接指向 `instances/<name>.json`，自动读到迁移后的值。
成功后写 `priority_migrated: true`，后续启动跳过；全新安装没有旧任务，只写迁移标记。发布版本仍由 CI 决定，开发版本 `0.0.0-dev` 也用同一迁移逻辑。

迁移先把最终值保存在 `instances/.priority-migration`，检查所有目标文件可写并在各自目录暂存完整配置和设置，再原子替换配置、提交数据库事务，最后原子替换设置文件并删除记录。暂存失败时所有优先级保持原值；配置与设置文件不可写时也在修改优先级之前停止。
暂存文件在写入内容前设置为原文件权限，迁移后的实例配置和设置权限保持原值；新设置文件以 `0600` 创建。
中断后重启重放相同最终值，避免二次反转；读取、格式校验或写入失败时停止启动，修复文件或权限后重启继续。

### 手动重置队列

`Scheduler.ResetQueues(names)`（`model/scheduler.go`）在空闲时按上面的规则重建队列，并清空实例的 `failed` 状态和 `LastError`：

- 调度器正在运行，任一目标实例处于 `running` / `updating`，或有定时轮次已预约尚未启动时返回 `model.ErrQueueBusy`，
  什么都不改。先校验全部实例、再加载全部队列、最后才写入，所以一次请求要么全部生效要么全部不变。
- 只改队列和错误状态，不启动或停止任何任务，不触发结束后动作。

| 入口 | 重置范围 | 说明 |
| --- | --- | --- |
| `POST /api/scheduler/queue/reset` | `instance_name` 指定的实例，省略则为全部实例 | 繁忙时返回 409 |
| 主页等待队列标题栏的重置按钮 | 当前实例 | 调用上面的接口，运行或更新中时按钮禁用 |

重置成功后通过 WebSocket 推送每个被重置实例的 `state`（`pending`）和 `queue`。`BroadcastQueue` 通过
`Scheduler.GetTaskQueue` 在 `s.mu` 内定位实例，再与 `SwitchRun`、`RemoveRun`、队列重建及用户调整共用 `TaskManager.queueMu` 取队列快照，因为队列会在任意时刻被轮次开始或重置改写。

> 这里曾先后有过两个未发布的方案：每次定时运行之前无条件重置，以及独立的全局 / 实例「重置队列 Cron」。
>> 两者都已移除。前者让手动安排的队列在定时运行时被覆盖；后者多出一套与运行时间分开的配置，用户要同时维护重置和运行两个时间。
> 现在只保留「新一轮开始前自动准备队列」和手动重置按钮，用户仍然只设置什么时候运行。

### 定时运行入口

定时运行入口是 `service.ScheduledRun`（`backend/service/scheduler.go`），每个 cron job 各持一个：

- `Start(s, names, start)` 先预约 `names`，**预约成功才把预约交给 `start`**。预约失败（调度器或实例仍在运行 / 更新中、
  实例不存在等）时记录原因并跳过本次启动，队列、正在运行的任务和 `AutoClose` 都保持原样，等下一次 cron 再试。
  因此上一轮没跑完时不会叠跑，被跳过的那一轮也不会放开结束后动作。
- `start` 在 `TryLock` 保护下调用：上一次触发还在预约或启动时，新的触发直接跳过，同一个 cron job 不会同时启动两轮。
  实例级入口的 `StartOneReserved` 是同步的，所以该实例上一轮结束前锁一直被持有。
- 调度器 cron 预约的是全部就绪实例，只要其中一个实例仍在运行，整轮都会被跳过，没有「只跑一部分」的选项。

### 启动预约

定时轮次从触发到开始之间不能插进另一轮，也不能被重置，靠的是 `model.Scheduler` 里的短期预约（`Reservation`），
它只在 `s.mu` 内切换状态，不会在任务执行期间持有锁：

- `Scheduler.Reserve(names)` 把这些实例记为 `pending`，同一时刻只允许一个预约。调度器或任一实例正在运行 / 更新时拒绝。
  预约存在期间，手动的 `ResetQueues` 返回 `ErrQueueBusy`，队列不会被改写。
- 每一轮都从 `Scheduler.BeginRound(name, reservation, round)` 开始，它准备队列、把实例置为 `running` 并清掉上一轮的错误。
  实例被别的预约持有时，手动启动（`reservation == nil`）被拒绝；实例正在运行或更新时同样被拒绝。
  定时轮次带上自己的预约开始后，该实例的预约即被消费，全部实例开始后预约消失。
- 实例级入口 `StartOneReserved` 在轮次没能开始时立即 `ReleaseReservation`。
  调度器入口 `StartAllReserved` 的预约持续到整轮结束，因为 `StartAll` 是异步的，后面的实例还没开始。
- `Scheduler.Stop()` 会清掉预约：用户停止调度器后，尚未开始的定时轮次不会再启动。
  手动 `StartAll` 在有预约时整轮被拒绝，因此它不会借轮次结束时的 `Stop()` 误清掉定时轮次的预约。

预约只协调「谁开始这一轮」，不改变任务执行和停止的方式。

## 结束后动作（auto-action）

由 `settings` 的三个字段控制：

| 字段 | 取值 | 含义 |
| --- | --- | --- |
| `auto_action_trigger` | `scheduler_end` / `scheduled` | 动作时机 |
| `auto_action_type` | `close_app` / `hibernate` / `shutdown` / `none` | 动作类型 |
| `auto_action_cron` | cron 表达式 | `scheduled` 模式下到点执行 |

`StartScheduler` 据 `auto_action_type` 选 `closeFunc`（入口提供的关闭函数 / `Hibernate` / `Shutdown`，`none` 则为 nil）；桌面使用 `utils.CloseApp`，无头入口触发正常停机：

- `trigger == "scheduled"` 且 cron 与 closeFunc 都非空：注册 cron job，到点时**若 `AutoClose` 为真**才执行 `closeFunc()`。
- `trigger == "scheduler_end"`：把 `closeFunc` 赋给 `scheduler.CloseFunc`，
  `StartAll` 结束时 `TriggerCloseFunc()` 在 `AutoClose` 为真时调用它。

关键约束：所有自动动作都受 `AutoClose` 门控，而 `AutoClose` 仅在「启动即运行 / 调度器 cron」自动触发时被置真；手动启动和实例级 cron 不置真，故不触发关机类动作。
