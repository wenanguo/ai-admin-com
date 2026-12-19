# 项目状态推进走 transition 端点（2026-12-19）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #436 · PR #450
- **一句话**：项目状态的变更不再在**普通编辑表单**里随手改 ⇒ 改走**专门的推进入口**
  （选目标状态 + 填变更原因 ⇒ `POST /pm_project/pm_project/transition/{id}`），
  三个入口（列表视图 / 卡片视图 / 项目详情页）都接上，权限门控用**独立权限码**。

## 状态

**已合并**（2026-12-20 合并进 `main`，squash 提交 `49ab933`；PR #450 · issue #436 已关闭）。

> 合并前：代码 + 单测 + e2e 全绿，CI 全绿无 review 意见，由协调者合并。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `dd8e0ee`（Phase 1） | service 的 `transitionProject` + `ProjectTransitionModal` + 编辑弹窗改造（编辑态不渲染状态、提交前重读当前 `status_code`）+ 三组单测 |
| `49ab933`（Phase 2 · 已合进 main） | 三处入口（`ProjectListView` / `ProjectCardView` / `pages/module_pm/project/detail.tsx`）+ e2e 三条用例 + 夹具补权限节点 + 交接文档 + `INDEX.md` |

**Phase 2 逐文件**：

| 文件 | 改了什么 |
| ---- | -------- |
| `frontend/src/components/pm/project/ProjectTransitionEntry.tsx` | **新增**：按钮 + 弹窗的**一对**（`useState` 收在这里）⇒ 卡片视图自己那份源码里**一个 `useState` 都没有**（守卫 `pm-domain-details-filters.static.cjs` 钉着这条） |
| `frontend/src/components/pm/project/ProjectListView.tsx` | 操作列追加「推进状态」按钮（`canTransition` 门控 ⇒ **没码整个不渲染**）· 成功 ⇒ `dataset.reload()` |
| `frontend/src/components/pm/project/ProjectCardView.tsx` | 卡片操作区加「推进状态」入口（同一套门控）· 成功 ⇒ `dataset.reload()`（两个视图共用 `useProjectDataset()` ⇒ 同时刷新）· **没动**共享筛选逻辑 |
| `frontend/src/pages/module_pm/project/detail.tsx` | `Card` 的 `extra` 区（状态 / 优先级 `DictTag` 同一区域）加「推进状态」按钮 · 成功 ⇒ 重拉 `getProjectDetail(id)` · **没动** #336/#346 的间距值 |
| `frontend/e2e/pm-project-fixture.ts` | 菜单树加 **type=3** 节点 `module_pm_project:pm_project:transition`（不进侧边栏）· 加 `pmCurrentUserResponseWithoutTransition()`（深拷贝后摘掉那个节点）· 加 `PROJECT_DETAIL_URL` + `projectDetailResponse` 并在 `setupProjectPage` 里拦详情端点 |
| `frontend/e2e/pm-project.spec.ts` | 新增三条用例（端点断言 / 单条提示 / 无权限不渲染）· 详情端点的常量与信封改成从共享夹具 import（去重） |
| `frontend/e2e/project-workspace.spec.ts` | 补拦详情端点（编辑弹窗提交前会重读状态 ⇒ 不拦它 ⇒ 「写操作之后切视图」那条用例必红） |
| `docs/notes/v2/2026-12-19-项目状态推进transition.md` · `docs/notes/INDEX.md` | 本交接文档 + 索引 |

**下一步（具体到文件与命令）**：

