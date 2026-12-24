# 项目详情页：「我的统计」与「进度」并进「概览」页签（页签 8 → 7）（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #543 · PR （本单）
- **一句话**：项目详情页把**页签之上**那三个「我的统计」框**移进「概览」**，并把**「进度」页签取消**、它的内容**并进「概览」** ⇒ ⇒ **页签从 8 个变 7 个** ⇒ ⇒ 概览自上而下 = 项目基本信息 · 我的统计 · 进度。

## 状态

**已合并**（2026-12-24 合并进 `main`，squash 提交 `8057980`；PR #558 · issue #543 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| （本单） | `frontend/src/pages/module_pm/project/detail.tsx`：删掉页签之上的 `<MyStatsCards />`；`OverviewTab` 扩成三块（基本信息 / **我的统计**（带小标题 + 说明）/ **进度**）；页签数组删掉 `progress` 一项 ⇒ **7 个页签**；其余六个页签的 key、顺序、内容**一字未动**。 |
| （本单） | `frontend/src/pages/module_pm/project/detail.test.tsx`：#491 那条「「进度」是最后一个页签 / 点开「进度」」的用例改成 **#543 版**（7 个页签 · 概览里依次三块 · 我的统计只出现一次且在页签内容里 · 带小标题说明 · AI 使用次数那张卡与说明仍在 · 进度内容限定当前项目）；#493 那条「8 个页签」改成「7 个页签」。 |
| （本单） | `scripts/e2e/progress-health-single-source.static.cjs`：**只改第 ④ 段**（原「「进度」页签加在最后」⇒ 改成「进度内容在概览页签里」）。①②③（**不许有第二份算法** / 口径唯一出处 / `ProgressTab` 自己不实现口径）**一个字没动**。 |
| （本单） | `frontend/e2e/helpers.ts`：加 `mockPmProgressLists(page)`（打桩任务 / 里程碑两个 list ⇒ 概览里的进度不 401）。 |
| （本单） | `frontend/e2e/pm-project.spec.ts`：「渲染项目的概览信息，**懒加载不在进页面时预取子列表**」改成「**子列表仍然懒加载（除了概览里的「进度」）**」；**新增**一条「「进度」内容在「概览」页签里（没有独立的「进度」页签）」。 |
| （本单） | `frontend/e2e/notify-my-stats.spec.ts`：「项目详情页**顶部**渲染出后端给的三个数」改成「**「概览」页签里**渲染出后端给的三个数」⇒ 追加断言：小标题「我的统计」+ 说明「不是本项目的」+ hint「后端暂未统计，恒为 0」仍在。 |
| （本单） | `frontend/e2e/pm-meeting-tab.spec.ts` · `frontend/e2e/pm-risk.spec.ts`：各自的受控页面加 `mockPmProgressLists(page)`。 |

