# 去掉任务「树」视图：树结构并进「列表」视图（issue #562）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #562 · PR #570（**已合并** · squash `e31a545`）
- **一句话**：人 2026-12-24 原话「现在任务列表里面多个一个树视图，我不想要这个视图，我理解的树结构，直接在现有的列表视图上面展现就可以」⇒ **第 4 个视图「树」删掉** ⇒ **列表视图**改成**按父子层级缩进、可展开 / 收起的树形表格** ⇒ 切换器回到 **列表 / 看板 / 甘特**。

## 状态

**已合并**（2026-12-24 合并进 `main`，squash 提交 `e31a545`；PR #570 · issue #562 已随之关闭）。原分支 `feat/562-tree-into-list`。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `（本单）` | ① `TaskViewSwitcher`：`TaskView` 去掉 `'tree'` ⇒ 只剩 3 个选项（前三个文案一字未动）② `TaskWorkspace`：`parseTaskView` 不再产出 `'tree'` ⇒ 旧深链接 `?view=tree` **兜底落列表**；`TaskTreeView` 的分支与 import 一并删 ③ `TaskListView`：**按 `buildTaskTree` 组树渲染**（标题列里缩进 + 展开 / 收起箭头 · **默认全部展开**）· **先过滤 → 再组树** · **三条「不静默」提示**（超 3 层 / 孤儿当根 / 成环当根）· **树形表格不分页** ④ `TaskTreeView.tsx` + `TaskTreeView.test.tsx` **删掉** ⇒ 行为**并入** `TaskListView.test.tsx` ⑤ 守卫 `task-view-switcher.static.cjs` 改成钉新口径（**改断言，不许删断言**）· `task-list-toolbar.static.cjs` / `task-shared-filters.static.cjs` 的「共享 filterTasks」断言跟着改成新写法 ⑥ 新增 e2e `frontend/e2e/pm-task-tree.spec.ts`（6 条） |

**下一步（具体到文件与命令）**：无（PR 由协调方开）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **树结构用「摊平成行 + 标题列缩进」渲染**，而不是 antd 原生的树形表格（`childrenColumnName`） | ① 缩进落在**标题列**里（与 #492 的树视图同一口径）② 标题列的 `render` 可以在**列表视图里**就地覆盖 ⇒ **列定义文件 `components/pm/columns/task.tsx` 一个字不动**（issue 明令「不改列定义」）③ 行上能挂 `data-level` / `data-depth` ⇒ 单测 / e2e 能直接断言层级 | antd 原生树表会把展开箭头塞进**第一列（ID 列）** ⇒ 与 #492 的观感不一致，且行属性挂不上去 |
| **先过滤 → 再组树** | issue 验收：树里看到的行集合 == **过滤后**的任务集合（一条不少） | 顺序反了 ⇒ 被筛掉的父任务留下的子任务会「凭空多一层」或整棵丢掉 |
| **默认全部展开**（`collapsedKeys` 初始为空集） | 人 2026-12-24 拍板「一进来就看到完整层级，可点箭头收起」 | 默认只展开第一层 ⇒ 用户以为数据少了 |
| **树形表格不分页**（`pagination={false}`） | 分页器只数**根节点**却把**整棵树**都渲染出来 ⇒ 会数错（口径与部门管理 `frontend/e2e/dept.spec.ts` 同一份） | 留分页 ⇒ 页脚说 N 条、页面里其实 N + 所有后代 |
| **标题不许 `truncate`** | ⭐ **踩过的坑**：antd 的 `scroll.y` 是 **max-height**（不是 height）⇒ **内容比可用高度矮时表格体不会撑满** ⇒ 表格**够不着容器底** ⇒ 项目详情页「任务」页签的底部留白从 12px 变成 76px ⇒ `task-tab-layout.spec.ts` 两条守卫变红。改造前那一行是**会换行**的（长标题把行撑高 ⇒ 内容够高 ⇒ 表格体被顶到 max-height ⇒ 表格撑满）⇒ **加了 `truncate` 就把行压扁了 ⇒ 内容变矮 ⇒ 表格塌下去** ⇒ 去掉 `truncate`（照旧换行）即恢复 | 忘了这一条 ⇒ 详情页表格底部空一大块（守卫会红，但症状是「白」不是「错」）⇒ **注意：这与「不分页」无关** —— 改造前分页行本身也占过那块空间 |
| **删 `TaskTreeView.tsx` 而不是留着复用** | issue 明令「删掉独立组件」；它的组树 / 提示逻辑本来就该在 `buildTaskTree.ts`（纯函数）里 | 留着 ⇒ 同一套树逻辑两份 ⇒ 迟早漂 |

## 怎么验

```bash
# ① 静态守卫（含改写后的「只有三个选项 / 没有 tree / 列表是树形表格」）
npm run e2e:static

# ② 前端单测（任务目录）
cd frontend && npx vitest run src/components/pm/task

# ③ 真浏览器 e2e（要先 build）
cd frontend && npm run build && npx playwright test e2e/pm-task-tree.spec.ts e2e/task-tab-layout.spec.ts e2e/pm-project.spec.ts
```

## 坑与提醒

- **`?view=tree` 的旧深链接**：现在**兜底落列表**（不报错、不白屏）⇒ `TaskWorkspace.test.tsx` 钉的就是这条。
- **筛选变了 ⇒ 树要重画**：过滤条件变化 ⇒ `filterTasks` 的身份变了 ⇒ 树重算 ⇒ ProTable 靠 `params` 变化重跑 `request` ⇒ 表格重画；**收起 / 展开**同理（`params.__tree` 带着收起状态的签名 ⇒ 不加它 ⇒ 点箭头后表格不动）。
- **antd 6 的 `Modal` 渲染在 body 的 `.ant-modal-root`** ⇒ vitest-browser 的 `cleanup()` 不摘它 ⇒ 单测的 `afterEach` 要 `document.querySelectorAll('.ant-modal-root').forEach(n => n.remove())`。
- **`#306` / `#336` 的两条布局守卫对「表格有没有撑满容器」很敏感** ⇒ 改标题列的渲染（尤其加 `truncate` / 改行高）**必须**跑 `e2e/task-tab-layout.spec.ts`。
- **`components/pm/columns/task.tsx` 不许改** ⇒ 树形的装饰只在 `TaskListView` 里**覆盖标题列的 `render`**（列的字段 / 宽度 / 顺序全照旧）。
- 📌 **范围外的发现**：`frontend/src/pages/module_system/role/PermissionModal.test.tsx` 有一条**既有 flaky**（动画时序，整仓跑时偶发红；单跑必绿 ⇒ 与本单无关，参见 `docs/notes/v3/2026-12-23-role-permission-modal-flaky.md`）。
