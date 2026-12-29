# e2e 只在真改了前端时跑（C 档 CI 提速 · job 内判定）（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #647 · PR #651
- **一句话**：`e2e` 这条最慢的检查（实测 ~6.1min）**只在真改了前端时跑** ⇒ 纯 `docs/` 的 PR 不再白等 6 分钟；**做法是 job 内部判定**（`e2e` 这个 context 一个字没动 ⇒ 分支保护不受影响）。

## 状态

**已合并**（PR #651 · issue #647 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `ci(e2e): e2e 只在真改了前端时跑（job 内判定 · context 不变）` | `.github/workflows/e2e.yml`：① checkout 加 **`fetch-depth: 0`**（判定要比 base 分支 ⇒ 浅克隆拿不到）② 新增一步 **`判定本次改动是否涉及前端（issue #647）`**（`id: detect`）—— 事件判定：`pull_request` 比 `base.sha → head.sha`，`push` 比 `event.before → github.sha`；取不到 base（新分支首次 push，`before` 全 0）⇒ **保守照跑**；日志打出「比对的改动文件 / 命中 frontend 的文件数 / 结论是跑还是跳过」；结论写进 `$GITHUB_OUTPUT` 的 `should_run` ③ 四个重步骤（`npm install -g npm@10.9.9` · `npm ci` · `npx playwright install` · `npm run e2e`）与 artifact 上传都加 `if: steps.detect.outputs.should_run == 'true'` ⇒ 无前端变更时**快速判空后直接成功**（job 名仍是 `e2e` ⇒ context 照常报出）④ **workflow 级没有加 `paths:` 过滤**（那会让必过 context 在 docs-only PR 上永远不出现 ⇒ PR 卡在「等待检查」直到过期） |
| 同上 | **新守卫** `scripts/e2e/e2e-fast-path.static.cjs`（11 项断言）：① 不许出现 `paths:` / `paths-ignore:` 过滤 · 触发条件仍是 `[push, pull_request]` ② job 键名仍是 `e2e` · workflow 名仍是 `e2e CI` ③ 判定步骤（`id: detect`）与 `should_run` 输出在 · **四个重步骤都带 `if`** · 判定同时认 PR 的 base.sha 与 push 的 event.before · 判定前缀是 `frontend/` ④ checkout 的 `fetch-depth: 0` 与固定 SHA 版本都在 ⇒ 放进 `scripts/e2e/` 即被 `npm run e2e:static` 自动收集 ⇒ 进 CI |

**下一步（具体到文件与命令）**：

