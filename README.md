# ai-admin-com

> AiAdmin 的 **monorepo**：前端（Umi + React 19 + antd 6）。
>
> **AiAdmin 后端（FastAPI）不在这个仓里** —— 它是独立项目，通过 HTTP / MCP 与这里的服务对话。

```
ai-admin-com/
├── frontend/                 前端（Umi Max 4 + React 19 + antd 6 + ProComponents 3）
│   ├── src/                  页面、组件、服务层
│   ├── config/               路由（config/routes.ts）、代理（config/proxy.ts）
│   ├── e2e/                  Playwright 端到端
│   └── package.json
│
├── dsh/                      独立项目：DeepSeek Harness 运行时（自带 package.json / lock）
├── docker/                   部署（本仓主线：前端静态一个容器）
├── docs/                     文档（流程 · 现状 · 交接 · 排期 · 归档）
├── scripts/                  辅助脚本（agent 工作流 · e2e 验收 · PM 巡检）
│
├── .pi/                      pi 宿主配置：只留 skills/（旧的 prompts/ 已退役）
├── .agents/                  项目级技能正文（antd、pro-upgrade）—— 只有这一份
├── .claude/                  项目级技能的指路存根
├── .github/                  Issue / PR 模板 + CI workflows
├── .husky/                   Git hooks（lint-staged / commitlint）
│
├── AGENTS.md                 ★ 唯一一份 agent 指引（CLAUDE.md 只留指路）
└── package.json              根聚合脚本（dev/test/lint/build/e2e 都从这儿进）
```

⇒ 完整目录清单见 [`docs/directory-structure.md`](docs/directory-structure.md)（每个路径都能 `ls` 验）。

---

## 前置条件

| 需要 | 版本 | 怎么查 |
| ---- | ---- | ------ |
| **Node.js** | **≥ 24.9.0** | `node -v` ⇒ 必须 ≥ `v24.9.0` |
| npm | 10 / 11 都行（lock 是 npm 10 生成的，两者都认） | `npm -v` |

⚠️ **为什么是 24.9**：`@deepseek-ai/dsh`（DeepSeek Harness）的 engines 要求 `node >= 24.9.0`
⇒ 版本太低**根本装不上 dsh** ⇒ 本仓的 **CI（`.github/workflows/`）与两个 Dockerfile 统一用 Node 24**。
⇒ 本地先升 Node 再 `npm install`（`package.json` 的 `engines.node` 也会拦你）。

---

## 快速开始

```bash
# 前端（8000）
cd frontend && npm install && npm run dev
```

或者用根目录的聚合脚本：

```bash
npm run dev:frontend     # 前端
npm run test             # 前端测试
npm run lint             # 前端 lint（biome + tsc）
```

⚠️ **依赖各装各的**（`frontend/` 与 `dsh/` 各一套 npm 依赖）⇒ 根目录**没有** `node_modules` ⇒
husky / lint-staged / commitlint 都用 `frontend/node_modules/.bin/` 里的二进制。

⚠️ **AI 服务（`backend/ai/`）已在 v2.0 删除**（issue #238）⇒ 本仓**不再有 AI 服务与 AI 界面**
⇒ ⚠️ 残留的 AI 聊天页与 AI 元数据表冻结存档也已在 **issue #395** 一并删除（备份：tag `ai-legacy-v1.5`）。

---

## 目录索引（新人 5 分钟版）

| 顶层位置 | 是干什么的 |
| -------- | ---------- |
| `frontend/` | ★ 前端：页面、组件、服务层、路由、i18n、Mock、Playwright e2e（细节见 [`frontend/README.md`](frontend/README.md)） |
| `dsh/` | **独立项目**（自带 package.json / lock）：DeepSeek Harness 运行时 —— 派活器用它跑开发 agent |
| `docker/` | ★ **本仓主线的部署路径**：前端静态（nginx）一个容器；`deploy.sh` 默认只检查、`--yes` 才动手（手册见 [`docker/README.md`](docker/README.md)） |
| `docs/` | 文档总目录：**研发循环（`flow/研发循环.md` —— 流程唯一事实源）**· 现状（`directory-structure.md`）· 流程细节（`process.md`）· 交接（`notes/`）· 排期（`pm/`） |
| `scripts/` | 辅助脚本：`agent/`（领活 · 合并 · 工作区）· `e2e/`（**入库的**端到端验收脚本）· `pm/`（巡检） |
| `.pi/` | pi 宿主配置：**只留技能**（`skills/`）—— 旧的流程提示词（`prompts/`）已随 issue #387 退役 ⇒ 流程见 [`docs/flow/研发循环.md`](docs/flow/研发循环.md) |
| `.agents/` | ★ **项目级技能正文**（`antd`、`pro-upgrade`）—— **只有这一份** |
| `.claude/` | 项目级技能的**指路存根**（给只扫 `.claude/` 的宿主；别在这里改正文） |
| `.github/` | Issue / PR 模板 + CI workflows（lint · 单测 · e2e · 镜像构建 · PR 正文检查） |
| `.husky/` | Git hooks（lint-staged / commitlint） |
| `AGENTS.md` | ★ **唯一一份 agent 指引**（项目结构 · 命令 · 硬规矩 · 研发循环 · 工作区隔离）；`CLAUDE.md` 只留指路 |
| `package.json` | 根聚合脚本（`dev:*` / `test` / `lint` / `build` / `e2e:*`） |
| `biome.json` | 唯一的 lint / 格式化配置（**没有 ESLint、没有 Prettier**） |

