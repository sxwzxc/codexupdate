# Codex 下载站

Windows x64 官方 MSIX 的独立镜像站。正式页面：https://codex.sxwzxc.cn ，文件镜像：https://codex.shenxw.cn 。

## 结构

- Next.js 15 + TypeScript：下载页、中文安装指南、原文更新日志、主题切换。
- `GET /api/releases`：读取镜像站公开的版本清单，只返回公开元数据。
- `/download/windows-x64`、`/download/license`、`/download/checksums`：302 到镜像不可变文件地址，不代理大文件。页面和公开版本接口使用站内路径，不展示镜像域名或维护者署名。
- `/download/windows-x64-backup`：校验当前安装包地址后，保留版本目录和文件名，将域名替换为 `http://codexdown.sxwzxc.cn`，直接下载相同版本的安装包。主、备用入口共用最新版本清单，自动随更新切换。
- 下载区另外列出官方 MSIX 与许可证原始地址，可直接打开或复制，镜像暂不可用时仍可使用。
- `scripts/sync.mjs`：Windows 上校验 MSIX 数字签名和包身份，上传 SFTP，HTTPS 全量核对哈希，再切换清单。
- GitHub Actions：每天 01:17 UTC（北京时间 09:17），以及手动触发。

官方包名现在为 `ChatGPT-x64.msix`，MSIX Identity 为 `OpenAI.Codex`。不镜像 Codex CLI 或其他架构，不改动、重新签名或重新打包官方文件。

镜像安装包使用 `Codex-<完整版本号>-windows-x64.msix` 文件名；SHA256SUMS 和网站安装命令使用相同文件名。官方直链的原始文件名保持不变。迁移到带版本号的文件名时，旧文件名也按 Codex 的清理规则处理。

## Claude 桌面端镜像

同一页面（`#claude` 卡片）同时提供 Claude for Windows x64 的 MSIX 离线包，项目名保持不变。流程与 Codex 一致，由 `scripts/sync-claude.mjs` 和 `scripts/claude-core.mjs` 实现：从官方 `https://claude.ai/api/desktop/win32/x64/msix/latest/redirect` 下载，校验 MSIX 身份（包名含 Claude、x64）和 Authenticode 签名，上传 SFTP，HTTPS 全量 SHA-256 与 Range 校验后切换清单。

- 文件目录：`releases/claude-windows-x64/<version>-<hash12>/Claude-<version>-windows-x64.msix` 与 `SHA256SUMS.txt`。
- 清单：`data/claude-latest.json`、`data/claude-status.json`，与 Codex 清单互不影响。
- 更新日志：同步时从官方 https://claude.com/docs/cowork/changelog.md 解析最近 20 个版本写入 data/claude-latest.json 的 otes，失败时保留旧内容，不影响安装包发布。
- 站内入口：`/download/claude-windows-x64`、`/download/claude-windows-x64-backup`、`/download/claude-checksums`；`/api/releases` 增加 `claude` 字段。
- 安装：Claude 包无需许可证文件，使用 `Add-AppxProvisionedPackage -Online -PackagePath .\Claude-<版本>-windows-x64.msix -SkipLicense`。
- 同步：GitHub Actions 在 Codex 同步之后运行（即使 Codex 失败也会执行）；本地使用 `node --env-file=.env scripts/sync-claude.mjs`，同样支持 `--preflight`、`--force`、`--reuse-download`。
- 官方下载地址与文件名以 Anthropic 部署文档为准；若变更，修改 `scripts/claude-core.mjs` 中的 `CLAUDE_PACKAGE_SOURCE`。

## 本地开发

需要 Node.js 22。执行 `npm ci`、`npm run dev`，浏览 http://localhost:3000 。页面默认读取真实镜像的公开元数据，没有镜像时显示准备中。

检查：`npm test`、`npm run lint`、`npm run build`。

## 同步配置

GitHub 仓库 Secret `SFTP_PRIVATE_KEY` 填专用发布账号的 SSH 私钥，不使用管理员密钥。仓库 Variables：`SFTP_HOST`、`SFTP_USER`、`SFTP_HOST_FINGERPRINT`（从服务器可信渠道获取的 Ed25519 主机密钥 `SHA256:` 指纹）、`SFTP_PORT`（默认 `22`）、`SFTP_REMOTE_DIR`（SFTP 会话内的网站根目录，默认 `/`）。服务器换主机密钥后，须确认新指纹再更新变量。

