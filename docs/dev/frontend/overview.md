# 前端概览

> 相关文件：`frontend/src/lib/backend.ts`、`frontend/src/lib/mock.ts`、`frontend/src/store/app.ts`、`frontend/src/App.tsx`、`frontend/src/components/`、`frontend/src/index.css`、`frontend/src/lib/types.ts`、`frontend/src/lib/i18n.ts`、`frontend/src/lib/shortcut.ts`、`frontend/vite.config.ts`、`frontend/src/components/settings/InstancesPane.tsx`

React 19 + TypeScript + Vite + Tailwind CSS 的单页应用，构建产物由 `vite-plugin-singlefile` 打成单个 `index.html`，内嵌进 Wails 桌面窗口。
`ConfigView` 优先级控件接受大于等于 0 的整数，沿用 `Stepper` 的 JavaScript 安全整数边界；无效输入失焦后恢复原值，提示为「大于等于 0 的整数，越小排序越靠前」。演示后端也按数字升序排队，样例优先级已转换以保留原演示顺序。
实例通用设置显示「超时时间」，`timeout` 类型复用 `Stepper` 并拒绝负数、小数；保存走现有实例更新接口，刷新从数据库读回。0 表示不限制，演示布局也默认 0；中文与英文说明均标明分钟单位、整个实例计时和修改从下次实例运行生效。
窗口顶部由 `components/TitleBar.tsx` 的 `WindowChrome` 按平台渲染。macOS 保留左上角的原生红黄绿按钮，不再单独绘制标题或背景；内容区顶部留一条透明的拖拽区，实例名显示在侧栏。侧栏通过 `App.TrafficLightRect` 获取按钮下沿，让实例列表从原生按钮下方开始。Windows 使用 20px 高的透明顶部拖拽区，侧栏固定预留同样的高度，实例列表在其下方滚动。不重复显示实例名，右上角的最小化 / 最大化 / 关闭按钮保留 24px 高的点击区域。Linux 保留原有自绘标题栏及右侧窗口按钮。

## 目录结构

```
src/
  components/        TitleBar（自绘标题栏）、Rail（左侧导航）、InstanceView、HomeView、
                     ConfigView、LogPanel、Overlays（Toaster / 更新弹窗 / Welcome / Splash）、StarTrail、brand、ui
  components/settings/  设置窗口：InstancesPane / CreatePane、SchedulerPane、NotificationPane、
                     GeneralPane、AboutPane
  lib/               backend.ts（后端网关）、mock.ts（演示后端）、i18n.ts、cron.ts、
                     logHighlight.ts、shortcut.ts（按键规范化）、types.ts
  store/app.ts       Zustand 全局状态
  utils/cn.ts        className 工具
bindings/            wails3 生成的类型安全绑定（frontend/bindings/）
```

## 与后端通信

三条通道（详见 [architecture.md](../architecture.md)）：

- **HTTP**：`lib/backend.ts` 用 `fetch` 请求 `http://localhost:48596/api`，
  统一校验 `code`，非 0 时抛出 `detail`。局域网模式下自动附带 `Authorization: Bearer <token>`。
- **WebSocket**：单条连接 `ws://localhost:48596/api/ws`（局域网模式加 `?token=`）。
  调度消息（`state`/`queue`/`log`/`file_change`/`instances_changed`）进入 store；日志入缓冲前去掉 SGR ANSI 颜色码（`ESC[...m`）。
  应用更新消息（`update_*`/`restart`/`upgrade`）按 `type` 分发给更新状态机。断线后 5 秒重连。
- **Wails 绑定**：`frontend/bindings/dacapo/backend/app` 提供 `GetVersion`、`GetAccessToken`、
  `SelectDir`/`SelectFile`、`OpenFileExplorer`、`ResolveClose`；`@wailsio/runtime` 用于打开外部链接。
  系统托盘由 Go 侧创建。

HTTP 与 WebSocket 地址按页面来源选择：协议为 `wails:`（macOS / Linux）或主机名为 `wails.localhost`（Windows）时连接上述固定地址，避免模块加载时 Wails 尚未注入 `window._wails.environment` 导致请求发往静态资源服务。`inWails()` 继续在调用原生绑定时检查运行时桥。
普通浏览器使用同源 `/api` 与 `/api/ws`（HTTPS 页面用 `wss:`），由 Vite 或远程访问代理转发到 Go 后端；配置令牌时使用 `VITE_DACAPO_ACCESS_TOKEN`。
目录 / 文件按钮输入后端机器绝对路径，日志目录按钮提供可复制路径，版本显示本地开发版本；原生窗口能力只在 Wails 中调用。
启动与鉴权说明见 [Linux 无头开发](../linux-headless.md)。

`createBackend()` 决定使用哪种后端：在 Wails 内先取访问令牌再探测 Gin；浏览器里后端不可达、
或 URL 带 `?demo` 时回退到 `lib/mock.ts` 的演示后端，界面可脱离 DaCapo 预览。

## 状态管理

`store/app.ts`（Zustand）是全局状态中枢，持有：

- 实例布局、翻译、就绪状态、顺序、当前实例与各实例标签页；
- 任务队列、运行状态、实时日志（最多 5000 行）、仓库更新状态；
- 设置镜像（启动运行、调度 cron / 两个全局快捷键、自动动作、并发、Server 酱、局域网/访问令牌、开机自启、关闭窗口行为）；
  `saveSettings` 串行 PATCH 回后端，失败以 toast 提示；
