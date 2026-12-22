# AGENTS.md

> ⚠️ **本文件是本仓唯一的一份 agent 指引**（`CLAUDE.md` 只留一行指路，**不含任何正文**）
> ⇒ 改指引**只改这里**，别再维护第二份。

## Project

**AiAdmin monorepo** —— 现在只有前端：

| 目录 | 是什么 | 技术栈 |
| ---- | ------ | ------ |
| `frontend/` | 前端（管理后台） | Umi Max 4 · React 19 · antd 6 · ProComponents 3 |
| `ai/` | **AI 服务**（独立包 · issue #483 · 真调模型 · `POST /chat` + `GET /health`） | Node（ESM `.mjs`）· dsh `0.2.2-rc.5` · 自己的 `DSH_HOME`（**不碰 `~/.dsh`**） |
| `scripts/agent/` | 派活器与它的 dsh 插件（`dsh-plugin/`） | Node（`.cjs`） |

⚠️ **AI 服务（`backend/ai/`）已在 v2.0 删除**（issue #238 · PR #240）⇒
**本仓不再有 AI 服务与 AI 界面** ⇒ 旧代码在 **tag `ai-legacy-v1.5`** + 分支 **`archive/ai-legacy-v1.5`** 里。
⚠️ **AiAdmin 后端（FastAPI）不在这个仓里** —— 独立项目，通过 HTTP / MCP 对话。
⚠️ **依赖各装各的**（`frontend/` 自己一套 npm）⇒ 根目录**没有** node_modules ⇒
husky / lint-staged / commitlint 都用 `frontend/node_modules/.bin/` 里的二进制。
⚠️ **dsh 运行时已搬出本仓**（issue #411）⇒ 那个独立项目**已删除** ⇒ 现在是**全局安装**：
`npm i -g @deepseek-ai/dsh@0.2.2-rc.5` ⇒ 派活器按 `npm root -g` 找它。

## Workflow（★ 干活前先看这里）

**完整流程见 [`docs/process.md`](docs/process.md)** —— 「人提 issue → agent 开发 → 提 PR」。

硬规矩：

1. **不直落 main** ⇒ 一个 issue 一个分支（`feat/<短号>-<关键词>`），完工提 PR。
2. **接手的会话先读 [`docs/notes/INDEX.md`](docs/notes/INDEX.md)** —— 上一棒做到哪、**为什么这么定**。
   （notes 按 milestone 的**代**分在 `docs/notes/{v0,v1,v2,v3,v6,_未归档}/` 六个子目录里 ⇒ 索引里有全部分组与入口。）
   做一条就更新对应的 note（模板：[`docs/notes/TEMPLATE.md`](docs/notes/TEMPLATE.md)）。
3. **规模分级**（`docs/process.md` §3）：小改动不写设计文档；大改造才写 spec + plan。
4. **改动要有测试**；端到端行为要有**入库的**验收脚本（`scripts/e2e/`）。
5. **AiAdmin（FastAPI）是另一个仓** ⇒ 改它要单独提 PR 到那个仓。

## Commands

**根目录（聚合）**：`npm run dev:frontend` · `npm run test` ·
`npm run lint` · `npm run build` · `npm run e2e`

**前端（cd frontend）**：`npm start`（dev+mock）· `npm run dev`（真实后端）·
`npm run build`（utoopack）· `npm run lint`（Biome+tsc）· `npm run test`（Vitest）·
`npx antd lint ./src` · `npm run simple`（**不可逆**）

**dsh 运行时（不在本仓）**：**全局安装** ⇒ `npm i -g @deepseek-ai/dsh@0.2.2-rc.5`
⇒ 派活器按 `npm root -g` 找它（也可用 `DISPATCH_DSH_BIN` 直接指路）。

⚠️ **AI 服务（`backend/ai/`）已删除** ⇒ 它的 `npm run dev` / `build` / `start` / `test` / `typecheck` **都不存在了**。

### 凭据落位（★ 派活用的模型 key）

| 放哪 | 变量名 | 说明 |
| ---- | ------ | ---- |
| **仓根 `.env`**（**已被 gitignore**） | `DISPATCH_API_KEY` | 派活器读它（`scripts/agent/lib/dsh-dispatch.cjs` 的 `loadRepoEnvFile`）⇒ **一处写，派活与本地调试共用一把 key** |

- 兜底：`DEEPSEEK_API_KEY`（DeepSeek 官方）/ `MINIMAX_CN_API_KEY`（MiniMax）⇒ **按手里的 key 自动选路由**。
- ⛔ **真值只落仓根 `.env`** ⇒ **不许**写进任何**被跟踪的文件**（文档 / 代码 / 配置 / 提交信息）。
- ⛔ **不许**把真值写进 issue 正文 · PR 正文 · 日志 · 交接文档。
- ⚠️ **仓根 `.env` 不存在也能派活**：环境变量里有 key 就行（`DISPATCH_API_KEY=… node scripts/agent/dispatch.cjs --issue <号>`）。

## Critical Rules

