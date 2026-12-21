# Orca-Ace Fork 操作手册

面向 `Simooonn/orca`（上游 `stablyai/orca`）的日常维护手册。

**最终命名约定**

| 项           | 值                                                           |
| ------------ | ------------------------------------------------------------ |
| 定制分支     | `release`                                                    |
| 监控状态分支 | `upstream-watch-state`（orphan，仅一个 `notified-sha` 文件） |
| App 名称     | `Orca-Ace`                                                   |
| appId        | `com.simooonn.orca`                                          |
| 自定义协议   | `orca-ace://`                                                |
| 个人版本号   | `v<上游版本>-simooonn.<n>`，如 `v1.4.214-simooonn.1`         |

---

## 1. 分支职责与每周上游同步

| 分支                   | 职责                                                                                                   | 规则                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| `main`                 | 跟踪上游 + 存放监控 workflow（`.github/workflows/simooonn-upstream-watch.yml`，schedule 只跑默认分支） | 只做上游合并与监控文件维护，不开发功能   |
| `release`              | 个人定制开发 + 本地打包/发版的基线                                                                     | 日常开发都在这里，或从它切功能分支再合回 |
| `upstream-watch-state` | 监控 workflow 的去重状态（orphan 分支）                                                                | 只由 GitHub Actions 写入，人不要碰       |

一次性准备：

```bash
git remote add upstream https://github.com/stablyai/orca.git  # 已存在则跳过
```

每周同步（收到 Lark 通知后执行）。一键命令，默认分支 `release`：

```bash
node config/scripts/simooonn/sync-upstream.mjs --dry-run   # 只打印将执行的命令和两边各落后多少，不改任何东西
node config/scripts/simooonn/sync-upstream.mjs             # fetch、合并 main、合并 release、push、再禁用新增的上游 workflow
node config/scripts/simooonn/sync-upstream.mjs --no-push   # 只在本地合并，不 push
```

脚本顺序是 `fetch` → `checkout main` → `pull --ff-only origin main`（吃掉你在网页上点过的 Sync Fork）→ `merge --no-edit upstream/main` → `push origin main` → `checkout release` → `pull --ff-only origin release` → `merge --no-edit main` → `push origin release` → `disable-upstream-workflows.mjs`。`--no-disable` 跳过最后一步，`--branch=<name>` 换定制分支。

全部同步完成时打印「已是最新」并仍跑一次禁用（幂等）。判定是完整的六项检查：main 不落后 upstream/main、main 不落后 origin/main（网页 Sync Fork 的场景）、release 不落后 main、release 不落后 origin/release、且（未加 `--no-push` 时）main 和 release 都没有未推送的本地提交——所以只在网页上点过 Sync Fork、或有本地提交没 push、或 main 有更新没合进 release 时，都不会被误判为「已是最新」。

合并冲突时脚本**不会** `merge --abort`，冲突标记原样留在工作区，退出码 2，并列出冲突文件。交给 AI 或自己解决后，按它打印的收尾命令做完：

```bash
git add .
git commit --no-edit
git push origin release          # 冲突发生在 main 上时，改为先提交 main，再重新跑一遍 sync-upstream.mjs
node config/scripts/simooonn/disable-upstream-workflows.mjs
```

main 上的冲突收尾不同：提交后重新运行 `sync-upstream.mjs`，让它继续后半段。锁文件（`pnpm-lock.yaml` 或 `mobile/pnpm-lock.yaml`）有变化时，脚本会提醒下次打包前跑 `pnpm install --frozen-lockfile` 和 `pnpm -C mobile install --frozen-lockfile`。

另一种失败形态：合并因「未跟踪文件将被覆盖」等**非冲突**原因失败时，工作区没有冲突标记，脚本打印「合并失败但未产生冲突标记」并以退出码 1 退出。按上方 git 输出处理（移走或删除同名的未跟踪文件）后重新运行脚本即可。

下面是同一套流程的手动命令，留作原理参考；日常用上面的脚本：