```
本单已完结。若要接着做 CI 提速线的下一档：
  A 档（workflow 级 paths 过滤）—— ⚠️ 只对**非必过**的 workflow 做
     （docker / antd-cli 那几条）⇒ 必过 context 一律只能 job 内判
  B 档（重复单测去重）—— 抄本单「job 内判定」的口径
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **在 job 内部判定，不给 workflow 加 `paths:`** | `e2e` 是**分支保护的必过检查**（required contexts = `body-check`/`tsc`/`lint`/`e2e`/`build`）⇒ GitHub 的 `paths:` 过滤是 **workflow 级**的 ⇒ 一旦加上 ⇒ docs-only PR 上 `e2e` 这个 context **永远不出现** ⇒ PR **一直卡在「等待检查」直到过期**，而且**没有任何报错提示为什么不动** | 提速变成「所有 PR 都卡住」⇒ 比慢更糟 |
| **job 名 / context 一个字没动**（仍是 `e2e`） | 分支保护按 **context 名**匹配 ⇒ 改名字 ⇒ 必过检查永远缺一个 ⇒ 同样卡住 | PR 卡在「等待检查」 |
| **push 到 main 的那次 e2e 也按同一口径判**（`event.before` → `github.sha`） | 否则 main 上 docs-only 的 push 会跳过前端 e2e ⇒ **前端覆盖出现缺口**（以为跑过了，其实没跑） | 前端回归漏网 ⇒ 主干上出事 |
| **取不到 base 时保守照跑**（新分支首次 push，`before` 全 0） | 判不出来时**宁可慢，不可漏** ⇒ 提速是锦上添花，覆盖是底线 | 极端情况下白跑一次（代价小） |
| **`fetch-depth: 0`** | 判定要比 base 分支 ⇒ 浅克隆时 base 不在本地 ⇒ 判不出来（要么永远判不出、要么每次都判成「有前端改动」⇒ 提速等于没做） | 提速失效（而且看不出来） |
| **判定逻辑写成一个带 `id:` 的独立步骤**（不是塞进某个步骤里） | 它的 `outputs.should_run` 才能被后面的步骤用 `if` 引用 ⇒ 也让日志里那一段单独可读 | 判定结果传不下去 ⇒ 只能二选一 |
| **新守卫钉「不许退化成无条件全跑」** | 这一条**回退了也不会有编译错误、也不会报错**（只是又变慢）⇒ 是静默回退 ⇒ 必须钉死 | 提速悄悄没了，没人察觉 |

## 怎么验

```bash
node scripts/e2e/e2e-fast-path.static.cjs   # 11 项全绿
npm run e2e:static                           # 44 个 static 脚本全绿
```

**效果验证（真实 PR 的 CI 日志）**：

| 场景 | PR | `e2e` check | 日志里的判定 |
| ---- | -- | ----------- | ------------ |
| **无前端改动**（只改 `.github/` + `scripts/` + `docs/`） | **#651**（本单） | **pass · 18s**（原来 ~6.1min） | `命中 frontend 的文件数：0` ⇒ `结论：无前端改动 ⇒ 跳过 e2e（秒绿 · e2e 这个 context 照常报出）` |
| **有前端改动** | **#652**（临时探针 PR，验证完已关闭） | **pass · 6m53s**（照常全跑） | `命中 frontend 的文件数：1` ⇒ `结论：有前端改动 ⇒ 跑 e2e` |

⇒ 两个方向都验过：**没被误跳过**，也**真的省下了 6 分钟**。

**守卫的反向验证**（按仓库惯例：造触发条件 ⇒ 必须变红并点名文件 ⇒ 撤掉 ⇒ 回绿）：

```bash
# ① 加 workflow 级 paths 过滤 ⇒ 守卫变红
node -e "const fs=require('fs');const p='.github/workflows/e2e.yml';let s=fs.readFileSync(p,'utf8');
s=s.replace('on: [push, pull_request]', \"on:\n  push:\n    branches: [main]\n  pull_request:\n    paths:\n      - 'frontend/**'\");
fs.writeFileSync(p,s);"
node scripts/e2e/e2e-fast-path.static.cjs   # ✗ 2 项红（点名 .github/workflows/e2e.yml）· exit 1
git checkout -- .github/workflows/e2e.yml    # 撤掉 ⇒ 回绿

# ② 去掉四个重步骤的 if ⇒ 守卫变红
node -e "const fs=require('fs');const p='.github/workflows/e2e.yml';let s=fs.readFileSync(p,'utf8');
s=s.replace(/\n\s*if: \\\$\{\{ steps\.detect\.outputs\.should_run == 'true' \}\}/g,'');fs.writeFileSync(p,s);"
node scripts/e2e/e2e-fast-path.static.cjs   # ✗ 「四个重步骤都带 if」红（只有 1 处）· exit 1
git checkout -- .github/workflows/e2e.yml    # 撤掉 ⇒ 回绿
```

## 坑与提醒

- ⚠️ **GitHub 的 `paths:` 只有 workflow 级**（job 级 `paths:` 是**非法键** ⇒ 整份 workflow 校验失败 ⇒ **0 个 job** ⇒ 必过检查全部没有状态）⇒ 本仓已有守卫 `scripts/e2e/workflow-schema.static.cjs` 盯着这条。
- ⚠️ `defaults.run.working-directory: frontend` ⇒ 判定步骤也在 `frontend/` 下跑 ⇒ `git diff --name-only` 给的仍是**仓库相对路径** ⇒ 前缀匹配 `^frontend/` 成立（不用 cd 回仓根）。
- ⚠️ `grep -c` **没命中时退出码是 1** ⇒ 脚本里必须 `|| true` 包一层，否则 `set -e` 会把 job 打断（那就不是「秒绿」而是「秒红」了）。
- 📌 **范围外的发现**：PR #650 那次 `build (24, macOS-latest)` 是 **cancelled**（不是失败）⇒ `gh run rerun <run-id> --failed` 重跑一次即绿（macOS runner 排队被取消）。