- **Biome only** — no ESLint, no Prettier. Both `npm run lint` and `npx antd lint ./src` must pass before commit
- **Always `npx antd info <Component>` before writing antd code** — don't guess APIs from memory
- **`npm run simple` is irreversible** — always commit/branch first
- **Conventional commits** required (commitlint enforced)
- **TypeScript strict** · **Node ≥ 24.9**（`node -v` 要 ≥ v24.9.0 · 起因：`@deepseek-ai/dsh` 的 engines 要求）· **`package-lock.json`** (not yarn/pnpm)
- **`.umi` dir is auto-generated** — delete `src/.umi` and restart if dev server acts up
- **技能（`.pi/skills/**`）是提示词** ⇒ 它进模型上下文 ⇒ 走 git 评审，别写凭据
- ⚠️ **我们的代码不许直接依赖 pi**（issue #123 · issue #168）⇒ 依赖清单 / 源码都不许出现 `@earendil-works/pi-*`
  ⇒ ⚠️ **传递依赖里的 `pi-ai` 是预期的**（issue #168：provider 归位给 dsh 自带的 `@deepseek-ai/dsh-llm-pi-ai` ⇒ 它建在 pi-ai 上）
  ⇒ ⚠️ **也不许自研 provider**（`scripts/agent/dsh-plugin/src/provider.js` 不得复活 ⇒ 路由由我们生成补丁喂给 dsh 自带的适配器）
  ⇒ 守卫：`node scripts/e2e/dispatch-dsh.static.cjs`

## Architecture Essentials

### 前端（`frontend/`）

**Config**: `config/config.ts` (defineConfig), `config/routes.ts` (declarative routes). Route `name` → `menu.xxx` i18n key; `access` field gates visibility.

**Convention files** (`src/`): `app.tsx` (runtime config + `getInitialState`), `access.ts` (permissions), `global.tsx` (side effects), `loading.tsx`, `typings.d.ts`.

**Auth**: `getInitialState()` → `GET /api/currentUser`; 401 → redirect login. `access.ts`: `canAdmin = Boolean(currentUser?.is_superuser)`（⚠️ **真后端的字段名是 `is_superuser`** ⇒ `access === 'admin'` 只是 **mock** 的形状，别拿它判权限）。Mock creds: `admin`/`ant.design` or `user`/`ant.design`.

**State**: `useModel('filename')` for global hooks (`src/models/`). `useModel('@@initialState')` for currentUser/settings. ProTable `request` prop for most data loading. `@tanstack/react-query` for complex server state.

**Styling priority**: Tailwind CSS v4 (layout) → antd-style v4 / `createStyles` (theme tokens) → CSS Modules → Less (legacy only).

**Request**: built-in `request` from `@umijs/max`, configured in `src/requestErrorConfig.ts`. Per-page `service.ts` for non-generated APIs.

**i18n**: 2 locales in `src/locales/` (`zh-CN` / `en-US`). `useIntl().formatMessage({ id, defaultMessage })`.

**Mock**: `mock/` (global) + `src/pages/**/_mock.ts` (co-located). Express-style handlers.

**Cloudflare Worker**: `frontend/cloudflare-worker/` — separate Hono app, own `package.json`, not an npm workspace.

### AI 服务（`backend/ai/`）—— **已在 v2.0 删除**

⚠️ **本节只留作历史背景**（issue #238 · PR #240）：`backend/ai/`（AI 服务）**整个目录已删** ⇒
下列结构、命令与守卫**都不存在了**，**别照着做**。

⇒ 想看当时的实现：tag **`ai-legacy-v1.5`** / 分支 **`archive/ai-legacy-v1.5`**。
⇒ 本仓**仍然保留**的 AI 相关资产（**别误删**）：
  - **`.pi/skills/**`**（4 份 `SKILL.md`）—— 提示词，进模型上下文；
  - **`scripts/agent/dsh-plugin/`** —— 派活器的 dsh 插件（把开发流程提示词注册成 dsh 的 prompt section）。

⚠️ **dsh 运行时也不在本仓**（issue #411）⇒ 那个独立项目**已删除** ⇒ 改为**全局安装**
（`npm i -g @deepseek-ai/dsh@0.2.2-rc.5`）⇒ 派活器按 `npm root -g` 找它。

**旧结构（已删，供回忆）**：`src/core/`（session / adapter/dsh / gate / mcp / context）·
`src/plugins/pm/`（PM 适配层与命令目录）· `src/core/routes/`（HTTP 契约）·
`agents/<id>/agent.yaml` · `.pi/skills/`（**已挪到仓根**）。

**旧的守卫（已删）**：`scripts/check-core-purity.cjs` · `scripts/check-core-reuse.cjs` ·
`scripts/check-dsh-boundary.cjs` · `scripts/e2e/ai-subtraction-inventory.static.cjs` 等。
⇒ 派活器现在的守卫是 `node scripts/e2e/dispatch-dsh.static.cjs`。

## 研发循环：两个 Orca bot（★ 唯一流程）

**唯一事实源**：[`docs/flow/研发循环.md`](docs/flow/研发循环.md) —— 冲突时**以它为准**。

