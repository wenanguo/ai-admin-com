# PM 工作台（PMO 视角）：KPI + 健康度 + 项目进度概览（2026-12-22）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #490 · PR #495
- **一句话**：给 PMO 一个「我该先管哪个项目」的一页工作台 —— **四张 KPI 卡 + 健康度分档 + 项目进度概览表** ⇒ **纯前端**（只用已有的 list 端点，**不碰后端仓**）。

## 状态

**已合并**（2026-12-22 合并进 `main`，squash 提交 `df30228`；PR #495 · issue #490 已随之关闭）。

> 合并前：页面 + 共享口径纯函数 + 组件单测 + 静态守卫全绿，CI 全绿无 review 意见（macOS 那条只是 runner 排队，非 required check），由协调者合并。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `df30228` | `frontend/src/components/pm/progress/health.ts` —— ⭐ **共享口径纯函数**（`computeDelayRate` / `computeHealth` / `computeMilestoneAchievement` / `computeTaskCompletion` / `pickNearestMilestone` / `KPI_DEFINITIONS` / `HEALTH_RULE_LINES`）⇒ **不依赖 React** ⇒ **#491（项目详情「进度」页签）直接 import 它** |
| `df30228` | `frontend/src/components/pm/dashboard/`：`dashboardData.ts`（取数装配）· `useDashboardData.ts` · `KpiCards.tsx` · `HealthBoard.tsx` · `ProjectProgressTable.tsx` · `Workspace.tsx` |
| `df30228` | `frontend/src/pages/module_pm/dashboard/index.tsx` —— 页面壳 |
| `df30228` | `frontend/config/routes.ts` —— `/pm` 分组下加 `/pm/dashboard`（**故意不写 `name`** ⇒ 侧边栏不会多一个没有 i18n 文案的菜单项） |
| `df30228` | `frontend/src/components/pm/project/ProjectListView.tsx` —— 工具栏加「工作台」按钮；`frontend/src/pages/module_pm/project/detail.tsx` —— 详情页加「← 工作台」回链 |
| `df30228` | 单测：`health.test.ts`（22 条）· `dashboardData.test.ts`（8 条）· `KpiCards.test.tsx` · `HealthBoard.test.tsx` · `ProjectProgressTable.test.tsx` · `Workspace.test.tsx` |
| `df30228` | `scripts/e2e/pm-dashboard.static.cjs` —— 42 条静态断言（随 `npm run e2e:static` 进 CI） |

**下一步（#491 会复用这套口径）**：