- 应用更新状态机（`unknown`/`checking`/`available`/`up-to-date`/`error`）与弹窗阶段；
- 界面状态：主题（浅色 / 深色 / 跟随系统）、减少动态效果、toast 队列、设置窗口开关。

## 页面与组件

- `App.tsx`：应用外壳、主题类名、窗口快捷键（`Ctrl/Cmd + ,` 打开设置，`Ctrl/Cmd + 1..9` 切换实例）。调度器启停与停止当前前台实例由后端 Wails 全局快捷键处理，浏览器内没有对应 keydown 监听。
- `Rail.tsx`：左侧导航，实例切换、调度器总开关、设置入口。
- `InstanceView.tsx`：单个实例的容器，在 Home 与各配置页之间切换。
- `HomeView.tsx`：运行概览、任务队列与日志控制台。左侧「运行 / 等待 / 终止」一列默认宽 264px（窗口宽度 1060px 以下 238px，860px 以下 216px，700px 以下占满整行并排到日志上方），其余宽度留给日志面板；该宽度不可配置。等待和终止队列默认不显示空状态文案，仍保留拖拽放置区域。等待队列标题栏的「全部移至终止」旁有重置按钮，调用 `backend.resetQueue(inst)` 按启用状态和优先级重建当前实例的队列；调度器运行中或该实例运行 / 更新中时按钮禁用。
- `ConfigView.tsx`：按菜单 / 任务渲染配置项。
- `LogPanel.tsx`：实时日志面板。去掉 SGR ANSI 颜色码后显示其余日志文本，不拆分时间或级别；`lib/logHighlight.ts` 按关键词/Token（时间、级别、路径、URL、数字、字符串等）给行内片段着色，只改颜色不改文本，规则与配色沿用旧版 `logHighlight.ts`。仅在有日志行匹配警告或错误关键词时提供整行级别筛选。无日志时留空，筛选无结果时提示没有匹配的日志。

  日志缓冲上限 5000 行，面板一次只挂载最新的 500 行，顶部「显示更早的 N 行」按钮每批加载 500 行并保持阅读位置；阅读旧日志期间若缓冲到达上限，挂载窗口会向前扩展以保持首行不动，回到底部后恢复为一批；行数统计、关键词筛选和复制仍基于全部缓冲。行以绝对行号（`logBase` + 下标）为 key，缓冲到达上限丢弃旧行时不会整表重建；入场动画只用于面板挂载之后到达的行。这样打开设置、切换页面或实例时不会为数千行日志付出挂载和动画成本。
- `Overlays.tsx`：toast、应用更新弹窗、Windows 关闭询问弹窗、无实例时的欢迎页、启动画面。启动画面使用原项目图标，不另加装饰圆环。
- `components/ui.tsx`：Tooltip 在鼠标悬浮或键盘 `:focus-visible` 时显示；鼠标点击与设置窗口关闭后的焦点恢复不触发提示。
- `TitleBar.tsx` 的关闭按钮在 Windows 上调用 `Window.Close()`，与 Alt+F4 一样进入 Go 侧的关闭钩子；
  其他平台直接 `Window.Hide()`。关闭询问弹窗由 Go 的 `close:ask` 事件打开，`resolveClose` 先保存选择再调用
  `App.ResolveClose`；Esc、点击遮罩或右上角关闭按钮只关闭弹窗，不保存。
- `settings/SettingsWindow.tsx`：带搜索的设置窗口；`InstancesPane`/`CreatePane` 管理与创建实例，运行 / 更新中禁用删除入口及确认按钮，
  `SchedulerPane` 计划与动作（含开机自启、两个全局快捷键），`NotificationPane` Server 酱推送，
  `GeneralPane` 语言、外观、连接 AI agent、监听范围 / 访问令牌与日志目录，`AboutPane` 版本与更新检查。
  cron 输入框按后端 `cron.ParseStandard` 的五段语法校验，支持数字 / 名称、范围、列表和步长，例如 `0 18 * * 1-5`。
  实例列表和模板列表各自最大高度 256px，超出后沿用 `scroll-quiet` 在列表内部滚动；实例的「全部就绪」行固定在滚动区上方，滚动条只出现在实例行区域；标题、底部说明及设置内容区的整体滚动保留原布局。
  「连接 AI agent」复制中英文 MCP 连接提示词；高级详情用原生 `details` 显示 `dacapo` 和 `http://127.0.0.1:48596/mcp`。提示词只提示需要令牌，不包含令牌值，见 [mcp.md](../mcp.md)。
  两个快捷键输入框录制 `F1..F12` 或 `Ctrl / Alt / Super` 加字母、数字（可带 `Shift`，Super 对应 Cmd / Win）；保留实例切换键，`Backspace / Delete` 清除，`Tab` 移动焦点，`Esc` 退出录制。通过现有 `saveSettings` 保存 `schedulerShortcut` / `stopForegroundShortcut`，桌面立即重新注册，重开应用仍生效。录制期间经 `App.SetShortcutRecording` 暂停原绑定，输入框或窗口失焦、离开页面恢复；`shortcutErrors` 显示注册失败，浏览器模式显示只保存设置。

## 视觉、主题与 i18n

- `index.css` 集中管理设计令牌、表面层级与动效；`StarTrail` / `brand.tsx` 提供品牌图形。
- 主题支持浅色、深色和跟随系统，保存在 `localStorage` 的 `dacapo.theme`；
  减少动态效果保存在 `dacapo.reduceMotion`。
- 界面文案在 `lib/i18n.ts`，`zh` 与 `en` 两份字典必须同时更新。