```bash
git config --replace-all remote.upstream.fetch '+refs/heads/main:refs/remotes/upstream/main'
git fetch --no-tags upstream
git fetch --no-tags origin main release
git switch main
git pull --ff-only origin main
git merge upstream/main        # 不要加 --ff-only：main 上有上游没有的监控 workflow 提交，ff 必然失败；保留 merge commit 让历史可追溯
git push origin main

git switch release
git pull --ff-only origin release
git merge main                 # 同样不用 --ff-only；冲突在这里一次性解决
git push origin release
```

冲突原则：上游文件被本地改过的越少，冲突越少。绝大多数定制应落在第 3 节的隔离层里，`merge main` 通常直接通过。

---

## 2. GitHub Actions：零误触发启用顺序 + Lark 通知

### 2.1 背景

Fork 后 GitHub 默认不跑任何 workflow（需手动 opt-in）。一旦启用，上游 54 个 workflow 会全部注册为 active：11 个无守卫的 schedule（含每 3 小时删分支缓存的 `ci-branch-cache-sweep`）和多个 `push: main` 触发器会立刻开始消耗额度/刷屏。其中 10 个文件自带 `if: github.repository == 'stablyai/orca'` 守卫（含全部发版/付费 runner 链路），无需处理。

### 2.2 安全启用顺序（严格按序执行）

```bash
# 第 1 步：在 Actions 仍是禁用状态时，先把 main 推上去（此时推送不会触发任何 workflow）
git switch main && git push origin main

# 第 2 步：到 GitHub 网页 Simooonn/orca → Actions 页 → 点 "I understand my workflows, go ahead and enable them"
# （从这一刻起 schedule 开始倒计时，最危险的 ci-branch-cache-sweep 每 3 小时点火一次，窗口 < 3h）

# 第 3 步：先 dry-run 确认白名单，再正式执行一键禁用脚本（幂等，约 1-2 分钟，白名单只保留 simooonn-upstream-watch.yml）
node config/scripts/simooonn/disable-upstream-workflows.mjs --dry-run
node config/scripts/simooonn/disable-upstream-workflows.mjs

# 第 4 步：确认只剩监控 workflow 是 active（应输出 1）
gh api repos/Simooonn/orca/actions/workflows --paginate \
  --jq '[.workflows[] | select(.state == "active")] | length'
```

要点：禁用状态是 GitHub 服务端元数据，不在仓库文件里，**Sync Fork / merge 上游永远不会重新启用已禁用的 workflow**；但上游**新增**的 workflow 文件同步进来后是 active，所以每次大同步后重跑一次第 3 步即可（幂等）。

### 2.3 配置 Lark Secrets

仓库 → Settings → Secrets and variables → Actions → New repository secret：

| Secret                | 必填 | 说明                                                                                          |
| --------------------- | ---- | --------------------------------------------------------------------------------------------- |
| `LARK_WEBHOOK_URL`    | 是   | 飞书群机器人 Webhook 地址                                                                     |
| `LARK_WEBHOOK_SECRET` | 否   | 机器人开启"签名校验"时填；workflow 会用 `HMAC-SHA256(key=timestamp\nsecret, msg="")` 自动加签 |

配置后监控 workflow（`.github/workflows/simooonn-upstream-watch.yml`）每 6 小时对比 `release`（未推送时自动回退 `main`）与 `stablyai:main`，有未合入提交时发 Lark 卡片，去重状态写入 `upstream-watch-state` 分支。手动触发：Actions → Upstream Watch → Run workflow（`force=true` 可无视去重重发）。

---

## 3. 低耦合二次开发三层阶梯

按耦合度从低到高选择，能低不高：

### Tier 0 — 仓库外扩展（零冲突，首选）

- **插件 / Skills / `orca.yaml`**：不改任何上游文件。插件与 skills 放仓库外或上游已有的扩展目录，`orca.yaml` 提供 `scripts.setup` 等项目级钩子。
- 适用：新增 Agent 能力、工具集成、提示词、工作流编排。

### Tier 1 — `src/custom/` + 冷接缝（低冲突）

