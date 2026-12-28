# 任务列表：横向滚动时固定「ID」「任务标题」两列（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #628 · PR #638（已合并 · squash 提交 `509d49ca`）
- **一句话**：任务列表**横向滚动**时，**「ID」与「任务标题」两列钉在左侧不动**（其余列照旧跟着滑）⇒ 人 2026-12-24 原话：「任务列表中 向右滑动，固定ID 和 任务标题 两列不滑动」。

## 状态

**已合并**（2026-12-28 合并进 `main`，squash 提交 `509d49ca`；PR #638 · issue #628 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `849126c` | `frontend/src/components/pm/columns/task.tsx`：「ID」列与「任务标题」列各加 `fixed: 'left'`（两列**本来就有** `width` 80 / 220 ⇒ antd 的固定列生效）⇒ 其余列**一个都没动** |
| `849126c` | **新单测** `frontend/src/components/pm/columns/task.test.ts`（4 条）：ID 固定且有宽度 · 任务标题固定且有宽度 · **其余列一个都不固定**（`fixed` 的列恰好是这两列）· 列顺序没变 |
| `849126c` | **新守卫** `scripts/e2e/task-fixed-columns.static.cjs`（9 项）：两列 `fixed: 'left'` · 都有宽度 · **全仓只有这两处** `fixed: 'left'`（多余的列被钉住就红）· 没有 `fixed: 'right'` · 表格仍有 `scroll.x`（不横向滚 ⇒ 固定没意义）· 树形渲染与 `task-tree-toggle` testid 照旧 |
| `849126c` | **新 e2e** `frontend/e2e/task-fixed-columns.spec.ts`（2 条）：横向滚到最右，ID 与任务标题**仍钉在表格左缘**且滚动前后位置一样 · 其余列（「负责人」）**照旧跟着滑**（⇒ 不是整张表都钉住） |
| `849126c` | `frontend/e2e/pm-task-tree.spec.ts`：新增一条「横向滚动后：标题列（固定列）里的展开 / 收起按钮**仍能点**」⇒ 固定列里的树形按钮没被盖住 |
| `849126c` | 本 note + `docs/notes/INDEX.md` 一行 |

**下一步（具体到文件与命令）**：

```
以后要给别的列表加固定列时：
  1. 列定义上加 fixed: 'left'（**必须同时有 width**，否则 antd 不生效）
  2. 表格要有 scroll.x（否则根本不横向滚 ⇒ 固定没意义）
  3. 行为验证照抄 frontend/e2e/task-fixed-columns.spec.ts：
     找到能横向滚的容器 → scrollLeft = scrollWidth → 量列的 boundingBox
     （⚠️ 基准是「表格容器的左缘」，不是视口 0 —— 页面有左侧菜单）
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **改 `columns/task.tsx`（共享列定义）**，不改 `TaskListView` | 任务列表出现在**两处**（独立页 `/pm/task` 与项目详情「任务」页签）⇒ 共用同一份列定义 ⇒ 改一处两处同时生效（issue 的验收标准第 1 条就是这个意思） | 只改列表页 ⇒ 详情页签里的任务列表不固定 ⇒ 两处两个样子 |
| **只加 `fixed`，不动标题列的 `render` 覆盖** | 树形渲染（缩进 + 展开按钮）在 `TaskListView` 里覆盖 `render` ⇒ issue 明确「树形渲染不变」 | 顺手改渲染 ⇒ 树形的缩进 / 展开按钮位置变了 ⇒ 既有 e2e（`pm-task-tree.spec.ts`）会红 |
| **`fixed` 加在**列定义**里，不在 `TaskListView` 的 map 里补** | `TaskListView` 里那个 `.map()` 只在 `dataIndex === 'title'` 时覆盖 `render`（且注释写明「只改渲染 ⇒ 列定义一个字不动」）⇒ 把 `fixed` 塞进那个 map 会破坏它自己的约定 | 塞进 map ⇒ 列定义与渲染混在一起 ⇒ 以后改列的人容易踩 |
| **固定的是**「ID」+「任务标题」两列**（不是只有标题）** | 人原话是「固定ID 和 任务标题 两列」⇒ 两列都钉 | 只固定标题 ⇒ ID 列滑走 ⇒ 与需求不符 |
| **用 antd 的 `fixed: 'left'`**（不自己写 CSS sticky） | antd 自带阴影 / 层级 / 与 `scroll.x` 的配合 ⇒ 一行代码解决；自己写 sticky 要跟表头 / 表体的双层结构较劲 | 自己写 ⇒ 表头与表体两套滚动容器对不齐 ⇒ 固定列与表头错位 |
| **e2e 的基准是「表格容器左缘」而不是视口 0** | 页面有左侧菜单 ⇒ 表格左缘在 x ≈ 242；而且 antd 的**行选择列**（左侧勾选框）**也是固定列** ⇒ 「ID」列排在它右边 ⇒ 它的 x = 表格左缘 + 选择列宽度 | 用视口 0 当基准 ⇒ 断言必红（实测 ID 列在 x = 274） |

## 怎么验

```bash
cd frontend

# ① 单测（列定义 + 列表）
npx vitest run src/components/pm/columns/task.test.ts          # 4 passed
npx vitest run src/components/pm/task/TaskListView.test.tsx    # 29 passed

# ② 类型 + lint
npm run lint

# ③ 静态守卫
cd .. && node scripts/e2e/task-fixed-columns.static.cjs         # 9 项
npm run e2e:static                                               # 43 个脚本全绿

# ④ 浏览器 e2e（需 build；playwright 跑生产构建产物）
cd frontend && npm run build && npx playwright test e2e/task-fixed-columns.spec.ts e2e/pm-task-tree.spec.ts
```

实测（2026-12-28 本机）：

- ① `task.test.ts` 4 passed · `TaskListView.test.tsx` 29 passed
- ② `lint`（Biome + tsc）无 error（11 条既有告警）
- ③ `task-fixed-columns.static.cjs` 9 项 · `e2e:static` 43 个脚本全绿
- ④ e2e：`task-fixed-columns.spec.ts` + `pm-task-tree.spec.ts` **9 passed**；**整仓 e2e 279 passed**
- ⑤ 整仓单测 1344 条（1 条 `PermissionModal` 随机红 —— 仓库既有 flaky，单跑即绿，与本单无关）

## 坑与提醒

1. ⚠️ **工作区的 `frontend/node_modules` 是指向主 checkout 的 junction** ⇒ utoopack 解析不过 ⇒ 本地要跑浏览器 e2e：**在主 checkout 里 build + 跑 playwright**（把改动源文件拷过去跑完再 `git checkout --` 还原），或等 CI 跑（同 #618 / #621 记的坑）。
2. ⚠️ **`PermissionModal.test.tsx` 有既有 flaky**（整仓并行跑时随机红，单跑即绿）⇒ 别当自己的锅（同 #618 记的坑）。
3. ⚠️ **别并行跑两个 vitest 实例**（工作区 + 主 checkout 同时跑）⇒ 抢 CPU ⇒ 既有 flaky 随机红。
4. ⛔ **不要动**其它列（所属项目 / 里程碑 / 状态 / 优先级 / 类型 / 负责人 / 日期 / 工时）· 不改看板 / 甘特视图 · 不改后端（issue #628 的「不做」栏）。

## 关联

- issue #628（本次）· #562（任务列表树形表格）· #609（树形展开图标）
