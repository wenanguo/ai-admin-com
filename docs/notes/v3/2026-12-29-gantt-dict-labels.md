# 甘特图：状态/优先级两列显示中文（字典后到的时序 bug）（2026-12-29）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #663 · PR #668
- **一句话**：甘特视图的「状态」「优先级」两列显示**中文**（与列表/看板口径一致）⇒ 不再显示 `todo` / `P3` 这类线上码；根因是**列模板在 dhtmlx init 时把当时的字典闭包固化了**（字典异步后到 ⇒ 模板里那张空表一直在）。

## 状态

**已合并**（PR #668 · issue #663 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `feat(frontend): 甘特的状态/优先级两列显示中文` | `frontend/src/components/pm/gantt/GanttChart.tsx`：① 新增 prop **`labelsLoading`**（字典还在加载中 ⇒ 那两列显示「**-**」，⛔ 不闪线上码）② 新增模块级 **`resolveText(labels, loading, kind, code)`**（加载中 ⇒ 「-」；查不到 ⇒ **回退线上码**，与列表一致；分组行无码 ⇒ 「-」）③ **列模板改成「每次渲染都问一次」** —— `buildColumns` 的第一个参数从「labels 快照」改成 **解析器** `GanttTextResolver`（模板里读 `labelsRef.current` / `labelsLoadingRef.current` ⇒ **永远是最新的字典**）④ 字典变化那个副作用里**重建列模板**：`inst.config.columns = buildColumns(...)` → `inst.setSizes()` → `inst.render()`（⭐ **实测有效**，见下） |
| 同上 | `frontend/src/components/pm/task/TaskGantt.tsx`：把字典的 **loading** 传下去（`useDictOptions` 本来就返回 `{ options, loading }`）⇒ `labelsLoading={statusLoading \|\| priorityLoading}` |
| 同上 | `frontend/src/components/pm/gantt/GanttChart.test.tsx`：**新增 2 条** —— 「**字典后到** ⇒ 状态/优先级从线上码变成中文」（先挂载空 labels ⇒ 再 rerender 真 labels ⇒ 断言中文且**不再有线上码**）· 「**字典还在加载中** ⇒ 那两列显示「-」（不闪线上码）」 |
| 同上 | `frontend/e2e/pm-task-gantt.spec.ts`：**新增 1 条**（状态/优先级两列渲染出来是中文，**不是** `in_progress`/`todo`/`backlog`/`P1`/`P0`）；`frontend/e2e/pm-gantt-fixture.ts`：① 新增 **`priorityDictResponse`** 并给优先级字典**单独一条路由**（原来那条通配返回的是**状态**字典 ⇒ 优先级线上码查不到 ⇒ 只能回退线上码）② 新增夹具选项 **`dictDelayMs`**（造「字典后到」那个场景） |

**下一步（具体到文件与命令）**：