**下一步**：无（本单做完；合并与关 issue 由协调者做）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **「我的统计」保留组件、不改数据源**，只在概览里加小标题「我的统计」+ 说明「这是我个人的统计（我名下的任务），不是本项目的统计。」 | issue 的验收标准明确要求「别让人误读」；数据源仍是 `meStats`（**我**的任务）⇒ 改数据源就变成另一个功能 | 把「我」的数说成项目的数 ⇒ PM 看错数据 |
| **「AI 使用次数」那张卡一张不删**（值恒为 0），hint「后端暂未统计，恒为 0」与组件注释「不许自己算一个 AI 次数糊上去」**保留在 `MyStatsCards.tsx` 里没动** | issue ⭐ 验收项 | 口径说明丢了 ⇒ 下一个人会「顺手算一个」 |
| **进度用 `<ProgressTab projectId embedded />` 原组件复用**，不重写、不搬口径 | #491 的实现与 `health.ts` 的口径都是现成的 ⇒ 重写 = 第二份算法（守卫会红） | 两个页面两个数 ⇒ PM 不信数据 |
| **`progress-health-single-source.static.cjs` 的 ④ 段跟着改**（①②③ 不动） | ④ 段断言的是「进度在**独立页签**里」⇒ 本单**故意**取消那个页签 ⇒ 不改就红 | 守卫变红 ⇒ CI 挂（改 ④ 是「跟着搬位置」，不是「放松口径」） |
| **`project-detail-tab-gap.static.cjs` 一个字没动** | issue ⛔ 明确要求；它断言的那五个页签（overview/milestones/tasks/risks/members）一个没少 ⇒ 天然仍绿 | 动了它就等于「为了让改动过而改守卫」 |
| **e2e 的「懒加载」断言从「四个子列表都是零请求」改成「风险/成员仍是零请求」**（任务/里程碑现在进页面就会拉） | ⚠️ **本单的直接后果**：进度在概览里 ⇒ 概览是**默认页签** ⇒ 进页面就会拉任务 / 里程碑两个 list ⇒ 那两个「零请求」不再成立 | 断言与真实行为不符 ⇒ 要么红、要么把真行为掩盖掉 |
| **给受控页面补 `mockPmProgressLists(page)`**（`pm-meeting-tab` / `pm-risk`） | e2e 的预览服务器把 `/api` 代理到真后端 ⇒ 不打桩 ⇒ **401 ⇒ 全局清登录态并跳登录页** ⇒ 断言全落空 | 别的 spec 的用例被「登出」打断 ⇒ 变成与本单无关的红 |
| **`mockPmProgressLists` 放在 `frontend/e2e/helpers.ts`**（而不是各 spec 自己写） | 一处实现 ⇒ 新 spec 直接调；`mockPmWorkbenchLists` 已经是同一族的东西 | 每个 spec 复制一份 ⇒ 以后改 URL 要改 N 处 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/feat-543/frontend

# ① 单测（详情页 + 概览 + 进度组件）
npx vitest run src/pages/module_pm/project src/components/pm/progress

# ② 类型 + lint
npx tsc --noEmit
npm run lint

# ③ e2e（先 build：playwright 跑生产构建产物）+ 静态守卫
npm run build && npx playwright test e2e/pm-project.spec.ts
cd .. && npm run e2e:static

# ④ 零后端端口字面量（应无命中）
grep -rn "127\.0\.0\.1:31\|:3100" frontend/src frontend/e2e | grep -v "\.umi"
```

## 坑与提醒

- ⚠️ **`npx tsc --noEmit` 报 `'@umijs/max' has no exported member 'request'` ⇒ 是缺 `frontend/src/.umi`（gitignore）⇒ 跑 `npx max setup`**（不是代码改动）。
- ⚠️ **vitest（browser 模式）里 `expect.element(locator).toHaveTextContent(...)` 对「子串」不友好**（实测整串相等才过；传正则也不行）⇒ 本单改用 `expect(el.textContent).toContain('…')`（异步取数的地方再套 `vi.waitFor`）。
- ⚠️ **「我的统计」的取数是异步的** ⇒ 断言值（`0` / `3` / `5`）要 `vi.waitFor`，否则读到的是占位 `-`。
- ⚠️ **本机跑整份 `npx playwright test` 会崩**（Windows 资源 ⇒ 退出码 `1073807364`）⇒ **分批跑**（`--workers=2`，按 spec 分组）⇒ 本单分 6 批跑完（29 + 20 + 19 + 86 + 78 + 36 = **268 条全绿**）。
- ⚠️ **进度进了概览 ⇒ 进详情页就会拉任务 / 里程碑 list** ⇒ **凡是打开 `/pm/project/:id` 的 e2e spec 都要把这两个 list 打桩**（`setupTaskPage` 已经打了；`pm-meeting-tab` / `pm-risk` 本单补了；新 spec 记得调 `mockPmProgressLists`）。
- 📌 **范围外的发现**：概览现在**一屏内容变长**（基本信息 + 三张卡 + 四行口径 + 预测面板）⇒ 详情页整体变高（页签内容区自己滚）⇒ **实测留白与空白带那些守卫仍全绿**（`project-detail-tab-gap.spec.ts` 量到的还是 0px / 12px）⇒ ⇒ 目前**不需要**另开单，但**页面长高了**这件事记在这儿。
