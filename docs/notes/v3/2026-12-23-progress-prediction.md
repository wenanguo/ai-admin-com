# 进度预测（ETA · 基础速率外推 · 前端算 + AI 给说明）（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #525 · PR **#548**
- **一句话**：在项目详情「进度」页签里加一块「**预测**」⇒ **完成率 / 剩余估时 / 基础速率外推全部在前端算**（数据已有 ⇒ 不依赖 AI、不依赖新后端接口）⇒ **AI 只负责把数字讲成人话**（当前进度点评 + 主要风险 + 建议关注点）⇒ ⛔ **不做 P50/P90**（要历史快照 ⇒ 后端）。

## 状态

已完成（待合并）

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `c4ae5bad` | 新增 `frontend/src/components/pm/progress/prediction.ts`（**预测的纯函数**：剩余估时 · 速率 · 还需天数 · 预计完成日 · AI 数字校验） |
| `c4ae5bad` | `health.ts` 补 `computeRemainingEstimateHours()`（**剩余估时的口径收进唯一出处**）+ `TaskLike.created_time` |
| `c4ae5bad` | 新增 `frontend/src/components/pm/progress/ProgressPredictionPanel.tsx`（「预测」区：数字 + AI 说明 + 降级；取数中先显示「—」） |
| `c4ae5bad` | 新增 `frontend/src/services/ai/progressNarrative.ts`（打**相对路径** `/ai-api/chat` + 提示词 + 数字校验 ⇒ 编数字就降级） |
| `c4ae5bad` | `progressData.ts` 装配 `prediction`；`ProgressTab.tsx` 渲染「预测」区 |
| `c4ae5bad` | 单测：`prediction.test.ts`（15 条）· `progressNarrative.test.ts`（10 条）· `ProgressPredictionPanel.test.tsx`（5 条）· `ProgressTab.test.tsx` 加 2 条 |

**下一步（具体到文件与命令）**：

```
开 PR（分支 feat/525-progress-prediction）⇒ 合并后：
  · 想把「已耗时」的基准从「最早任务的创建日」换成「项目 start_date」
    ⇒ 改 frontend/src/components/pm/progress/prediction.ts 的 earliestTaskDate()
    （要一并把项目详情传进来 ⇒ progressData.ts 多取一次项目）
  · 想上 P50/P90 ⇒ 等后端的历史进度快照（本仓做不了）
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **数字全部在前端算**（完成率 / 剩余估时 / 速率 / ETA），AI 只写人话 | PRD §7.6 的降级表：「LLM 不可用 ⇒ 仅 burn-down 外推（无 P50/P90）」⇒ ⇒ 那一档**纯前端可做**（数据已有）⇒ ⇒ 数字**不依赖 AI** | 数字要等 AI ⇒ AI 一挂整块不可用 ⇒ 与降级表相反 |
| **速率 = 已交付实际工时 ÷ 已耗时**；**已耗时 = 今天 − 最早任务的创建日 + 1** | 后端**没有**进度快照表 ⇒ 拿不到「项目真正开始的那天」⇒ ⇒ 只剩一个**诚实的近似**：最早创建的那个任务 | ⚠️ 中途才立项的项目 ⇒ 已耗时被低估 ⇒ ETA 偏乐观（**已写进界面口径与本 note**） |
| **速率算不出来 ⇒ 显示「数据不足，暂无法预测」，绝不给假日期** | issue 的 ⭐ 验收条件；也是 PRD 降级表的精神 | 编一个日期 ⇒ 用户会拿它做决策 ⇒ 比没有更糟 |
| **剩余估时的口径收进 `health.ts`（`computeRemainingEstimateHours`）**，预测与页签都调它 | issue 明写「不许出现第二份算法」；`progress-health-single-source.static.cjs` 盯着 | 两处各算一遍 ⇒ 页签的「剩余估时」与预测的「剩余估时」两个数 ⇒ PM 不信数据 |
| **AI 走 `POST /ai-api/chat`（自由文本），⛔ 不新增 schema、不改 `ai/`** | 本单要的是「一段人话」⇒ ⇒ 自由文本就够 ⇒ ⇒ 「尽量少动 `ai/`」这条边界守住了 | 以后要结构化（点评 / 风险 / 关注点分栏）⇒ 再上 `/chat/structured`（#521 的机制现成） |
| **AI 的数字在**客户端**校验**：文本里每个数字都必须在**前端算出的白名单**里，否则整段降级 | issue 的 ⭐ 验收条件（「AI 返回文本里出现的数字必须等于前端算出来的」）⇒ ⇒ 提示词里说了不算数 ⇒ ⇒ **客户端再查一遍** | 只靠提示词 ⇒ 模型偶尔会自己推一个「大概还剩 90 小时」⇒ 用户看到两个打架的数 ⇒ 宁可不给说明 |
| **日期也查**：AI 只许写「预计完成日」与「今天」这两个日期 | 编日期 = 编数字的变体（把 ETA 提前一周 ⇒ 比编小时数更害人） | 只查数字不查日期 ⇒ 模型把 ETA 改成「下个月中」也能过 |
| **数据不足 ⇒ 不调 AI** | 没什么可讲的 ⇒ 调了也是编（白名单外的数字 ⇒ 必然降级） | 多一次无用的模型调用 |
| **AI 不可用 ⇒ 数字照常显示 + 说明区显示「AI 说明暂不可用」** | issue 的验收条件；PRD §7.6「用户感知（部分功能 / 无感）」 | AI 一挂整块报错 ⇒ 数字这种纯计算的东西也看不到了 |
| **取数中（`loading`）⇒ 预计完成日先显示「—」**，不下「数据不足」的结论 | 快照还没回来时 `prediction` 是 `null` ⇒ 若不区分 ⇒ 页面会先闪一下「数据不足」再变成日期（看起来像“猜错了”） | 用户会以为数据不可用 ⇒ 其实只是在加载 |

## 怎么验

```bash
# ① 前端单测（vitest browser mode）
cd frontend
npx vitest run src/components/pm/progress/ src/services/ai/progressNarrative.test.ts

