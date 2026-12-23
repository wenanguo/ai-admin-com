# 项目目录结构总览

> **面向新加入的同学与 AI 协作工具** —— 只回答**「东西放在哪」**。
> 怎么干活见 [`../AGENTS.md`](../AGENTS.md)；流程见 [`flow/研发循环.md`](flow/研发循环.md)。
>
> ⚠️ **2026-12-16 重写**（issue #393）：上一版是 monorepo 化之后（2026-11-16）写的
> ⇒ 里面还留着**已删除的 AI 服务**（v2.0 整体删除）、**8 个 locale**（实况 2 个）、
> **8 个前端目录**（其中一半已不存在）等过时写法 ⇒ 本版按**当前实况**逐条核对后重写。
>
> ⭐ **本文档里的每个路径都能用 `ls` 验** ⇒ 由
> [`../scripts/e2e/directory-structure.static.cjs`](../scripts/e2e/directory-structure.static.cjs)
> 在 CI 里逐个 `fs.existsSync` ⇒ **目录被删 / 改名 ⇒ CI 立刻红** ⇒ 文档不许再漂移。

## 技术栈速览

| 层次 | 选型 |
| ---- | ---- |
| 前端框架 | UmiJS Max 4（utoopack / Turbopack 构建）· React 19 · antd 6 · ProComponents 3 |
| 样式 | Tailwind CSS v4 + antd-style + CSS Modules |
| 数据 | @tanstack/react-query + 自建服务层（`frontend/src/services/`） |
| 规范 | TypeScript strict + Biome（替代 ESLint/Prettier） |
| 测试 | Vitest（前端）· node:test（agent 脚本）· Playwright / 静态断言脚本 |
| 运行时 | dsh（DeepSeek Harness）—— **`dsh/` 目录已删除**（issue #411 ⇒ 运行时**已搬出本仓** ⇒ 改为**全局安装**），派活器用它跑开发 agent |
| 后端 | 对接 **AiAdmin（FastAPI，独立项目，不在本仓）** |

⚠️ **本仓没有 AI 服务** —— 它（`backend/ai/`，Express 5 + pi SDK）已在 **v2.0 整体删除**
（issue #238 · PR #240）⇒ 旧代码在 tag **`ai-legacy-v1.5`** / 分支 **`archive/ai-legacy-v1.5`** 里
⇒ 原先的 `backend/prisma-legacy/`（那套 Prisma schema 的冻结存档）已在 **issue #395 删除**
⇒ **本仓现在没有 `backend/` 目录了**（备份：tag `ai-legacy-v1.5`）。

---

## 1. 仓库根目录

| 位置 | 一句话职责 | 在 git 里 |
| ---- | ---------- | --------- |
| `frontend/` | ★ 前端（Umi Max 4 + React 19 + antd 6 + ProComponents 3） | ✅ |
| `docker/` | 部署（本仓主线：前端静态一个容器） | ✅ |
| `docs/` | 文档（流程 · 现状 · 交接 · 排期 · 归档） | ✅ |
| `scripts/` | 辅助脚本（agent 工作流 · e2e 验收 · PM 巡检） | ✅ |
| `.pi/` | pi 宿主配置 —— **只剩 `.pi/skills/`**（4 份技能正文；旧的 `prompts/` 已随 issue #387 退役） | ✅ |
| `.agents/` | ★ 项目级技能正文（antd · pro-upgrade）—— **只有这一份**（`.agents/skills/`） | ✅ |
| `.claude/` | 项目级技能的**指路存根**（给只扫 `.claude/` 的宿主；**别在这里改正文**）—— `.claude/skills/` | ✅ |
| `.github/` | Issue / PR 模板 + CI workflows | ✅ |
| `.husky/` | Git hooks（lint-staged / commitlint） | ✅ |