```
合并与关 issue 由协调者做 ⇒ 本单到「PR ready to merge」为止。
合并后补「已合并 + 提交号」到上面「状态」那栏（一个小 PR）。
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| ① **前端不造「合法迁移矩阵」** —— 目标状态取字典 `module_pm_project_status`，只把**当前状态那一个选项置灰** | 后端 `transition_service` 的 docstring 明写「**不校验合法迁移**，只写 audit 日志」⇒ 前端不许比后端多管（前端自造迁移表 ⇒ 后端放行的迁移前端拦住，后端拦的迁移前端放行 ⇒ 两边口径打架） | 前端自作主张 ⇒ 用户在弹窗里被前端拦住一个后端**允许**的迁移 ⇒ 功能比后端还严 ⇒ 需求人以为「后端不让」 |
| ② **编辑提交前重读一次当前 `status_code`**（`getProjectDetail(record.id)`） | 后端 update 是**整对象 PUT**（`ModulePmProjectUpdateSchema` 继承 `CreateSchema` ⇒ `status_code` 必填）⇒ 提交体必须带它；但状态**不在这个表单里改了** ⇒ 带的必须是**当前真实状态**。⛔ 不许直接用弹窗打开时的旧值（`record.status_code`）—— 整对象 PUT 会把**别人刚推进的状态覆盖回去** | 不重读 ⇒ 两个人同时改一个项目 ⇒ 后改的人把先推进的状态**悄悄改回去** ⇒ audit 日志里那次推进像没发生过 ⇒ 白留审计 |
| ③ **失败只弹一条提示**（请求带 `skipErrorHandler: true` ⇒ 全局 errorHandler 不弹）且**不按 `code` 分支** —— 只看后端信封里的 `msg` 文案 | 后端 `ErrorResponse` 的 `code` 是 `RET.EXCEPTION.code`（**不是业务码**）⇒ 按 code 分支等于按「500」分支 ⇒ 全部失败都长一个样。另外「状态未变化」是**用户自己能改**的问题 ⇒ 走黄色 warning 而不是红色 error | 不带 `skipErrorHandler` ⇒ 一次失败弹**红 + 黄两条**（全局一条 + 弹窗一条）⇒ 用户以为是两个错；按 code 分支 ⇒ 「状态未变化」也弹成红色 error ⇒ 用户以为系统坏了 |
| ④ **`transition` 与 `update` 是**两个**权限码** ⇒ 入口**整块不渲染**（不是 disabled） | 「能编辑项目」**不等于**「能推进状态」⇒ 两个门控必须分开。没有这个码 ⇒ **整个按钮不渲染**（不能推进就别给人一个点不动的框）—— 与仓里既有的「详情」入口同一口径 | 用 `update` 顶替 ⇒ 「能改字段的人」也能推进状态 ⇒ 状态流转（会写 audit 日志）没有独立授权 ⇒ 权限模型破洞；做成 disabled ⇒ 用户点了没反应、又不知道为什么 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/feat-436/frontend

# ① 单测（推进弹窗 / 编辑弹窗 / 两个视图 / 详情页 / service）
npx vitest run src/components/pm/project src/pages/module_pm/project src/services/api/pm/project.test.ts

# ② 类型
npx tsc --noEmit

# ③ lint（Biome + tsc）
npm run lint

# ④ e2e（**先 build** —— e2e 打的是生产构建产物）
npm run build && npx playwright test e2e/pm-project.spec.ts e2e/project-workspace.spec.ts
```

两条静态守卫（CI 盯着）：

```bash
cd D:/project/ai-admin-com-worktrees/feat-436
node scripts/e2e/notes-links.static.cjs
node scripts/e2e/directory-structure.static.cjs
```

## 坑与提醒

- ⚠️ **卡片视图不许自己持有 `useState`** —— 守卫 `scripts/e2e/pm-domain-details-filters.static.cjs`
  钉着「卡片视图：没有自己的筛选 `useState`」（#433：两个视图共用一份筛选）⇒
  推进弹窗的状态**必须**收在 `ProjectTransitionEntry` 里 ⇒ 直接在 `ProjectCardView.tsx` 里写
  `useState` ⇒ **这条守卫会红**（本次踩到 ⇒ 改成独立组件，没改守卫）。
- ⚠️ **编辑弹窗提交前会多打一次 `GET .../detail/{id}`**（决策 ②）⇒ **凡是走编辑弹窗的 e2e 夹具都得拦详情端点**，
  否则读失败 ⇒ 不提交 ⇒ 那条用例**必红**（本次踩到：`pm-project.spec.ts` 的「编辑提交 owner_id」与
  `project-workspace.spec.ts` 的「写操作之后切视图」两条 ⇒ 都在夹具里补了详情端点）。
- ⚠️ **权限码**：`module_pm_project:pm_project:transition`（**独立于** `update`）⇒
  e2e 菜单树里**必须有**那个 type=3 节点，否则入口按设计不渲染 ⇒ 用例必红；
  反过来，验「无权限不渲染」的那条用例要**单独**用一份**摘掉该节点**的菜单树
  （`pmCurrentUserResponseWithoutTransition()` ⇒ 深拷贝，不污染共享那份）。
- ⚠️ e2e **对着生产构建**跑 ⇒ 改了前端代码**必须先 `npm run build`**，否则跑的是旧产物。
- ⚠️ `docs/notes/` 的 note **按 milestone 的代分 5 个子目录** ⇒ 本篇属 `v2`（issue #436 的 milestone = v2.30）
  ⇒ 落在 `docs/notes/v2/`，**不是** `docs/notes/` 根目录（根目录只放 `INDEX.md` / `TEMPLATE.md` / `assets/`）。
- ⚠️ 状态字典是**线上码**（`planning` / `active` / …）⇒ 提交体里带的是**码**，不是中文标签
  （「进行中」= `active`）—— e2e 的端点断言就是盯这一条。
- ⛔ 本单**没做**（看到了但不做，见 issue 的「不做」栏）：合法迁移矩阵 · 审批流 · 状态回退 ·
  里程碑 / 任务 / 风险的状态流转。