### 归档区（**已于 issue #396 删除** ⇒ 只在 git 历史里）

| 原位置（**已删除**） | 是什么 | 现在在哪 |
| ---- | ---- | ---- |
| 上游 Ant Design Pro 的遗留（`docs/legacy/ant-design-pro/`） | **上游 Pro 的 README、cheatsheet、第三方声明、升级计划** | git 历史（`git log -- docs/legacy/`）· 唯一的构建输入 `cheatsheet.*.md` 已搬进 `frontend/src/pages/` |
| 本仓写过但搁置的 M1 规格与原型（`docs/archive/aipm/`） | **M1「AIPM 命令层」**规格与原型（人 2026-11-14 定搁置） | git 历史（`git log -- docs/archive/aipm/`） |
| 本仓写过但已作废的 AI 产品线文档（`docs/archive/ai/`） | **AI 产品线**的清单与架构文档（v2.0 去掉 AI 产品线 · issue #238） | git 历史 · 代码与成果在 tag `ai-legacy-v1.5` + 分支 `archive/ai-legacy-v1.5` |

> 归档 ≠ 依据 ⇒ 现在连归档区本身都没了 ⇒ **历史事实只在 git 里**。

### 两条部署路径（**只定位，不合并**）

- ★ `docker/` —— **本仓主线**（前端静态一个容器）。
- `frontend/cloudflare-worker/` —— 独立的 Hono 应用（演示用 Mock API，有自己的 `package.json`，**不是** npm workspace）。

---

## 两部分怎么配合

```
浏览器 ──► frontend（8000）
              │  /api/**        → AiAdmin 后端（FastAPI，独立项目）
              ▼
        AiAdmin（FastAPI）—— 权威身份、权限码、业务事实源
```

- ⚠️ **AI 服务那一层已在 v2.0 删除** ⇒ `/ai-api/**` 与 `/dsh-admin` 两条代理**已去掉**。
- **技能（`.pi/skills/*/SKILL.md`）是提示词** ⇒ 它们教模型怎么用工具 ⇒
  **加一条能力 = 加一个 markdown**（业务同学自己写）。
- 旧 AI 架构细节只在 git 历史里（`git log -- docs/archive/ai/`）——**已于 issue #396 删除，不能当依据**。

---

## 常用命令

| 命令 | 作用 |
| ---- | ---- |
| `npm run dev:frontend` | 起前端（8000） |
| `npm run test` | 前端测试 |
| `npm run lint` | 前端 lint（biome + tsc） |
| `npm run e2e` | 前端端到端（playwright） |
| `npm run e2e:static` | 静态守卫全跑（`scripts/e2e/*.static.cjs` ⇒ 不需要 docker / 不联网） |
| `npm run build` | 构建前端 |

---

## 文档

| 位置 | 内容 |
| ---- | ---- |
| `AGENTS.md` | ★ agent 指引（唯一一份） |
| `docs/process.md` | 开发流程（人提 issue → agent 开发 → 提 PR） |
| `docs/notes/` | 交接文档（上一棒做到哪、为什么这么定） |
| `docs/directory-structure.md` | 目录结构总览（附核对命令） |
| `frontend/README.md` | 前端自己的说明（模块清单、菜单约定、接口约定） |
| `docs/pm/` | 排期与决定（`roadmap.md` · `log.md`） |
| `docs/superpowers/{specs,plans}/` | 设计与实现计划 |

---

## 两条硬规矩

1. **技能是提示词** ⇒ `.pi/skills/**` 里的内容会进模型上下文 ⇒ 走 git 评审，别写凭据。
2. **改已有数据要人点头** ⇒ 写操作的工具会被闸门拦下，等人在界面上点「同意」（口径只留一份）。
