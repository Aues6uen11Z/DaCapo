# 前端概览与功能对照

> 相关文件：`frontend/src/App.tsx`、`frontend/src/lib/backend.ts`、`frontend/src/store/app.ts`、`frontend/src/components/`、`frontend/vite.config.ts`、`wails.json`

React 19 / TypeScript / Vite 7 / Tailwind CSS v4，使用 Zustand 管理工作台状态、Framer Motion 做过渡、dnd-kit 做拖拽。`npm ci` 安装定稿锁文件；Vite 在 `http://localhost:33204` 启动，产出 `frontend/dist/index.html` 供 Wails 内嵌。Windows 发布构建使用 Node 22.12，符合 Vite 的运行要求。

## 后端契约

- HTTP：`http://localhost:48596/api`。`lib/backend.ts` 区分 HTTP 错误与业务 `code !== 0`；`GET /settings` 直接读取设置对象。未改变 Go 路由、字段、文件格式或运行数据。
- WebSocket：`ws://localhost:48596/api/ws`，单连接、断开后 5 秒重连。`state`、`queue`、`log`、`file_change` 更新 Zustand；`update_*` 独立分发，读取 `data` 或 Go 的 `message`，更新确认及重启确认回发 `{type, data: {confirmed}}`。
- Wails：`window.go.app.App.GetVersion/SelectDir/SelectFile/OpenFileExplorer` 处理原生功能，`window.runtime.BrowserOpenURL` 打开外链。原生成绑定 `frontend/wailsjs/` 保留。
- 浏览器后端不可达时进入带标识的演示模式；`?demo` 强制演示且跳过后端探测。桌面端探测失败仍使用真实网关并显示错误。主题和减少动态效果仅保存在本地前端。

## 功能对照

新版路径相对 `frontend/src/`，HTTP 路径省略 `/api` 前缀。

