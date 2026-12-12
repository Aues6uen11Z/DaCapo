# 实例更新流程

> 相关文件：`backend/service/instance_updater.go`、`backend/controller/instance_updater_ctrl.go`、`backend/service/instance.go`、`backend/utils/tools.go`（`GitClone`/`GitPull`/`runGitCommand`/`GetUVExecutable`/`GetVenvPython`）、`backend/utils/symlink.go`、`backend/model/template_conf.go`、`backend/model/instance_conf.go`、`backend/model/instance_info.go`、`backend/model/scheduler.go`

入口：`GET /api/updater/:instance_name` -> `controller.UpdateRepo` ->
`InstanceUpdaterService.UpdateRepo(name)`。返回 `RspUpdateRepo{Code, Message, Detail, IsUpdated}`。

## 前置检查

取实例后由 `Scheduler.BeginUpdate` 在与启动和删除相同的锁内检查状态，运行、更新或预约中返回 `StatusBusy`（1007）；成功时置 `StatusUpdating` 并广播。

## 1. 拉取代码

1. `utils.RemoveLink(configPath)` - 先移除配置文件符号链接，避免 git 操作误伤。
2. `utils.GitPull(localPath)`：
   - `git pull origin`；若 "Already up to date" 直接返回。
   - 冲突时 `git merge --abort` -> `git fetch origin` -> `git reset --hard @{u}`（强制对齐远程分支）。
3. `utils.CheckLink(instances/<name>.json -> configPath)` - 重建符号链接。
4. 拉取失败 -> `StatusFailed`，返回 `StatusGit`（code 1004）。

### GitHub 网络回退（创建实例的 clone 同样使用）

`runGitCommand` 对无用户名、令牌、查询参数的 GitHub HTTP(S) 地址，直接执行
原来的 clone、pull 或 fetch，不额外探测直连。
正常传输没有总时长限制，连续 15 秒速率低于 1 字节/秒时由 Git 中止。
DNS、连接失败/超时/重置、TLS 连接中断、传输中断和 HTTP 500/502/503/504 触发回退；
认证、仓库/分支不存在、证书校验和合并错误沿用原来的报错/冲突处理。

直连操作开始时，后台并发对 `https://gh-proxy.com`、`https://ghproxy.net`、`https://gh-proxy.org`
执行同一仓库的 `git ls-remote`，测速总窗口为 15 秒，按成功先后保存结果；失败的探测跳过。
直连成功就返回并取消未完成的测速；直连发生网络错误时，直接取已测好的第一个镜像。
若直连在测速完成前失败，只等待本轮测速的剩余时间，不重启测速窗口；超时取消后子进程输出收尾最多再等待 1 秒。
只在本次命令中通过 `git -c url.<镜像>/https://github.com/.insteadOf=<原地址前缀>`
改写传输地址，配置传播给子模块，`remote.origin.url` 和 `.gitmodules` 保留原地址。
父仓库已克隆而子模块下载失败时，在原目录继续 `submodule update --init --recursive`。
若选中的镜像在实际传输时发生网络错误，继续取本轮其余可用镜像，不重新测速；全部失败时返回原直连错误。
镜像结果不跨命令缓存，每次操作都同时开始直连和镜像测速。

SSH、含凭据或查询参数的地址不走镜像。镜像请求清空凭据助手、额外 HTTP 头和交互式认证入口，
避免向第三方服务发送本地凭据；没有前端设置或开关。工具压缩包下载仍使用原来的下载逻辑。

## 2. Python 环境（仅 EnvName 非空）

`envPath = ./envs/<EnvName>`。

- `createEnv(tm, envPath, pythonVersion)`：venv 不存在才建。
  `GetUVExecutable()` 取 uv（系统 -> 打包 `tools/uv` -> 联网下载，仅 Windows 自动下载），
  有则 `uv venv --python <ver> <envPath>`；否则回退 `python -m venv <envPath>`。
  通过 `schedulerService.RunCommand` 执行，输出实时广播为日志。
- 环境失败 -> `StatusFailed`，返回 `StatusPython`（code 1005）。

## 3. 安装依赖（仅 DepsPath 非空）

`depsPath = localPath/<DepsPath>`（默认 `requirements.txt`）。

- **跳过条件**：`EnvLastUpdate` 非零且 `requirements` 文件 mtime 早于它 -> 视为未变更，跳过。
- `getPyPIMirror()`：并发请求清华/阿里/USTC/PyPI 四个镜像，最先完整响应的胜出。
- 安装命令：有 uv 则 `uv pip install -r <deps> --python <env> -i <mirror>`；
  否则回退 venv 内 `python -m pip install -r <deps> -i <mirror>`。
- 成功后 `UpdateField("env_last_update", now)`。
- 失败 -> `StatusFailed`，返回 `StatusPython`（code 1005）。

## 4. 模板重解析

取 `TemplateInfo`，定位 `template.{yml,yaml,json}`，`os.Stat` 取 mtime：

- 若 `tplFile.ModTime().After(LayoutLastUpdate)`：模板变了。
  `syncIstConf` 重载实例配置与模板，`InstanceConf.Update(tpl)` 合并：保留已有值、新字段用模板默认。
  `InstanceInfo.SyncTasks(tpl)` 保留现有任务的启用状态、优先级和命令，补建新任务，永久删除模板已移除的任务记录（跳过 `Project`），再从数据库重建并广播该实例队列。
  同步成功后才写入 `layout_last_update`，失败时下次更新可以重试；
  置 `StatusPending`，返回 `IsUpdated=true`。
- 否则无变化，置 `StatusPending`，返回成功。

## 状态码

| Code | 常量 | 含义 |
| --- | --- | --- |
| 0 | `StatusSuccess` | 成功 |
| 1001 | `StatusFile` | 文件操作失败 |
| 1004 | `StatusGit` | Git 操作失败 |
| 1005 | `StatusPython` | Python 环境/依赖失败 |
| 1007 | `StatusBusy` | 实例运行中，拒绝更新 |

> 任何步骤出错都先置 `StatusFailed` 再返回对应码，前端据 `code`/`detail` 展示。