```
本单已完结。若以后甘特再加一列字典文案：
  1. buildColumns 的模板里用 resolveText（不要把字典快照进闭包）
  2. 要「加载中显示 -」的列 ⇒ 给它加上 labelsLoading 那一套
  3. 夹具里那条字典通配只返回**状态**字典 ⇒ 新字典类型要单独给一条路由
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **模板改成「解析器」而不是「字典快照」** | 模板闭包把 init 时那张（空的）表固化了 ⇒ 字典后到就永远查不到 ⇒ **解析器每次渲染都问一次最新的 refs** ⇒ `render()` 一次就够，**不必重建网格、不必重建实例** | 又要靠「重建列模板」才能刷新 ⇒ 一旦忘了重建就回退成线上码（且没有报错） |
| **同时保留「重建列模板」那条路**（双保险） | ⭐ **实测有效**：dhtmlx init 之后重建 `config.columns` 再 `render()` ⇒ 单元格**确实会用新模板重画**（⇒ 文件里原来那句「之后再改 columns 会被忽略」对 **cell 模板**而言**不准确** ⇒ 已更正注释） | 只有一条路时，那条路失效就无解 |
| **`resolveText` 里「加载中 ⇒ 「-」；查不到 ⇒ 线上码」** | 人 2026-12-29 拍板：加载中显示「-」（⛔ 不闪 `todo`/`P3`），而**失败**时沿用列表口径（回退线上码）⇒ 两个语义**必须分开**（加载中 ≠ 失败） | 把两者混成一种 ⇒ 要么闪线上码、要么失败时也空着 |
| **`labelsLoading` 用 prop 传进来**（而不是组件自己拉字典） | 字典是 `TaskGantt` 拉的（`useDictOptions`）⇒ 甘特组件不该自己再拉一遍 ⇒ 由上层把 `loading` 传下来 | 组件里再拉一次 ⇒ 两份请求、两份状态 |
| **优先级字典在夹具里单独给一条路由** | 夹具原来那条通配（`**/dict/data/info/**`）返回的是**状态**字典 ⇒ 优先级线上码（P0/P1…）查不到 ⇒ **回退线上码** ⇒ e2e 根本测不到优先级那一列 | e2e 断言优先级是中文 ⇒ 永远红（或只能断言状态那一列） |
| **e2e 按「列位置」取单元格** | ⛔ **实测**：dhtmlx 的单元格**没有列名 class**（只有 `gantt_cell` 与 `gantt_cell_tree`）⇒ 第 3 格 = 状态 · 第 4 格 = 优先级（顺序：标题·负责人·状态·优先级·起止·操作） | 按 `.gantt_cell_status` 找 ⇒ 永远找不到（实测为空） |

### ⭐ 实测结论（issue #663 特别要求写清：**不许写没验过的断言**）

1. **重建列模板有效** —— dhtmlx init 之后 `inst.config.columns = buildColumns(...)` + `inst.render()` ⇒ 单元格**确实用新模板重画**（把模板换成带新字典的版本 ⇒ 状态列立刻变中文）。
   ⇒ ⇒ 文件里「之后再改 columns 会被忽略」那句注释**对 cell 模板而言不准确** ⇒ 已改成实测更正。
2. ⚠️ **但这个 bug 会被「容器宽度变化」掩盖** —— `applyGridWidth`（宽度变化时）**也会重建列模板**，而且它用的是**当前**的字典 ⇒ 只要字典到达后**宽度变过一次**，旧实现也会变绿。
   ⇒ ⇒ **实测**：浏览器 e2e 里把字典延迟 5s，**旧实现照样变中文**（因为字典到达后工具栏宽度变了 ⇒ 触发了重建）⇒ ⇒ **e2e 这条断言（最终态是中文）在旧实现下也绿** ⇒ ⇒ **时序这条只能靠单测钉**（单测「先空后有」在旧实现下**必红**，实测红 2 条）。
   ⇒ ⇒ 这也解释了**人为什么只在「刷新后直接进甘特视图」时看到线上码**：那一次**宽度没变** ⇒ 没有重建 ⇒ 模板永远是空表。

## 怎么验

```bash
cd frontend
npx vitest run src/components/pm/gantt/GanttChart.test.tsx   # 45 passed
npx playwright test e2e/pm-task-gantt.spec.ts                 # 19 passed（先 npm run build）
npm run lint                                                    # biome + tsc
cd .. && npm run e2e:static                                     # 44 个脚本全绿
```

人眼可验：进甘特视图 ⇒ 「状态」「优先级」两列是中文（待办 / 进行中 / 低 …）⇒ 不是 `todo` / `P3`。

**反向验证**（撤掉实现 ⇒ 必须红）：

```bash
git stash push frontend/src/components/pm/gantt/GanttChart.tsx frontend/src/components/pm/task/TaskGantt.tsx
cd frontend && npx vitest run src/components/pm/gantt/GanttChart.test.tsx
#   FAIL 字典后到 ⇒ 状态/优先级从线上码变成中文（issue #663）
#   FAIL 字典还在加载中 ⇒ 状态/优先级显示「-」（不闪线上码 · issue #663）
#   Tests  2 failed | 43 passed
cd .. && git stash pop
```

## 坑与提醒

- ⚠️ **dhtmlx 的单元格没有列名 class** ⇒ 只能按**列位置**取（第 3 格状态 · 第 4 格优先级）。
- ⚠️ **e2e 夹具那条字典通配只返回状态字典** ⇒ 任何**别的**字典类型（优先级/类型…）在甘特 e2e 里都会**查不到** ⇒ 回退线上码 ⇒ 要测中文得**单独**给一条路由。
- ⚠️ `useDictOptions` **失败不抛异常**（降级成空选项 + 一条 `console.warn`）⇒ 本单**不能**把「字典失败」变成「甘特出不来」⇒ 失败时回退线上码 ✓（与列表一致）。
- ⚠️ 本单**没动**列表/看板的显示（它们走 React 重渲染 ⇒ 天然跟得上）⇒ 守卫 `progress-health-single-source.static.cjs` 等静态守卫**全绿**（44 个脚本）。