发布账号应只可访问镜像目录，不允许交互登录或端口转发。SFTP 服务必须支持 `posix-rename@openssh.com` 原子覆盖，网站必须支持 HTTPS 和 HTTP Range。Codex 预检上传随机探针并验证覆盖重命名和 HTTPS 映射，然后删除探针。

本地同步复制 `.env.example` 为 `.env` 并填入配置，用 `SFTP_PRIVATE_KEY_FILE` 指向本机私钥，使用 Windows：

```powershell
node --env-file=.env scripts/sync.mjs --preflight
node --env-file=.env scripts/sync.mjs
```

`--force` 强制完整检查；`--reuse-download` 供本地复用 `.mirror-work/source.msix`，仍然检查大小、MSIX 身份、签名和 SHA-256。完整下载通过 curl 完成，临时文件不会提交。

GitHub Actions 的 **Sync Codex MSIX mirror** 工作流提供 `preflight`、`sync`、`force` 三种手动模式。同步最大运行两小时，使用全局并发锁。

手动预检不会改写发布状态；如果在预检阶段失败，请查 Actions 日志，通过后再运行 `sync`。

## 发布约定

文件位于 `releases/codex-windows-x64/<version>-<package hash>-<license hash>/`。官方包和许可证验证成功后，上传 MSIX 临时文件，再重命名；经公网全量 SHA-256 和 206 Range 校验通过后，最后原子切换 `data/latest.json`。

`data/latest.json` 是发布事实来源；`data/status.json` 记录成功或失败阶段，不含错误详情和凭据。镜像站首页生成备用下载页。官方更新说明独立抓取并转换成纯文本段落，最多保留 20 条；没有匹配的更新内容时不编造说明。更新日志失败不会阻止包发布。

仅展示最新版。Codex 新包验证通过并切换清单和备用首页后，同一次任务会留约 10 分钟让缓存的下载入口刷新，再按清单删除不再使用的旧版本。正式站的 Codex 下载跳转直接读取最新清单；已复制的旧版文件直链不会自动切换。删除失败会保留退役记录，后续同步即使没有新版本也会重试。Claude 仍按原规则保留旧版 24 小时。清理不会递归删除镜像根目录或不属于本项目的文件。按目前约 0.9 GiB 的安装包大小，建议预留至少 3 GB。每次新版本需要源下载、SFTP 上传、镜像下载校验三次大文件传输；未变更时只进行小请求，每周做一次完整复核。

公开仓库的每日任务可能因 GitHub 调度延迟而晚到。独立的 `mirror-maintenance` 分支每周写入状态，不更改 main；Makers 生产部署应仅跟踪 main，关闭其他分支的自动预览部署。超过 36 小时未成功检查，页面显示过期提示。

## 部署与缓存

现有 Makers 项目应使用 `npm run build`、`.next` 输出目录，生产分支 main。Next.js 由 Makers 原生构建，不需要其他平台适配器。

将 `codex.sxwzxc.cn` 绑定至现有项目并按控制台指示配置 DNS/HTTPS。`codex.shenxw.cn` 保持现有源站线路。小清单/首页应短缓存（不超过 300 秒），版本目录可长期缓存；`.msix` 应使用 `application/vnd.ms-appx`，下载不能被 HTML 挑战页替换。同步脚本不会修改 CDN 或 Web 服务器配置。

上线验收应实际下载完整 MSIX、比对 SHA-256，并测试断点续传。网站可访问不等于大文件 CDN 已通过验收。

## 安全边界

生产页面不需要 SFTP 凭据。不要设置 `NEXT_PUBLIC_SFTP_*`，不要将 SSH 私钥、`.env`、安装包、原始调试转储提交到仓库。PR 检查不接收同步 Secrets。工作流 Actions 固定到提交，运行前使用锁文件安装依赖。

本项目与 OpenAI 无隶属关系；Codex、ChatGPT 商标及官方软件归其所有者所有。离线安装包仅用于安装，服务使用仍需联网。