根目录的**文件**：`AGENTS.md`（★ 唯一一份 agent 指引）· `CLAUDE.md`（只留指路）· `README.md`（人看的门面）·
`package.json`（根聚合脚本）· `package-lock.json` · `biome.json`（唯一的 lint 配置）·
`.commitlintrc.js` · `.lintstagedrc` · `skills-lock.json` · `LICENSE` · `CODE_OF_CONDUCT.md` ·
`.gitignore` · `.dockerignore`

> ⚠️ **依赖各装各的**：`frontend/` 自己一套 `node_modules` ⇒
> **仓根没有 `node_modules`** ⇒ husky / lint-staged / commitlint 的二进制在
> `frontend/node_modules/.bin/` 里。
>
> ⚠️ **dsh 运行时不在本仓**（issue #411）⇒ 它是**全局安装**的
> （`npm i -g @deepseek-ai/dsh@0.2.2-rc.5` ⇒ 装在 `npm root -g` 底下）⇒
> 派活器按 `npm root -g` 找它（也可用 `DISPATCH_DSH_BIN` 直接指路）。

---

## 2. `frontend/` —— 前端

| 位置 | 内容 |
| ---- | ---- |
| `frontend/src/` | 前端源码（约定文件 · 页面 · 组件 · 服务层）⇒ 详见 §3 |
| `frontend/config/` | `routes.ts`（路由表 · 另有 `routes.simple.ts`）· `config.ts` · `proxy.ts` · `defaultSettings.ts` |
| `frontend/mock/` | 本地 Mock（Express 风格） |
| `frontend/e2e/` | Playwright 端到端（`*.spec.ts`） |
| `frontend/tests/` | Vitest 全局 setup 与通用 mock |
| `frontend/types/` | 全局类型声明（`index.d.ts` · `cache/`） |
| `frontend/public/` | 静态资源（图标 · `frontend/public/scripts/loading.js`） |
| `frontend/scripts/` | 前端自己的辅助脚本（i18n 清理 / 模板裁剪 / 连跑 vitest） |
| `frontend/cloudflare-worker/` | **独立的 Hono 应用**（演示用 Mock API）⇒ **不是**本仓主线部署路径，见 §7 |

👉 细节看 [`../frontend/README.md`](../frontend/README.md)。

---

## 3. `frontend/src/` —— ⭐ 业务 vs 模板自带

> **本节是本文档最有价值的部分** —— 目录里**一半是 antd pro 模板自带的演示页**，
> 一半才是本仓的**业务**。改东西前先分清自己在改哪一半。

### 3.1 约定文件（业务）

| 位置 | 是什么 |
| ---- | ------ |
| `frontend/src/app.tsx` | 运行时配置 + `getInitialState`（当前用户 / 设置） |
| `frontend/src/access.ts` | 权限（`canAdmin = Boolean(currentUser?.is_superuser)`） |
| `frontend/src/global.tsx` | 全局副作用 |
| `frontend/src/loading.tsx` | 启动时的加载态 |
| `frontend/src/requestErrorConfig.ts` | 内置 `request` 的错误处理 |
| `frontend/src/typings.d.ts` | 全局类型 |
| `frontend/src/manifest.json` | 应用清单 |
| `frontend/src/auth/` | token / session（`token.ts` · `session.ts`） |
| `frontend/src/menu/` | 菜单适配（`adapter.ts`） |
| `frontend/src/utils/` | 工具（`format.ts` · `chinaDivision.ts` · `appMessage.ts`） |

### 3.2 业务页面（**本仓自己的**）

| 位置 | 是什么 |
| ---- | ------ |
| `frontend/src/pages/module_pm/` | **项目管理**：`frontend/src/pages/module_pm/project/` · `frontend/src/pages/module_pm/milestone/` · `frontend/src/pages/module_pm/task/` · `frontend/src/pages/module_pm/risk/` |
| `frontend/src/pages/module_system/` | **系统管理**：`frontend/src/pages/module_system/dept/` · `dict/` · `log/` · `notice/` · `params/` · `position/` · `role/` · `ticket/` · `user/` |

