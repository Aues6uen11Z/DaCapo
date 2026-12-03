# 前端概览

> 相关文件：`frontend/src/services/api.ts`、`frontend/src/store/useAppStore.ts`、`frontend/src/App.tsx`、`frontend/src/components/`、`frontend/src/index.css`、`frontend/src/types.ts`、`frontend/src/utils/theme.ts`、`frontend/vite.config.ts`

React 19 + TypeScript + Vite + Tailwind CSS 的单页应用，构建产物内嵌进 Wails 桌面窗口。
开发服务器由 Wails v3 提供，默认 `http://127.0.0.1:9245`（`wails3 dev`）。

## 目录结构

```
src/
  components/   页面骨架、配置页、设置/更新弹窗、通用 UI 组件
  i18n/         界面文案（zh-CN 默认 / en-US）
  services/     后端通信（api.ts / request.ts / response.ts）
  store/        Zustand 全局状态（useAppStore.ts）
  utils/        cron、日志高亮、主题、className 工具
  assets/       前端图片资源
  App.tsx       应用外壳与页面切换
  index.css     设计令牌、Tailwind 样式和动效
  types.ts      前端业务类型
bindings/      wails3 生成的类型安全绑定（frontend/bindings/）
```

## 与后端通信

三条通道（详见 [architecture.md](../architecture.md)）：

- **HTTP**：`services/api.ts` 的 axios 实例。生产环境默认请求
  `http://127.0.0.1:48596/api`；浏览器开发验证可用 `VITE_API_BASE_URL=/api`
  配合 Vite 代理。统一用 `handleApiResponse` 校验 `code`，非 0 时抛出 `detail`。
- **WebSocket**：`api.ts` 维护单条连接 `ws://127.0.0.1:48596/api/ws`。
  调度消息（`state`/`queue`/`log`/`file_change`/`instances_changed`）进入 Zustand；
  更新消息（`update_*`/`restart`/`upgrade`）按 `type` 分发。断线后 5 秒重连并保留回调。
- **Wails 绑定**：`frontend/bindings/dacapo/backend/app` 提供 `GetVersion`、`GetAccessToken`、
  `SelectDir`/`SelectFile`、`OpenFileExplorer`；`@wailsio/runtime`
  负责窗口最小化/最大化/隐藏；系统托盘由 Go 侧创建。

## 状态管理

`store/useAppStore.ts`（Zustand）是全局状态中枢，持有：

- 实例列表、模板列表、当前实例与各实例标签页；
- 任务队列、运行状态、实时日志、更新状态、运行统计；
- 设置镜像（语言、主题、启动运行、调度 cron、自动动作、并发、推送、
  局域网/令牌、开机自启）；设置变更经短延迟后 PATCH 回后端；
- 应用更新状态机（`unknown`/`available`/`up-to-date`/`error`）与更新弹窗阶段；
- 关键 action：`boot`（初始化设置、实例和 WS）、`updateItem`、队列操作、
  `createInstance`/`removeInstance`、`checkForAppUpdates`、主题与窗口控制。

## 页面与组件

- `App.tsx` + `components/Chrome.tsx`：全窗口铺满、侧栏、实例导航、标题栏与调度器控制。\n  关闭按钮隐藏窗口到系统托盘；托盘菜单提供显示、设置、运行、停止和退出。
- `components/OverviewPage.tsx`：全部实例总览与跨实例动态。
- `components/HomePage.tsx`：运行概览、等待/终止队列、分栏日志控制台。
- `components/ConfigPages.tsx`：通用、更新和任务配置页；`ItemLine` 按 `type`
  渲染输入、选择、开关、目录、文件、优先级和 cron 控件。
- `components/SettingsDialog.tsx`：实例创建/管理、全局设置、外观和关于。
- `components/UpdateDialog.tsx`：自更新确认、进度和重启流程。
- 目录/文件浏览按钮直接调用 Wails 原生选择器；日志目录按钮调用 `OpenFileExplorer`。

## 视觉、主题与 i18n

- `index.css` 集中管理月白 / 深空两套中性色、表面层级、阴影与日志控制台令牌；棱彩渐变只用于运行刻盘、进度和少量选中状态，正文与数字使用无衬线字体，衬线字体仅保留给 Da Capo 字标。
- 主页由运行刻盘、任务队列和深色日志控制台组成；视口宽度不超过 1100px 时隐藏日志来源列，保留时间、级别和正文。
- 主题支持浅色、深色和跟随系统，选择保存在 `localStorage` 的 `dacapo-theme`；`utils/theme.ts` 使用 View Transitions 做圆形揭示，`App.tsx` 的 `MotionConfig` 与 CSS 同时尊重减少动态效果设置。
- 新增界面文案需同时更新 `src/i18n/index.ts` 中的 `zhCN` 与 `enUS`。
