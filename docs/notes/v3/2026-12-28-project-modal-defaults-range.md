# 项目弹窗：新增默认值 + 开始 / 截止日期合成一个「计划起止」范围框（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #626 · PR （本单）
- **一句话**：项目弹窗（`ProjectModalForm`）① **新增**时给默认值（状态 = 规划中 / 优先级 = 低 / 可见性 = 公开），编辑态不覆盖记录原值；② 「开始日期」「截止日期」两个独立日期框**合成一个「计划起止」范围选择框**（照抄任务表单 issue #327 / 里程碑 #622 的做法）⇒ 表单里只有一个日期控件、回填把两个日期合成一个范围、提交时拆回 `start_date` / `due_date` 两个字段（**后端与 service 层零改动**）。

## 状态

**已合并**（2026-12-28 合并进 `main`，squash 提交 `60c13913`；PR #637 · issue #626 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `60c13913` | `frontend/src/components/pm/project/ProjectModalForm.tsx`：`ProFormDatePicker` ×2 → **一个** `ProFormDateRangePicker name="date_range" label="计划起止"`（`placeholder: ['开始日期','截止日期']` · `style: MODAL_FORM_DATE_PICKER_STYLE` · 必填规则文案合成「请选择计划起止日期」）；`ProjectFormValues` 去掉 `start_date`/`due_date`、加 `date_range?: (string \| null \| undefined)[]`；新增 `toDateRange()`（照抄任务表单 / 里程碑：两个都有 ⇒ `[开始, 截止]`，只有一个 ⇒ **半截** `[开始]`，都没有 ⇒ `undefined`）；`initialValues` 的 `status_code` / `priority_code` / `visibility_code` 改成 `record?.xxx ?? (editing ? undefined : '<默认码>')`（planning / P3 / public）；`date_range: toDateRange(record?.start_date, record?.due_date)`；`toPayload()` 先 `const { date_range, tags, ...rest } = values` ⇒ `start_date: date_range?.[0] ?? ''` + `due_date: date_range?.[1] ?? ''` + `tags: serializeTagList(tags)`（`date_range` **不进提交体**）；`getProjectDetail` 回读状态（#436）与 `owner_id` 默认当前用户（#593）原样保留 |
| `60c13913` | `frontend/src/components/pm/project/ProjectModalForm.test.tsx`：DICTS 的 `module_pm_visibility` 补 `公开/public`；「新增态：有『状态』下拉，且必填」改成断言必填标记（默认已选「规划中」⇒ 不再靠空提交报「请选择状态」）；新增 describe「项目弹窗：新增默认值 + 计划起止范围框（issue #626）」6 条（新增默认三个字段显示 规划中/低/公开 且仍是可选下拉 · 编辑不覆盖显示记录原值 · 只有一个日期控件且是范围框 · 编辑回填两日期 · 提交拆回 `start_date`/`due_date` 且 `date_range` 不漏进提交体 · 不选范围提交报「请选择计划起止日期」） |
| `60c13913` | `frontend/src/components/pm/modalFormLayout.test.tsx`：④ 里「项目：计划开始日期→开始日期、计划截止日期→截止日期」改成「项目：两个日期框合成一个『计划起止』（issue #626）」（钉 `计划起止` 在、旧四 label 不在）；顶部注释同步 #622 / #626 |
| `60c13913` | `scripts/e2e/modal-form-layout.static.cjs`：③ 项目 label 改成 `has: ['计划起止']` / `not: ['开始日期','截止日期','计划开始日期','计划截止日期']`；⑥ 的两条旧 rules 文案循环改成断言项目「请选择计划起止日期」在 + 旧两条不在；**新增第 ⑩ 组 13 条**（不再有 `ProFormDatePicker` · 有 `ProFormDateRangePicker name="date_range"` · label「计划起止」 · 占位文案 · 表单无 `start_date`/`due_date` 字段 · 回填走 `toDateRange` · 提交拆两字段 · `date_range` 不许漏进提交体 · 三个新增默认码各带 `editing ? undefined` 守卫 · `services/api/pm/project.ts` 零改动 + 两字段照旧）⇒ 89 → **103 项** |
| `60c13913` | `frontend/e2e/pm-project.spec.ts`：新增项目那条打开弹窗后先断言默认值（状态 规划中 / 优先级 低 / 可见性 公开）；`pickToday(page,'开始日期')` + `pickToday(page,'截止日期')` → `pickTodayRange(page, '计划起止')`；import 从 `pickToday` 换成 `pickTodayRange` |
| `60c13913` | `scripts/e2e/structure-refs.test.cjs`：③「开始日期」不再命中 `pm-project.spec.ts`（#626 后项目 e2e 也改按「计划起止」）⇒ 改断言命中 `modal-form-layout.static.cjs`；③b「计划起止」补断言命中 `pm-project.spec.ts` |
| `60c13913` | 本 note + `docs/notes/INDEX.md` |

**下一步（具体到文件与命令）**：