| 旧版页面／组件 | 操作与后端调用 | 新版位置 |
| --- | --- | --- |
| `App.vue` / 全局 Store | 启动加载 UI 设置、实例和版本；连接调度与更新消息；自动检查实例仓库和应用更新 | `App.tsx`、`store/app.ts`；`GET /settings`、`GET /instance`、`GET /updater/:name`、`POST /app/check-update`、`GET /ws`、`GetVersion` |
| `MainPage` | 选择实例、显示就绪与运行/更新/失败、拖拽保存顺序、启动/停止全局调度器（单实例独立运行时禁用）、打开设置 | `components/Rail.tsx`；`PATCH /instance/order {names}`、`PATCH /scheduler/state {type}`、WS `state` |
| `WelcomePage` / `ErrorNotFound` | 无实例欢迎页、新建入口；无效路径 404 与返回主页 | `components/Overlays.tsx` 的 `Welcome`、`App.tsx`；无业务 API |
| `InstancePage` | 实例独立页面选择、分组折叠、项目/任务导航、配置损坏提示及仓库更新入口 | `components/InstanceView.tsx`；`GET /instance` 和 `GET /instance/:name`，WS `file_change` 重读 |
| `HomePage` / `TaskItem` | 实例级启动/停止；运行、等待、终止队列；点击单任务移动、批量移动、拖拽排序/跨列迁移、跳转任务设置 | `components/HomeView.tsx`；`PATCH /scheduler/state {type,instance_name}`、`PATCH /scheduler/queue {queues}`，WS `queue`、`state` |
| `HomePage` / `LogViewer` / `logHighlighter` | 实时日志、近底自动跟随、语法高亮、链接、5,000 行内存上限及截断提示；打开实例日志目录 | `components/LogPanel.tsx`、`lib/logHighlight.ts`、`store/app.ts`；WS `log`、`OpenFileExplorer(workDir, logPath, instance)`、`BrowserOpenURL` |
| `GeneralPage` | 项目语言、工作目录、后台运行、配置/日志文件路径、实例 Cron、模板附加组；项目语言变更后替换翻译 | `components/ConfigView.tsx`；`PATCH /instance/:name {menu,task,group,item,value}` 并读取 `translation` |
| `UpdatePage` | 仓库地址、分支、本地路径、模板相对路径、自动更新、Python 环境名/依赖路径/版本；手动检查和更新后重读 | `components/ConfigView.tsx`、`store/app.ts`；`PATCH /instance/:name`、`GET /updater/:name`、`GET /instance/:name` |
| `CustomPage` / `GroupCard` / `ItemLine` / `DirInput` / `FileInput` | 启用、优先级 0–31、命令、模板附加组；组/字段说明、隐藏/禁用、选择/开关/数字/Cron/文本/文件/目录、翻译选项但保留原值；取消路径选择保留输入 | `components/ConfigView.tsx`、`components/ui.tsx`、`lib/cron.ts`；`PATCH /instance/:name`、`SelectDir`、`SelectFile` |
| `SettingsPage` · 实例管理 | 列出实例、单个或批量设置就绪、删除实例、查看模板、禁止删除使用中的模板、删除闲置模板 | `components/settings/InstancesPane.tsx`、`SettingsWindow.tsx`、`store/app.ts`；`PATCH /instance/:name`（`Project/General/_Base/ready`）、`DELETE /instance/:name`、`GET /instance`、`GET /template`、`DELETE /template/:name` |
| `SettingsPage` · 新建实例 | 本地目录、已有模板、远程 Git 仓库三种来源；必填和重复名校验、选择目录、创建后读取实例并触发队列广播 | `components/settings/InstancesPane.tsx` 的 `CreatePane`；`POST /instance/local`、`POST /instance/template`、`POST /instance/remote`、`GET /instance/:name`、`GET /scheduler/queue/:name`、`SelectDir` |
| `SettingsPage` · 调度/自动操作 | 启动即运行、调度 Cron、最大后台并发（0 无上限）、结束后/定时触发、自动操作 Cron、无操作/退出/休眠/关机 | `components/settings/OtherPanes.tsx` 的 `SchedulerPane`；`GET/PATCH /settings`。旧版与新版均未调用 `/scheduler/cron` |
| `SettingsPage` · 通知 | Server 酱 SendKey 显示/隐藏、编辑保存、帮助链接 | `components/settings/OtherPanes.tsx` 的 `NotificationPane`；`GET/PATCH /settings`、`BrowserOpenURL` |
| `SettingsPage` · 通用/关于 | 界面语言、总日志目录、版本、主页与许可证、更新状态及手动检查 | `components/settings/OtherPanes.tsx` 的 `GeneralPane` 和 `AboutPane`；`GET/PATCH /settings`、`OpenFileExplorer(".", "logs", "")`、`GetVersion`、`BrowserOpenURL`、`POST /app/check-update?manual=true` |
| `AppUpdateDialog` | 自动升级询问与稍后处理、更新进度与错误、完成后确认/推迟重启 | `components/Overlays.tsx`、`store/app.ts`；WS `update_confirm_upgrade`、`update_progress`、`update_confirm_restart`、`update_complete`、`update_error`、`update_restart_started`，回发 `update_confirm_response` / `restart_confirm_response` |

## 改动文件

- `frontend/src/App.tsx`、`main.tsx`、`index.css`、`components/`、`store/`、`lib/`、`utils/cn.ts`：接入定稿，补齐旧功能与 API 边界；替换 Vue 页面、组件、Store、路由、API、国际化和样式。中英文文案集中在 `lib/i18n.ts`。
- `frontend/index.html`、`package.json`、`package-lock.json`、`tsconfig.json`、`vite.config.ts`、`.gitignore`、`README.md`：切换构建入口，原样迁入定稿依赖锁，移除 Vue/Quasar 专用配置和未引用静态素材。定稿缺失独立 CJK 字体文件，改用已有系统字体栈，保留锁内 Inter/JetBrains Mono。
- `wails.json`、`.github/workflows/build.yml`：固定用 `npm ci`，使发布 Node 版本适配 Vite 7。`frontend/wailsjs/`、Go 后端与运行时数据均未改动。
- `AGENTS.md`、`docs/dev/architecture.md`、`docs/dev/config-schema.md`、`docs/dev/README.md` 与本页：更新前端技术栈、配置控件指引及功能对照。

实现对照未发现遗漏的旧版入口。浏览器演示和契约替身只覆盖前端与消息收发，真实后端和 Wails 桌面联调要求见[平台构建](../architecture.md#平台构建)；签名应用自更新当前只提供 Windows 产物。