### 3.3 业务组件（**本仓自己的**）

| 位置 | 是什么 |
| ---- | ------ |
| `frontend/src/components/pm/` | PM 业务组件族：`frontend/src/components/pm/task/` · `project/` · `milestone/` · `risk/` · `gantt/` · `columns/` · `ai/`（**AI 能力的共用骨架**：结构化输出调用 + 字段映射 + 草稿组装 · issue #523） |
| `frontend/src/components/CrudTable/` | 共享 CRUD 脚手架（`useCrudTable` / `useCrudColumns`） |
| `frontend/src/components/DeptTreeSelect/` | 部门树选择 |
| `frontend/src/components/MenuPermissionTree/` | 菜单权限树 |
| `frontend/src/components/TagSelect/` | 标签选择 |
| `frontend/src/components/AntdOperationColumn/` | 操作列（`toAntdOperationColumn`） |
| `frontend/src/components/OfflineBanner/` | 断网横幅 |
| `frontend/src/components/AppMessageBridge.tsx` | antd `message` 与业务提示的桥 |
| `frontend/src/components/ErrorBoundary/` | 错误边界（**改造过**：chunk 加载失败 / 离线可重试） |

### 3.4 服务层（业务）

| 位置 | 是什么 |
| ---- | ------ |
| `frontend/src/services/api/pm/` | PM 的接口（`project.ts` · `milestone.ts` · `task.ts` · `risk.ts` · `paths.ts`） |
| `frontend/src/services/api/system/` | 系统管理的接口（`auth.ts` · `dept.ts` · `dict.ts` · `log.ts` · `notice.ts` · `param.ts` · `position.ts` · `role.ts` · `ticket.ts` · `user.ts`） |
| `frontend/src/services/` | 共享层：`http.ts` · `paginate.ts` · `response.ts` · `types.ts` |
| `frontend/src/services/ai/` | **AI 能力**（`ai/` 包）的调用（`progressNarrative.ts` ⇒ 进度预测的 AI 说明 · 走**相对路径** `/ai-api/…`） |
| `frontend/src/services/demo/` | **模板演示**用的假服务（不接真后端） |

### 3.5 ⚠️ antd pro 模板自带（**演示页 · 不是业务**）

| 位置 | 是什么 |
| ---- | ------ |
| `frontend/src/pages/account/` | 个人中心（`center/` · `settings/`）—— 模板 |
| `frontend/src/pages/chatbot/` | 🚫 **已删除**（issue #395）—— 旧的 AI 对话页（路由 `/chatbot` 与 `menu.chatbot` 一并删除）⇒ 本仓不再有 |
| `frontend/src/pages/dashboard/` | 仪表盘（`analysis/` · `monitor/` · `workplace/`）—— 模板 |
| `frontend/src/pages/exception/` | 403 / 404 / 500 —— 模板 |
| `frontend/src/pages/user/` | 登录 / 注册 —— 模板（**登录是入口 · 保留**） |
| `frontend/src/pages/Welcome.tsx` | 欢迎页 —— 模板 |
| `frontend/src/pages/Admin.tsx` | 管理页 —— 模板 |
| `frontend/src/components/ArticleListContent/` | 列表内容块 —— 模板 |
| `frontend/src/components/AvatarList/` | 头像列表 —— 模板 |
| `frontend/src/components/HeaderDropdown/` | 顶栏下拉 —— 模板 |
| `frontend/src/components/RightContent/` | 顶栏右侧（头像 / 语言 / 版本）—— 模板 |
| `frontend/src/components/StandardFormRow/` | 表单行 —— 模板 |

