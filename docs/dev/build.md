# 桌面构建

> 相关文件：`Taskfile.yml`、`build/Taskfile.yml`、`build/config.yml`、`build/darwin/Taskfile.yml`、`build/darwin/Info.plist`、`build/darwin/Info.dev.plist`、`build/darwin/launch.sh`、`build/darwin/package.sh`、`build/windows/Taskfile.yml`、`frontend/package.json`、`.github/workflows/build.yml`

根任务按 `GOOS` 调用对应平台的 `build`、`package` 和 `run`。macOS 定义取自 Wails v3.1.0 的 `internal/commands/build_assets/darwin/Taskfile.yml`，保留原生编译、开发 bundle 和签名流程；universal ZIP 继续由现有 `package.sh` 负责。

在装有 Xcode Command Line Tools 和 Wails v3.1.0 CLI 的 Mac 上，从仓库根目录运行：

```sh
wails3 build
wails3 dev
wails3 package
```

- `build` 生成 `build/bin/DaCapo`，默认使用当前架构、CGO 和 macOS 12 最低版本；可用 `wails3 build GOARCH=arm64` 或 `GOARCH=amd64` 指定架构。生产构建带 `production`、`-trimpath`、`-buildvcs=false` 和 `-ldflags="-w -s"`；`DEV=true` 保留调试符号，使用 `-gcflags=all="-l"`。
- `dev` 按 `build/config.yml` 先执行 `build DEV=true`，再启动 Vite 与 `run`；后者复制 `Info.dev.plist`，签名并执行 `DaCapo.dev.app` 内的二进制，工作目录保留在仓库。
- `package` 生成当前架构的 `build/bin/DaCapo.app`，使用 `Info.plist`、`icons.icns` 和现有 `launch.sh`；启动器将运行数据放在 `~/Library/Application Support/DaCapo`，与发布包一致。

共享前端任务在开发和生产模式均调用已有的 `npm run build`，并保留 `PRODUCTION` 环境变量及 Go 编译模式。`frontend/package.json` 没有 `build:dev` 脚本。

发布流程仍执行 `bash build/darwin/package.sh VERSION`，生成原有版本化 universal ZIP；该脚本、启动器和发布配置保持原样。具体使用见 [build/README.md](../../build/README.md)。

## Linux 上检查 macOS 构建

```sh
wails3 task --dry build GOOS=darwin ARCH=arm64 EXTRA_TAGS=purego
wails3 task --dry build GOOS=darwin ARCH=amd64 DEV=true EXTRA_TAGS=purego
wails3 task --dry package GOOS=darwin ARCH=arm64 EXTRA_TAGS=purego
wails3 task --dry run GOOS=darwin
check_dir=$(mktemp -d)
CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -tags production,purego -trimpath -buildvcs=false -ldflags="-w -s" -o "$check_dir/DaCapo-arm64" .
CGO_ENABLED=0 GOOS=darwin GOARCH=amd64 go build -tags production,purego -trimpath -buildvcs=false -ldflags="-w -s" -o "$check_dir/DaCapo-amd64" .
rm -rf -- "$check_dir"
```

`purego` 用于无 macOS C 工具链时的交叉编译检查。原生 CGO 编译、签名、实际启动及 universal ZIP 打包需在 Mac 上确认。