```
#491：项目详情页的「进度」页签 ⇒ import @/components/pm/progress/health
     ⇒ 不要再写一套 computeHealth / computeDelayRate
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| ⭐ **口径抽成纯函数放在 `components/pm/progress/health.ts`**（**不是** `#490` 专属目录） | 需求人员要求 #490 工作台与 #491 项目详情「进度」页签**算出同一个数** ⇒ ⇒ 两处各算一套 ⇒ 「同一个项目两个健康度」 ⇒ PM 不信数据 | 两个页面两个数 ⇒ PM 只能信其中一个 ⇒ 整个工作台失去意义 |
| ⭐ **红灯的「到期未完成」用宽限 3 天，延期率分子用宽限 0**（**两个集合，不是同一个**） | 需求人员的裁定原文里两者是同一个集合 ⇒ ⇒ **延期率 > 0 ⇔ 存在到期未完成** ⇒ ⇒ 「无到期未完成」与「0 < 延期率」互斥 ⇒ ⇒ **黄档永不可达**（只有绿 / 红两档）⇒ 已提问并裁定：**红灯的单信号按 PRD-v2 §3.2 的 `at_risk` guard `today > due_date + grace(3d)`**，延期率仍按原裁定（宽限 0，灵敏） | 若照原文实现 ⇒ **黄档永不出现** ⇒ 「三档健康度」名存实亡 ⇒ 用户以为分档坏了 |
| **「延期率灵敏 / 红灯看单个信号」写进界面文案** | 3 个到期未完成但都没超 3 天、总数 10 ⇒ 延期率 30% ⇒ 黄；同样 3 个、总数 7 ⇒ 42.8% ⇒ **红**（大面积轻微延期也是红灯 = 比率优先的意图）⇒ 不解释 ⇒ 用户看到「都没超 3 天却是红灯」会懵 | 用户以为程序算错 ⇒ 不敢用这个页面 |
| **`HEALTH_OVERDUE_GRACE_DAYS = 3` 且注释写明「= PRD-v2 §3.2 的 at_risk guard grace(3d)」** | 这个数字**不是随手拍的** ⇒ 后人改它之前要知道它有出处 | 有人当它是魔数调成 0 ⇒ 黄档静默消失 |
| **「今天」统一按北京时间（Asia/Shanghai）** | 需求人员的补充裁定②（与 PRD §1.3 的 mock 数据一致）⇒ 按浏览器本地时区算 ⇒ 跨时区的同事看到**不同的数** | 同一时刻两个人看到的延期率不一样 ⇒ 争论「谁的数据对」⇒ 没完 |
| **活跃项目数 = `planning` + `active`，`on_hold` 不算，但另给「暂停 N 个」副文案** | 需求人员的裁定 #1（暂停 ≠ 活跃）⇒ 只给活跃数 ⇒ PMO 以为漏了项目 | 「项目不见了」⇒ PMO 不敢信这个页面 |
| **任务完成率用**两次 list **各取 `total`**（⛔ 不拉大 `page_size`） | 后端 `page_size` 上限 100 ⇒ 超了直接 **422** ⇒ 抽样会失真 ⇒ `total` 精确 | 抽样 ⇒ 比率随分页漂移 ⇒ 同一天两次看两个数 |
| **里程碑按 `project_id` 取，并把页翻完（`has_next` 判定 + 10 页上限）** | 一个项目的里程碑可能超 100 条 ⇒ 只取第一页 ⇒ 延期率失真 ⇒ 上限保护 + 显式提示（不静默截断） | 静默截断 ⇒ PMO 看到的健康度是假的（而且他不知道） |
| **工作台的里程碑达成率 / 红灯数 = 活跃项目合计** | 需求人员的验收要「KPI 与页面下方明细自洽」⇒ ⇒ 两处必须同一批项目 | 明细表 10 个项目、KPI 却算了 50 个（含暂停 / 已完成）⇒ PMO 对不上账 |
| **KPI 与明细表**口径不同**时，界面分别写明** | 任务完成率：工作台**全局**口径 · 明细表**按 project_id** 口径（需求人员的裁定 #2）⇒ 不写明 ⇒ 用户以为明细表算错了 | 用户自己「纠正」前端 ⇒ 越改越乱 |
| **取数失败 ⇒ 显示「—」而不是 0** | 0 与「没数据」含义不同（需求人员的要求）⇒ 失败时其余卡照常出数，页面顶部给**一条**提示 | 显示 0 ⇒ PMO 以为「真的没有延期」⇒ 决策基于假数 |
| **路由故意不写 `name`** | 侧边栏菜单**由后端下发** ⇒ 前端自造 `name` 只会多一个**没有 i18n 文案**的菜单项（与 `/ai` 那条同款做法） | 侧边栏出现一个英文 key 的菜单项 ⇒ 还得再动两个 locale 文件 |
| **剩余估时只放「当前值」，⛔ 不做燃尽图** | 燃尽要后端 `module_pm_progress_snapshot` 表 + 每日 cron ⇒ 本单**不碰后端** ⇒ 只放不需要历史的指标，并在界面写明口径 | 画个假燃尽 ⇒ 用户拿它做趋势判断 ⇒ 数据是编的 |

## v3.1 的已知边界（★ 不是 bug · 是既定的范围）