> ⚠️ **已删除**（2026-12-16 · issue #396）：模板演示页（路由、菜单、页面一起删了）—— `frontend/src/pages/form/` · `frontend/src/pages/list/` · `frontend/src/pages/profile/` · `frontend/src/pages/result/` · `frontend/src/pages/table-list/` ⇒ 只在 git 历史里（`git log -- frontend/src/pages/form/`）。
> ⚠️ **`frontend/src/pages/dashboard/` 保留**（人 2026-12-16 拍板）—— 它是登录后的默认首页。

### 3.6 i18n

| 位置 | 是什么 |
| ---- | ------ |
| `frontend/src/locales/` | ⚠️ **只有 2 个 locale**：`zh-CN/` + `en-US/`（各有 `zh-CN.ts` / `en-US.ts` 汇总入口与 7 个消息文件） |

⇒ 上一版写的「**8 个语言包**」是模板自带的说法 ⇒ **实况只有 2 个**。

---

## 4. `scripts/` —— 派活器与验收脚本

| 位置 | 内容 |
| ---- | ---- |
| `scripts/agent/` | 派活器：`pick-next.cjs`（领活）· `merge-pr.cjs`（合并 + 删分支）· `worktree.cjs`（工作区）· `dispatch.cjs`（**人工手动派活的备用通道**） |
| `scripts/agent/lib/` | 派活器的公共件（`dsh-dispatch.cjs` · `exec.cjs` · `deps.cjs` · `task-message.cjs`） |
| `scripts/agent/dsh-plugin/` | 派活器的 dsh 插件（`src/` · `profile.patch.yml`） |
| `scripts/e2e/` | 端到端验收脚本（**入库**，`*.static.cjs` 只读文件断言 ⇒ 没 docker 也能跑） |
| `scripts/pm/` | PM 巡检（`check-queue.cjs`） |

> ⚠️ **dsh 运行时不在本仓**（issue #411）⇒ `dsh/` 那个独立项目**已删除**
> ⇒ 运行时改为**全局安装**：`npm i -g @deepseek-ai/dsh@0.2.2-rc.5`
> ⇒ 派活器（`scripts/agent/lib/dsh-dispatch.cjs`）按 `npm root -g` 找它。

---

## 5. `docs/` —— 文档

| 位置 | 内容 | 性质 |
| ---- | ---- | ---- |
| `docs/directory-structure.md` | 本文件 | **现状** |
| `docs/flow/研发循环.md` | **研发流程的唯一事实源**（两个角色 · 技能分配 · 触发器） | **事实源** |
| `docs/process.md` | 一条 issue 从提出到合并的流水线细节 | 事实源 |
| `docs/notes/` | 交接文档（上一棒做到哪、为什么这么定）· **按 milestone 的「代」分 5 个子目录**（`docs/notes/v0/` · `docs/notes/v1/` · `docs/notes/v2/` · `docs/notes/v6/` · `docs/notes/_未归档/`）· 总索引 `docs/notes/INDEX.md` · 模板 `docs/notes/TEMPLATE.md` | 交接 |
| `docs/pm/` | 需求侧：`roadmap.md`（规划事实源）· `log.md`（决定与理由）· `drafts/`（开单草稿）· `docs/pm/tasks/` | 排期 |
| `docs/superpowers/specs/` | 设计文档（大规模改造用） | 历史记录 |
| `docs/superpowers/plans/` | 实现计划（大规模改造用） | 历史记录 |

> ⚠️ **已删除**（2026-12-16 · issue #396）：归档区两个目录 —— `docs/legacy/`（上游 Ant Design Pro 的遗留，含 `docs/legacy/ant-design-pro/`）与 `docs/archive/`（本仓写过但搁置/作废的，含 `docs/archive/ai/` · `docs/archive/aipm/`）⇒ **只在 git 历史里**（tag `archive/pre-v2.26-cleanup` · 分支 `archive/ai-legacy-v1.5`）⇒ `docs/legacy/ant-design-pro/` 里唯二的构建输入（cheatsheet）已搬进 `frontend/src/pages/`。

---

## 6. 两条部署路径（**只定位，不合并**）