# ② 静态守卫（含「不许有第二份口径」「浏览器不许直连后端端口」「目录结构」）
cd ..
npm run e2e:static

# ③ lint（Biome + tsc）
cd frontend && npx max setup && npm run lint
```

## 坑与提醒

- ⛔ **别把 `ai/` 改了** —— 本单用自由文本就够；`ai/src/schemas/` 里**不许**加 schema（`ai-structured-schema.static.cjs` 钉着登记表）。
- ⛔ **浏览器测试里不许真打网络** ⇒ `ProgressTab.test.tsx` 里 mock 的是 `@/services/ai/progressNarrative`（白名单式 mock ⇒ 组件树新引的导出要补齐）。
- ⚠️ **数字白名单是「严格」的** ⇒ 模型只要多写一个数字（哪怕写「3 个风险」）⇒ 整段说明降级成「AI 说明暂不可用」⇒ 这是**故意**的（宁可不给说明），但用户会看到「说明有时有、有时没有」⇒ 提示词里已明令「不许写序号 / 不许写别的数字」。
- ⚠️ **`daysRemaining` 减了 `1e-9`** ⇒ 否则浮点误差会把「刚好 58.0 天」进成 59 天（单测钉住 58 天）。
- ⚠️ **已知 flaky（与本单无关）**：`useContentHeight.test.tsx`（整目录并行时偶尔红）· `ProjectTransitionModal.test.tsx` · `PermissionModal.test.tsx` ⇒ **单文件跑稳定**（这两条在 v3.2 / v3.3 的 note 里已登记）。
- 📌 **范围外的发现**：① 「已耗时」用「最早任务创建日」是**近似**（中途立项 ⇒ 偏乐观）⇒ 若后端能给项目的 `start_date`，应换过去；② 项目详情页已有 `project.start_date` 字段（`ProjectOut`），**本单没取**（要多发一次请求 ⇒ 超出本单范围）⇒ 下一单可考虑。