- 定制代码全部放 `src/custom/` 独立目录，官方入口文件只留 1-3 行注册调用（冷接缝），把冲突面压到最小。
- 适用：插件体系覆盖不到的 UI 布局调整、主进程行为、快捷键/终端/Agent 行为修改。

### 绝对禁区（除非万不得已，永远不要改）

- `package.json` / `pnpm-lock.yaml`（版本号、scripts、依赖）
- `config/electron-builder.config.cjs`（appId/productName 由打包脚本覆写，不改源文件）
- `.github/workflows/` 下 54 个上游文件（加守卫 = 每次同步都冲突）
- 根目录新增文件/目录（PR 门禁 `check-root-directory-entries.mjs` 直接拒绝，白名单仅 `.claude`/`.mcp.json`/`cloud`/`opencode.json`）

### 门禁避坑清单（`pnpm check:changed` 会卡你的点）

- 文案必须走 `ct()` 国际化，不要写死字符串；
- 新组件用 `React.lazy()` 懒加载，避免包体 ratchet 报警；
- 进程间通信走 `@orca/process-host`，不要自建 IPC 通道；
- 新增脚本**不要**命名为 `check-*-ratchet.mjs`（会被 ratchet 发现机制当成门禁脚本执行）；
- 注意 `.gitignore` 的 `docs/**` 规则会忽略 `docs/` 下所有**新**文档，个人文档请放 `config/scripts/simooonn/`（如本手册 `FORK-WORKFLOW.md`）或其他未被忽略的已有目录；新增脚本放 `config/scripts/simooonn/`。

---

## 4. 本地自用打包与个人发版

### 4.1 前置环境

- Node **24**（`package.json` engines 强制）；pnpm 12.18+；Xcode 命令行工具（`xcode-select -p` 有输出）。
- 依赖安装完整（含 `mobile/node_modules`，打包脚本会校验）：

```bash
pnpm install
```

### 4.2 一键打包（macOS）

```bash
# 冒烟：只出未签名 .app 目录（--dir），最快验证能不能跑
node config/scripts/simooonn/build-mac.mjs --dir

# 正式自用：ad-hoc 签名，含类型检查
node config/scripts/simooonn/build-mac.mjs --with-typecheck
```

产物为 `Orca-Ace.app`（appId `com.simooonn.orca`，协议 `orca-ace://`），拖入 `/Applications` 后首次打开前去掉隔离属性：

```bash
xattr -cr "/Applications/Orca-Ace.app"
```

### 4.3 与官方版隔离

- appId、默认 userData 目录与 URL 协议独立（`com.simooonn.orca` vs 官方 `com.stablyai.orca`），**与官方 Orca 可共存**；包内 CLI 启动器仍名为 `Contents/Resources/bin/orca`，但可执行目标、默认 userData 与 Bun AOT 禁用均已独立隔离。建议外部使用 `orca-ace` alias/symlink，避免覆盖 `/usr/local/bin/orca`；
- 自动更新源指向本仓库 Release（或关闭），**不会被官方更新覆盖**；
- ad-hoc 签名无 Apple 证书要求；缺点是被 Gatekeeper 标记，故需上面的 `xattr -cr`。

### 4.4 个人 GitHub Release 发版

版本号跟随上游 + 个人后缀，例：`v1.4.214-simooonn.1`。

```bash
git switch release
git tag v1.4.214-simooonn.1
git push origin v1.4.214-simooonn.1
node config/scripts/simooonn/build-mac.mjs --with-typecheck --include-zip
gh release create v1.4.214-simooonn.1 \
  --repo Simooonn/orca \
  --title "Orca-Ace v1.4.214-simooonn.1" \
  --notes "基于 stablyai/orca v1.4.214 的个人定制版。变更：<列你的定制点>" \
  dist/orca-ace-macos-*.dmg dist/orca-ace-macos-*.zip
```

注意：tag 前缀不要用 `android-v*` / `mobile-ios-v*`（会触发上游移动端发版 workflow——它们目前被禁用，但保持命名干净）；`v*` 普通 tag 在 fork 上不会触发任何上游发版链路（`docs`/`release-policy` 等 release 触发的 workflow 都有 `stablyai/orca` 仓库守卫）。
