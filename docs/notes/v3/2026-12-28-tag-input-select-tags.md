# 项目 / 任务的「标签」字段改成标签输入框（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #607 · PR （本单）
- **一句话**：项目表单 `tags` / 任务表单 `labels` 从「让人手写 JSON 数组的多行输入框」改成 **antd `Select mode="tags"` 标签输入框**（回车建 chip · 点 `x` 删）⇒ ⇒ **表单里的值是 `string[]`** ⇒ ⇒ 进出表单时解析/序列化 ⇒ **请求体形状与改动前完全一致**（后端与 service 层一个字没改）。

## 状态

**已合并**（2026-12-28 合并进 `main`，squash 提交 `d9939cf`；PR #613 · issue #607 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `89781fe` | `frontend/src/components/pm/tagInput.ts`（新 · 序列化/反序列化/规范化）· `tagInput.test.ts`（新）· `ProjectModalForm.tsx` / `TaskModalForm.tsx`（两个标签字段）· 两个表单的测试 · `frontend/e2e/helpers.ts`（新增 `typeTagsInModal`）· `pm-project.spec.ts` / `pm-task.spec.ts` · `scripts/e2e/tag-input.static.cjs`（新守卫） |

**下一步（具体到文件与命令）**：

```
例：以后再加「多值字段」（如参与人 · 分类），复用 components/pm/tagInput.ts 的
    normalize/parse/serialize 三件套，并在 scripts/e2e/ 加一条守卫
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **表单值用 `string[]`，进表单时解析、出表单时序列化** | 后端存的是 **JSON 字符串**（`services/api/pm/project.ts` / `task.ts` 的头注释写明「序列化是表单层的职责，service 原样透传」）⇒ ⇒ 表单里是 chip 数组 ⇒ ⇒ **service 层零改动** | 在 service 层做序列化 ⇒ 要动两个 API 层文件 + 影响所有调用方 |
| **`open: false`（不开下拉）** | ⭐ antd `Select mode="tags"` **开着下拉**时，回车命中的是「候选项」⇒ ⇒ **重复输入同一个标签 = 取消选中（标签被删）**，而不是「只留一个」⇒ ⇒ 关掉下拉后回车走 rc-select 的 **submit** 路径 ⇒ **自动 trim + 自动去重**（正是验收标准要的）⇒ 顺带没有下拉面板挡着「确定」按钮 | 开着下拉 ⇒ 「重复输入只留一个」这条验收**做不到**（用户会以为标签被吃掉了） |
| **`getValueFromEvent` 里再规范化一遍** | antd 的 `Select mode="tags"` 把输入框里的原始文字直接变成 chip（**不 trim、不去重**）⇒ ⇒ 规范化要放在**值进表单 store 之前** ⇒ ⇒ `getValueFromEvent` 正好是那个位置 | 只靠 antd 的 submit 路径 ⇒ 大小写/空格差异仍可能进表单 ⇒ 数据不干净 |
| **空值口径：无标签 ⇒ `null`** | issue 明确「⛔ 别提交 `"[]"` 或 `""`」⇒ ⇒ `"[]"` 会让后端以为「有一组空标签」、`""` 是「一个空字符串标签」⇒ ⇒ 参照本仓同款口径（`AiTaskSplitModal.tsx`：`labels.length > 0 ? JSON.stringify(labels) : null`） | 提交 `""` ⇒ 后端语义变化（项目侧改动前就是 `""` ⇒ **这是本单唯一的一处口径变化**，见下面的「⚠️」） |
| **解析失败一律当空数组（容错）** | 老数据里存过坏 JSON ⇒ ⇒ 弹窗**不许炸**（打不开表单 ⇒ 用户连改都改不了）⇒ ⇒ 坏 JSON 当空数组、用户改完保存就是干净数据 | 抛错 ⇒ 一条脏数据就把整个项目/任务的编辑弹窗卡死 |
| **删掉 `validateTags` / `validateLabels`** | 用户不再手写 JSON ⇒ ⇒ JSON 语法校验**没有意义了**（留着只是死代码 + 误导） | 留着 ⇒ 用户会看到「标签必须是合法的 JSON 数组」这种**已经不可能发生的**报错 |

## 怎么验

```bash
cd frontend

# ① 单测（标签工具 + 项目/任务表单）
npx vitest run src/components/pm/tagInput.test.ts src/components/pm/project src/components/pm/task

# ② e2e（先 build；playwright 跑生产构建产物）
npm run build
npx playwright test e2e/pm-project.spec.ts --workers=2   # 27 passed
npx playwright test e2e/pm-task.spec.ts   --workers=2    # 16 passed

# ③ 类型 + lint + 静态守卫
npx max setup && npx tsc --noEmit && npm run lint
cd .. && node scripts/e2e/tag-input.static.cjs            # 22 项
```

实测（2026-12-28 本机）：

- ① `Test Files 36 passed` / `Tests 347 passed`
- ② `27 passed` + `16 passed`
- ③ `tsc` exit 0 · `lint` **无新增告警**（剩下的 10 条告警**改动前就有**：在 `login4.cjs` / `config.ts` / `TaskModalForm.tsx` 的 `ProForm`·`DictSelect` 未用 import 上 —— 已在 main 上就存在）· 守卫 22 项全绿 · `directory-structure` 166 项全绿

## ⚠️ 口径变化（一处，必须知道）

**项目表单**改动前：无标签时提交的是 **`""`**（空字符串框）⇒ ⇒ 本单**统一成 `null`** ⇒ ⇒ 与 issue 的要求一致（「⛔ 别提交 `""`」）⇒ ⇒ 但这是**相对改动前的一处口径变化** ⇒ ⇒ 后端把 `NULL` 与 `""` 都当「没有标签」⇒ ⇒ **语义等价**，只是更干净。

**任务表单**改动前就是 `null`（`values.labels ?? null`）⇒ ⇒ **口径不变**。

## 坑（下次别再踩）

1. ⛔ **antd `Select mode="tags"` 开着下拉时，回车是「选中/取消候选项」**，不是「创建标签」⇒ ⇒ 要「自由输入 + 回车创建」就 **`open: false`**。
2. ⛔ **antd 不会替你 trim / 去重**（它把输入框原始文字直接变成 chip）⇒ ⇒ 要在 `getValueFromEvent` 里规范化。
3. ⚠️ **`Select mode="tags"` 没有稳定的 testid**（输入框是 `input[role="combobox"]`）⇒ ⇒ 测试里用**按 label 的 locator** ⇒ ⇒ **不要用 `#id`**（antd 的 id 由 uuid 拼出来、首字符是数字 ⇒ 不是合法 CSS 选择器 ⇒ 本仓踩过）。
4. ⚠️ **项目侧的空值口径与任务侧原来不一样**（`""` vs `null`）⇒ ⇒ 本单统一成 `null` ⇒ ⇒ 改这类「前后端字段形状」的表单时，**先看 `toBasePayload` 再动手**。
5. ⚠️ 本仓单测两个已知坑：`vitest-browser-react` 的 **`render()` 必须 await**（否则「全绿但 exit 1」）· `BaseForm` 的 `nanoid()` id **不是合法 CSS 选择器**。

## 关联

- issue #607（本次）· #611（main 上 e2e 月末红 · 同批修的）