本仓只有**一条**研发流程：**人 → 需求人员 → GitHub `ready` 队列 → 开发人员 → PR**。

| 角色 | 形态 | 干什么 | 不干什么 |
| ---- | ---- | ------ | -------- |
| **人** | —— | 说需求 · 拍板排期 · review 高风险 PR | 手写 issue 正文（需求人员写） |
| **需求人员** | Orca bot | 沟通澄清（superpowers `brainstorming`）· 拆需求 · 排版本/能力块 · 写 milestone + issue · 维护 `docs/pm/` · 抽查高风险 PR | ❌ 写产品代码 ❌ 合并 PR ❌ 自造需求 |
| **开发人员** | Orca bot | 领 issue · 设计/实现/自审 · 提 PR · 测试 · 合并 · 关 issue · 删分支 · **自动领下一条** | 决定排期 · 自造需求 · 改别人的 PR |

**GitHub 的 `ready` 队列是唯一事实源**（人掌握「做什么」⇒ 需求人员往 `ready` 里放什么，开发人员就能做什么）。
**触发** = Orca automation「开发循环：定时领活并开发」（**每 30 分钟**一轮）⇒ 人不需要起会话、不需要点命令、不需要派活。

**领活**：`node scripts/agent/pick-next.cjs --claim`（挑 `ready` 里依赖已合并的那一条；`--issue <号>` 指定）。
**状态看板**：`ready` = 可领 · `in-progress` = 在途 · `agent-task` = 给 agent 的活。
**巡检**：`node scripts/pm/check-queue.cjs`（需求侧开单纪律）。

**开发人员的自动续做**：做完一条且收尾干净后，若 `ready` 队列里还有、依赖已满足、且**不是高风险四类**，
就**直接领下一条继续干**（不用每次问人）。必停：高风险四类 / 队列空 / 超范围 / 卡住 / 本 milestone 做完。
详见 [`docs/flow/研发循环.md`](docs/flow/研发循环.md) §5。**人掌握「做什么」** ⇒ 需求人员往 `ready` 里放什么，它就能做什么。

### 硬规矩（两个 bot 都适用）

- ⛔ **不许动 `docs/pm/log.md`**（那是需求人员的账本 ⇒ 只增不改）
- ⛔ **不许删既有测试**（要改就改，不许整块删掉别的 `describe`）
- ⛔ **不许超出 issue「不做」栏的范围**（发现了写进 PR 正文的「范围外的发现」）
- ⛔ **不直落 main**（一个 issue 一个分支 ⇒ 完工提 PR）

### 旧链路的去处（⛔ 别再当主链路用）

- ⚠️ **旧的 pi 斜杠命令（`/pm` / `/dev`）与 `.pi/prompts/` 已退役**（issue #387）
  ⇒ 本仓**不再有第二套研发流程** ⇒ 流程只看 [`docs/flow/研发循环.md`](docs/flow/研发循环.md)。
- ⚠️ **`scripts/agent/dispatch.cjs`（headless dsh 子代理）不再是主链路**
  ⇒ 它保留为**「人工手动派一条 issue」的备用通道**（平时不动它）。

## agent 工作区隔离（worktree）

**一个 agent 一个工作区**，别共用同一个 checkout（实测：共用会互相切分支、互相带文件进提交）。

- 目录在**仓库外**（仓库内的 .worktrees/ 被另一个 agent 删过）
- **名字带角色前缀**（开发 agent ⇒ agent-dev；PM 调度 agent ⇒ agent-pm）⇒ 不会撞车
- 脚本会接好 node_modules（junction）并生成前端类型（max setup）⇒ 新工作区立刻能跑测试
- 合并在**主 checkout** 里跑（merge-pr.cjs 常驻 main）
- 管理脚本：`node scripts/agent/worktree.cjs list|add|remove`

工作区当前位置（示例，**别照抄**，用 `git worktree list` 自己查）：

| 目录 | 分支 | 用途 |
| ---- | ---- | ---- |
| `D:/project/ai-admin-com` | `main` | 主 checkout（**合并脚本常驻这里**） |
| `D:/project/ai-admin-com-worktrees/<角色>-<名字>` | `agent/<角色>-<名字>` | 每个 agent 自己的工作区 |

## AI Skills

本仓带两个项目级技能（`antd`、`pro-upgrade`）⇒ **正文只有一份**，在 [`.agents/skills/`](.agents/skills/)
（Agent Skills 标准位置 ⇒ pi / Claude Code / Codex 等宿主都能发现）：

| 技能 | 正文 |
| ---- | ---- |
| `antd` | [`.agents/skills/antd/SKILL.md`](.agents/skills/antd/SKILL.md) |
| `pro-upgrade` | [`.agents/skills/pro-upgrade/SKILL.md`](.agents/skills/pro-upgrade/SKILL.md) |

⚠️ `.claude/skills/<name>/SKILL.md` 是**指路存根**（给只认 `.claude/` 的宿主用）⇒ **不要在那里改正文**。
升级技能定义：`npx skills add ant-design/ant-design-pro`（装到 `.claude/` 的那份是工具产物，别手改）。

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

---