| 路径 | 定位 | 用法 |
| ---- | ---- | ---- |
| `docker/` | ★ **本仓主线**：前端静态（nginx）一个容器 | `docker/deploy.sh`（默认只检查，`--yes` 才动手）· 手册见 [`../docker/README.md`](../docker/README.md) |
| `docker/web/` | 前端镜像（`Dockerfile` · `nginx.conf` · `templates/` · `snippets/`） | 被 `docker/docker-compose.yaml` 引用 |
| `frontend/cloudflare-worker/` | 独立的 Hono 应用（演示用 Mock API），**有自己 `package.json`，不是 npm workspace** | `wrangler` 单独部署 |

⚠️ 两者**互不替代**，也不在本仓内合并。

---

## 7. ⚠️ 本地才有的东西（**不进 git**）

| 位置 | 是什么 | 为什么不在 git |
| ---- | ------ | -------------- |
| `frontend/node_modules/` | 前端 npm 依赖 | 太大 ⇒ 按 lock 装 |
| `frontend/dist/` · `frontend/dist-dev/` | 构建产物 | 每次构建重新生成 |
| `frontend/src/.umi/` | Umi 自动生成的类型与临时产物 | 每次 dev / build 重新生成 |
| `.scratch/` | 一次性脚本与草稿（**不入库**） | 临时的 ⇒ 验收脚本才要进 `scripts/e2e/` |
| `.scratch-*` | PM 临时文件（PR 正文草稿等） | 临时的 |
| `**/.env` · `**/.env.local` | 本地环境变量 | ⚠️ **可能含凭据** |

> ⚠️ **`.umi` / `dist` 这类生成物不要手改** —— 改了也会被下一次构建覆盖。

---

## 8. 怎么核对「本文档与实际一致」

```bash
# ① 顶层清单（对照本文档 §1）
git ls-files | awk -F/ 'NF==1' | sort   # 顶层**文件**
ls -A | grep -v '^\.git$'               # 顶层**目录**（含未跟踪的本地目录）

# ② 前端 src 的内容（对照 §3）
ls frontend/src frontend/src/pages frontend/src/components frontend/src/locales frontend/src/services

# ③ 本文档点名的路径是否都还在（逐个验，缺一个就说明文档过期了）
for p in frontend docker docs scripts .pi/skills .agents/skills .claude/skills \
         frontend/src frontend/src/pages/module_pm frontend/src/pages/module_system \
         frontend/src/components/pm frontend/src/services/api/pm frontend/src/services/api/system \
         frontend/src/locales/zh-CN frontend/src/locales/en-US \
         docs/flow docs/pm docs/notes docs/superpowers/specs docs/superpowers/plans \
         scripts/agent scripts/agent/lib scripts/agent/dsh-plugin scripts/e2e; do
  [ -e "$p" ] && echo "✓ $p" || echo "✗ 缺失 $p"
done
```

⇒ 改了目录结构 ⇒ **改完顺手跑一遍 ③**，不一致就更新本文件（别让文档漂移）。

⇒ ⭐ **不用手动跑** —— CI 每次 PR 都会跑
[`../scripts/e2e/directory-structure.static.cjs`](../scripts/e2e/directory-structure.static.cjs)
（它把本文档里点名的路径逐个 `fs.existsSync` ⇒ 少一个就红）。

---

## 9. 给新同学的三条实践要点

1. **加页面的顺序**：建 `frontend/src/pages/<component_path>/index.tsx` → `frontend/config/routes.ts` 注册路由
   → `frontend/src/services/api/<模块>/` 加 service → AiAdmin 后端菜单表补 `route_path` / `component_path`。
2. **不要动** `frontend/dist/` · `frontend/dist-dev/` · `frontend/src/.umi/`（自动生成）
   ⇒ 改业务请改 `frontend/src/`。
3. **技能正文只有一份**（`.agents/skills/`）⇒ 别在 `.claude/skills/` 里改正文（那是指路存根）。