⭐ **交付后侧边栏仍无「PM 工作台」入口** —— 菜单**由后端下发**（`frontend/src/app.tsx` 的 `menuDataRender` 只保留「后端下发且前端注册过」的路径），而那条菜单（`route_path=/pm/dashboard`）在 **AiAdmin 那个仓** ⇒ ⇒ **本单不碰那个仓** ⇒ ⇒ 这是**已知边界，不是漏做**。

⇒ ⇒ 本单的**前端侧缓解**（已做）：

- 项目列表页工具栏的「工作台」按钮（`frontend/src/components/pm/project/ProjectListView.tsx`）；
- 项目详情页标题栏的「← 工作台」回链（`frontend/src/pages/module_pm/project/detail.tsx`）；
- **直接访问 `/pm/dashboard` 也能渲染**（不依赖侧边栏）。

⚠️ 另外两条边界：

- **⛔ 不碰后端仓**（`D:\project\AiAdmin`）⇒ 不新建端点、不改表、不加菜单；
- **⛔ 没有燃尽图**（要后端快照表 + 每日 cron）⇒ 只放「剩余估时当前值」这类**不需要历史**的指标（界面写明口径）。

📌 **「14 天严重逾期」徽章：未做**（加分项，非验收项）—— PRD-v2 §3.2 还有一档 `today > due_date + 14d → missed`，
本单**没有**给项目进度表加「严重逾期」徽章：① 本期界面只给**绿 / 黄 / 红**三档健康度，多一档徽章会把三档说清楚的口径稀释；
② 后端的 `at_risk` / `missed` 是**死字段**（库里恒空）⇒ 任何「严重逾期」都得前端自己算（≈ 再引入一个前端判据 + 一处文案），
本单先把**红灯单信号（宽限 3 天 = PRD 的 `at_risk` guard）**与**延期率（宽限 0）**这两个口径钉死、且两者是**不同集合**这件事说清楚；
③ 要做的话**另开一条单**（前端判定、须在界面上标明「前端判定」）。

## 怎么验

```bash
cd frontend

# 单测（共享口径 + 工作台组件）
npx vitest run src/components/pm/progress src/components/pm/dashboard src/pages/module_pm/dashboard

# 类型 + lint（Biome + tsc）
npx tsc --noEmit
npm run lint

# 静态守卫（本单那条 + 全量）
node ../scripts/e2e/pm-dashboard.static.cjs
npm run e2e:static
```

## 坑与提醒

- ⚠️ **vitest 是 browser 模式**（浏览器里**没有 `process`**）⇒ 测 `dashboardData.ts` 时**必须打桩三个 service 模块**（`@/services/api/pm/{project,task,milestone}`）⇒ 否则 `import '@umijs/max'` 直接炸（`ReferenceError: process is not defined`）。
- ⚠️ **给 `@umijs/max` 加了新的 import（`history` / `Link`）⇒ 既有单测的 mock 要跟着补** ⇒ 漏补 ⇒ `Element type is invalid ... got: undefined`（整页炸，不是断言失败）。本单补了 `src/pages/module_pm/project/detail.test.tsx` 的 `Link` 桩（**只加桩，没删任何用例**）。
- ⚠️ **`Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' })`** 才是「北京时间」的日期部分 ⇒ 别用 `new Date().toISOString().slice(0, 10)`（那是 **UTC** ⇒ 与北京时间差 8 小时 ⇒ 「今天」会算错一天）。
- ⚠️ **里程碑要按 `project_id` 翻完页**（`has_next`）⇒ 项目多时请求数 = 项目数（每个项目一条 list 序列）⇒ 数据量大时慢，但口径不会失真 ⇒ 别为了快而只取第一页。
- ⚠️ **口径文案只有一处**（`KPI_DEFINITIONS` / `HEALTH_RULE_LINES`）⇒ 改文案时**只改那两个常量** ⇒ `scripts/e2e/pm-dashboard.static.cjs` 会盯着「口径不许散落在各组件里」。
