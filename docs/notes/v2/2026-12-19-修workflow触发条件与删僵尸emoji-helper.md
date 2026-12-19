# 修 workflow 的 push 触发条件 + 删僵尸 emoji-helper（2026-12-19）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #429 · PR （本单）
- **一句话**：把 `antd-cli.yml` / `react-doctor.yml` 的 `on.push.branches` 从 `[master]` 改成 `[main]`
  （远端**只有 `main`** ⇒ 原来那两条**推 main 时永远不触发**）⇒ 并删掉**从未成功跑过**的
  `emoji-helper.yml`（它只在 release 时跑，而本仓 0 个 release）⇒ 加一条静态守卫钉住。

## 状态

已完成（PR 已提 · **待合并** ⇒ 「推 main ⇒ 两条 workflow 会跑起来」要合并后才验得到）

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `（本单）` | ① `.github/workflows/antd-cli.yml` · `.github/workflows/react-doctor.yml`：`push.branches: [master]` → `[main]`（**只改这一行**，检查内容 / permissions / steps 一个字不动）<br>② `git rm .github/workflows/emoji-helper.yml`（15 行 · 从未成功跑过）<br>③ 新增 `scripts/e2e/workflow-triggers.static.cjs`（66 项断言 · 四组：push 分支只能是 `main` · 两条重触发 workflow 的内容还在 · 僵尸 workflow 不许复活且**无活引用** · 本单不许动的 9 条 workflow 一个都没少）<br>④ `scripts/e2e/deploy-gone.static.cjs`：`OTHER_WORKFLOWS` 里去掉已删掉的 `emoji-helper.yml`（否则那条守卫会红）<br>⑤ `scripts/e2e/README.md` 补新守卫那一行 |

**下一步（具体到文件与命令）**：

```
合并后验证「推 main ⇒ 两条 workflow 跑起来」：
  gh run list --workflow antd-cli.yml --event push -L 3
  gh run list --workflow react-doctor.yml --event push -L 3
（合并前 PR 本身是 pull_request 事件 ⇒ push 触发不会因本 PR 发生）
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只改触发条件，不删这两条 workflow** | 两条检查本身有价值（antd 官方 CLI / React Doctor），只是分支名过时 | 删掉 ⇒ 主分支上再没有 antd 用法扫描 ⇒ 退化到「只有 PR 时才查」 |
| **删 `emoji-helper.yml` 而不是给它补触发** | 本仓 **0 个 release**（`gh api repos/wenanguo/ai-admin-com/releases --jq 'length'` → 0）⇒ 它**从未成功执行过** ⇒ 与 v2.x 删掉的 `preview.yml` / `deploy.yml` 同类僵尸文件 | 给它补触发 ⇒ 新造一条没人要的 release 流程（本单明令禁止） |
| **守卫钉「活引用」，`docs/` 下的记载不算** | issue 明令「不改 `docs/pm/`」（PM 账本）⇒ `docs/pm/log.md` · `roadmap.md` · `drafts/` 里**必须**留着「当初删掉了什么」的记载（与 v2.x 删 `deploy.yml` 时 `docs/notes/` 仍留着它的记载同一口径）⇒ 只把**代码 / 配置 / CI** 里的命中判成失败 | 把 `docs/` 也算进扫描 ⇒ 守卫必然红 ⇒ 要么改 PM 账本（不许）⇒ 要么删掉历史记载（不该） |
| **守卫里那个关键词**不写死**（运行时拼出来） | 跟 `ai-residue-gone.static.cjs` 同一口径 ⇒ 否则守卫自己的源码就成了「活引用」⇒ 自己把自己判红 | 写死 ⇒ 守卫永远红 ⇒ 加了也白加 |
| **「9 条 workflow 未被改动」钉关键内容而不是整份哈希** | 整份哈希要 git 历史（CI 浅克隆拿不到 `origin/main`）⇒ 关键内容（job 名 / 触发条件）够抓「顺手改别人」 | 只钉存在性 ⇒ 别人把 `ci.yml` 的 job 删了也照样绿 |
| **新守卫放 `scripts/e2e/` 下 ⇒ CI 自动覆盖** | issue #396 已把 16 条单项收成一条聚合 `npm run e2e:static`（glob `scripts/e2e/*.static.cjs`）⇒ **不用**改 `ci.yml` 也不用改 `package.json` | 另开一条 npm script ⇒ 两处要同步 ⇒ 迟早漂移 |

## 怎么验

```bash
# 守卫（本单新增）
node scripts/e2e/workflow-triggers.static.cjs

# 全部 static 守卫（27 条 ⇒ 全绿）
npm run e2e:static

# 脚本单测
node --test "scripts/agent/*.test.cjs" "scripts/agent/lib/*.test.cjs" "scripts/e2e/*.test.cjs"

# YAML 语法有效（本地解析器；GitHub 侧看 Actions 页）
python -c "import yaml,glob;[print(f, yaml.safe_load(open(f,encoding='utf-8')) is not None) for f in glob.glob('.github/workflows/*.yml')]"

# 远端确实只有 main
git ls-remote --heads origin | grep master   # → 0 行
```

## 坑与提醒

- ⚠️ **`gh workflow view <file>` 读的是远端（默认分支）那份** ⇒ 合并前看不到本 PR 的改动 ⇒
  合并后再 `gh workflow view antd-cli.yml --ref main` 看得到 `branches: [main]`。
- ⚠️ **守卫的「活引用」扫描会读到 `.git/` 之外的一切文本文件** ⇒ 提交前先跑一遍
  `grep -rn emoji-helper --exclude-dir=.git .` 看命中落在哪（应当只在 `docs/`）。
- ⚠️ **`docs/notes/` 的 INDEX 与实际文件必须一一对应**（守卫 `notes-links.static.cjs` 盯着）
  ⇒ 加了 note 就要补索引行，且索引里的「篇数」是**手写的** ⇒ 加完记得改数（这次 v2：41 → 42）。
- 📌 两条 workflow **不是必过检查**（不在 branch protection 的必需 context 里）⇒
  本单的验收是「**能触发 + 语法有效**」，不是「必须绿」。