```
提交 → 提 PR（Closes #626）→ 等 CI → merge-pr.cjs <pr> --yes
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **新增默认值写成 `record?.xxx ?? (editing ? undefined : '<码>')`** | 新增态 `record` 是 `undefined` ⇒ 落到默认码；编辑态有 `record` ⇒ 用记录里的原值（**不被默认值覆盖**）；万一编辑态记录该字段为空 ⇒ 落到 `undefined` 而不是默认码（不伪造数据） | 只写 `?? 'planning'` ⇒ 编辑一条空状态的记录会被悄悄改成规划中 |
| **必填校验保留，文案合成一句「请选择计划起止日期」** | 原来两个日期框都必填（`ProjectCreateParams` 里 `start_date`/`due_date` 都是必填 string）⇒ 合成一个范围后必须仍必填；两条文案合成一句与 #622 里程碑同款口径（issue 明确「校验文案实现时核对既有规则并说明」）。⚠️ 任务表单的范围框**没有**必填规则 ⇒ 别照抄任务的 `rules` | 不写必填 ⇒ 不选日期也能提交 ⇒ 后端 422 / 脏数据 |
| **`date_range` 纯前端字段，`toPayload` 里先解构掉再 `...rest`** | 原 `toPayload` 是 `...values` ⇒ 加了 `date_range` 后若继续 `...values` 会把 `date_range` 漏给后端（后端不认识它，且 issue 要求 payload 形状不变） | 漏发 `date_range` ⇒ 后端 422 / 契约漂移 |
| **提交缺日期时回退 `''`（不是 `null`）** | `ProjectCreateParams.start_date: string`（required）⇒ `null` 过不了 tsc；必填规则保证正常路径不会走到 `''`（与改动前「required 规则挡住」等价） | 用 `null as unknown as string` 强转 ⇒ 类型撒谎、更难查 |
| **半截范围不补全**（`toDateRange` 只有开始 ⇒ `[开始, undefined]`） | 后端允许只有一个日期；补成 `[开始, 开始]` 会凭空造出一个截止日期（与任务表单 #327 / 里程碑 #622 同款口径） | 编辑一条只有开始日期的项目 ⇒ 截止日期被悄悄写成同一天 |
| **`toDateRange` 复制一份在项目文件里**（不抽公共模块、不动任务 / 里程碑表单） | issue 的「不做」栏明确不动任务 / 风险 / 里程碑表单；跨文件抽公共模块会顺带改其他弹窗 ⇒ 越界 | 抽公共 ⇒ 改动面变大、评审成本高 |
| **旧单测「新增态：有『状态』下拉，且必填」改成断言必填标记**（不是删掉） | 新增默认已选「规划中」⇒ 空提交不再报「请选择状态」⇒ 原断言方式失效，但「状态必填」这件事仍然要钉住 | 整条删 ⇒ 状态必填的回归网没了 |
| **`structure-refs.test.cjs` ③ 改断言 + ③b 补项目 e2e**（不是删掉） | #626 后项目 e2e 也改按「计划起止」定位 ⇒ ③ 里「开始日期 ⇒ 命中 `pm-project.spec.ts`」前提失效；把「开始日期」的命中目标改成守卫里的「不许回来」断言，并把 `pm-project.spec.ts` 挪到 ③b「计划起止」下 | 整条删 ⇒ 结构查询工具少一条验收 |

## 怎么验

```bash
cd frontend

# ① 单测
npx vitest run src/components/pm/project/ src/components/pm/modalFormLayout.test.tsx   # 17 files / 136 passed
npx vitest run src/components/pm/project/ProjectModalForm.test.tsx                     # 18 passed

# ② 类型 + lint
npm run lint

# ③ 静态守卫
cd .. && node scripts/e2e/modal-form-layout.static.cjs                   # 103 项
node --test "scripts/e2e/*.test.cjs"                                     # 8 passed
npm run e2e:static                                                        # 41 个脚本全绿

# ④ 浏览器 e2e（需 build；工作区 junction 过不了 utoopack ⇒ 主 checkout 里跑，见坑 1）
cd frontend && npm run build && npx playwright test e2e/pm-project.spec.ts   # 27 passed
```

实测（2026-12-28 本机）：

- ① `src/components/pm/project/` + `modalFormLayout.test.tsx` **17 files / 136 passed**
- ② `lint`（Biome + tsc）无 error（10 条既有告警）
- ③ `modal-form-layout.static.cjs` **103 项** · `structure-refs.test.cjs` **8 passed** · `e2e:static` **41 个脚本全绿**
- ④ `pm-project.spec.ts` **27 passed**

## 坑与提醒

1. ⚠️ **工作区的 `frontend/node_modules` 是指向主 checkout 的 junction** ⇒ utoopack 解析不过 ⇒ 本地要跑 e2e：**在主 checkout 里 build + 跑 playwright**（把改动源文件 + `e2e/pm-project.spec.ts` 拷过去跑完再 `git checkout --` 还原），或等 CI 跑。同 #578 / #609 / #618 / #622 记的坑。
2. ⚠️ **范围选择器点两次「今天」**：选完开始日期面板**不关**（还在等结束日期）⇒ 第二次点同一格 = 截止日期（单测 / e2e `pickTodayRange()` 都是这么写的）。
3. ⚠️ **范围选择器有 2 个 `<input>`** ⇒ 旧的 `pickToday(page,'开始日期')`（`.ant-picker input` 单数）会 strict-mode violation ⇒ 必须用 `pickTodayRange`。
4. ⚠️ **新增默认值会影响既有用例的断言方式**：默认已选「规划中」⇒ 原来「空提交报请选择状态」的断言不再成立；以后再加默认值要记得先看既有单测。
5. ⚠️ **`modal-form-layout.static.cjs` ⑥ 的 rules 文案断言**：项目的日期文案也合成一句了 ⇒ ⑥ 只剩项目这一处，改 ⑥ 时别把项目新文案的断言顺手删了（新文案在 ⑥ 与 ⑩ 里都有钉）。
6. ⛔ 不要动 `services/api/pm/project.ts`（后端契约零改动，issue 的「不做」栏）；不要动项目列表 / 卡片 / 详情（issue 的「不做」栏）；不要动任务 / 风险 / 里程碑表单。

## 关联

- issue #626（本次）· #327（任务表单同款范围框）· #622（里程碑同款范围框）· #611（`pickTodayRange` 的「今天」定位器修法）· #607（标签输入框）· #436（状态推进）· #593（负责人默认当前用户）
