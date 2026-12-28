# 里程碑弹窗：开始 / 截止日期合成一个「计划起止」范围选择框（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #622 · PR #629
- **一句话**：里程碑弹窗（`MilestoneModalForm`）的「开始日期」「截止日期」两个独立日期框**合成一个「计划起止」范围选择框**（照抄任务表单 issue #327 的做法）⇒ 表单里只有一个日期控件、回填把两个日期合成一个范围、提交时拆回 `start_date` / `due_date` 两个字段（**后端与 service 层零改动**）。

## 状态

**已合并**（2026-12-28 合并进 `main`，squash 提交 `b56929e8`；PR #629 · issue #622 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `7e833dda` | `frontend/src/components/pm/milestone/MilestoneModalForm.tsx`：`ProFormDatePicker` ×2 → **一个** `ProFormDateRangePicker name="date_range" label="计划起止"`（`placeholder: ['开始日期','截止日期']` · `style: MODAL_FORM_DATE_PICKER_STYLE` · 必填规则文案合成「请选择计划起止日期」）；`MilestoneFormValues` 去掉 `start_date`/`due_date`、加 `date_range?: (string \| null \| undefined)[]`；新增 `toDateRange()`（照抄 `TaskModalForm.tsx`：两个都有 ⇒ `[开始, 截止]`，只有一个 ⇒ **半截** `[开始]`，都没有 ⇒ `undefined`）；`initialValues` 改为 `date_range: toDateRange(record?.start_date, record?.due_date)`；`onFinish` 先 `const { date_range, deliverables, ...rest } = values` ⇒ 提交体 `...rest` + `start_date: date_range?.[0] ?? ''` + `due_date: date_range?.[1] ?? ''`（`date_range` **不进提交体**） |
| `7e833dda` | `frontend/src/components/pm/milestone/MilestoneModalForm.test.tsx`：新增 `pickRangeToday()` 助手；新增 describe「计划起止是一个范围选择器（issue #622）」4 条（只有一个日期控件 · 编辑回填两日期 · 只有开始日期 ⇒ 半截回填 · 必填校验「请选择计划起止日期」）；既有 2 条提交用例补 `start_date`/`due_date` 断言与 `not.toHaveProperty('date_range')`（9 passed） |
| `7e833dda` | `frontend/src/components/pm/modalFormLayout.test.tsx`：④ 里「项目/里程碑」那条改成只剩「项目」（里程碑的日期已合成范围框）；新增「里程碑：两个日期框合成一个『计划起止』（issue #622）」（13 passed） |
| `7e833dda` | `scripts/e2e/modal-form-layout.static.cjs`：③ 里程碑 label 改成 `has: ['计划起止']` / `not: ['开始日期','截止日期','计划开始日期','计划截止日期']`；⑥ 的旧 rules 文案循环只留「项目」；**新增第 ⑨ 组 10 条**（不再有 `ProFormDatePicker` · 有 `ProFormDateRangePicker name="date_range"` · label「计划起止」 · 占位文案 · 表单无 `start_date`/`due_date` 字段 · 回填走 `toDateRange` · 提交拆两字段 · `date_range` 不许漏进提交体 · 必填文案「请选择计划起止日期」· `services/api/pm/milestone.ts` 零改动 + 两字段照旧）⇒ 79 → **89 项** |
| `7e833dda` | `frontend/e2e/pm-milestone.spec.ts`：新增里程碑那条的 `pickToday(page,'开始日期')` + `pickToday(page,'截止日期')` → `pickTodayRange(page, '计划起止')`（复用 #611 修过的定位器）；import 从 `pickToday` 换成 `pickTodayRange` |
| `7e833dda` | 本 note + `docs/notes/INDEX.md` |

**下一步（具体到文件与命令）**：

```
提交 → 提 PR（Closes #622）→ 等 CI → merge-pr.cjs <pr> --yes
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **必填校验保留，文案合成一句「请选择计划起止日期」** | 原来两个日期框都必填（后端 `MilestoneCreateParams` 里 `start_date`/`due_date` 都是必填 string）⇒ 合成一个范围后必须仍必填；两条文案合成一句是 issue 允许的口径（「如请选择计划起止日期」）。⚠️ 任务表单的范围框**没有**必填规则（任务日期可空）⇒ 别照抄任务的 `rules` | 不写必填 ⇒ 不选日期也能提交 ⇒ 后端 422 / 脏数据 |
| **`date_range` 纯前端字段，`onFinish` 里先解构掉再 `...rest`** | 原实现是 `...values` ⇒ 直接把表单值全量发出去；加了 `date_range` 后若继续 `...values` 会把 `date_range` 漏给后端（后端不认识它，且 issue 要求 payload 形状不变） | 漏发 `date_range` ⇒ 后端 422 / 契约漂移 |
| **提交缺日期时回退 `''`（不是 `null`）** | `MilestoneCreateParams.start_date: string`（required）⇒ `null` 过不了 tsc；必填规则保证正常路径不会走到 `''`（与改动前「required 规则挡住」等价） | 用 `null as unknown as string` 强转 ⇒ 类型撒谎、更难查 |
| **半截范围不补全**（`toDateRange` 只有开始 ⇒ `[开始, undefined]`） | 后端允许只有一个日期；补成 `[开始, 开始]` 会凭空造出一个截止日期（与任务表单 #327 同款口径） | 编辑一条只有开始日期的里程碑 ⇒ 截止日期被悄悄写成同一天 |
| **`toDateRange` 复制一份在里程碑文件里**（不抽公共模块、不动任务表单） | issue 的「不做」栏明确不动任务 / 风险表单日期；跨文件抽公共模块会顺带改 `TaskModalForm.tsx` ⇒ 越界 | 抽公共 ⇒ 改动面变大、评审成本高 |
| **`modalFormLayout.test.tsx` 的「项目/里程碑」用例拆成「项目」+ 新增里程碑范围用例**（不是删掉） | 那个 describe 是「长 label 已缩短」的回归网；里程碑的 label 语义变了（不再有「开始日期」表单项）⇒ 该条只对项目成立，里程碑另立一条钉新行为 | 整条删 ⇒ 项目那半边的回归网也没了 |

## 怎么验

```bash
cd frontend

# ① 单测
npx vitest run src/components/pm/milestone/MilestoneModalForm.test.tsx   # 9 passed
npx vitest run src/components/pm/modalFormLayout.test.tsx                # 13 passed

# ② 类型 + lint
npm run lint

# ③ 静态守卫
cd .. && node scripts/e2e/modal-form-layout.static.cjs                   # 89 项
npm run e2e:static                                                        # 41 个脚本全绿

# ④ 浏览器 e2e（需 build；工作区 junction 过不了 utoopack ⇒ 主 checkout 里跑，见坑 1）
cd frontend && npm run build && npx playwright test e2e/pm-milestone.spec.ts   # 13 passed
```

实测（2026-12-28 本机）：

- ① `MilestoneModalForm.test.tsx` **9 passed**；`modalFormLayout.test.tsx` **13 passed**
- ② `lint`（Biome + tsc）无 error（10 条既有告警）
- ③ `modal-form-layout.static.cjs` **89 项** · `e2e:static` **41 个脚本全绿**
- ④ `pm-milestone.spec.ts` **13 passed**

## 坑与提醒

1. ⚠️ **工作区的 `frontend/node_modules` 是指向主 checkout 的 junction** ⇒ utoopack 解析不过 ⇒ 本地要跑 e2e：**在主 checkout 里 build + 跑 playwright**（把改动源文件 + `e2e/pm-milestone.spec.ts` 拷过去跑完再 `git checkout --` 还原），或等 CI 跑。同 #578 / #609 / #618 记的坑。
2. ⚠️ **范围选择器点两次「今天」**：选完开始日期面板**不关**（还在等结束日期）⇒ 第二次点同一格 = 截止日期（单测 `pickRangeToday()` / e2e `pickTodayRange()` 都是这么写的）。
3. ⚠️ **范围选择器有 2 个 `<input>`** ⇒ 旧的 `pickToday(page,'开始日期')`（`.ant-picker input` 单数）会 strict-mode violation ⇒ 必须用 `pickTodayRange`。
4. ⚠️ **`MilestoneModalForm.test.tsx` 里的 `userEvent.type` / nanoid id / pointer 事件三坑**照旧（见 #618 note）—— 写值用 `setInputValue`、开下拉用 `pointerdown`+`mousedown`+`click`、日期面板取最后一个可见的（`visiblePickerToday()`）。
5. ⚠️ **`modal-form-layout.static.cjs` ⑥ 的 rules 文案断言**：里程碑的日期文案已变 ⇒ 只留「项目」两条旧文案（里程碑的新文案在 ⑨ 里钉着）；改 ⑥ 时别顺手把「项目」那两条也删了。
6. ⛔ 不要动里程碑列表的列 / 展开子表 / 筛选 / 详情抽屉（issue #622 的「不做」栏）；`MilestoneDetailDrawer` 的 `dateRange()` 展示不受影响。

## 关联

- issue #622（本次）· #327（任务表单同款范围框）· #611（`pickTodayRange` 的「今天」定位器修法）· #618（同一弹窗的字段顺序 / 隐藏所属项目）
