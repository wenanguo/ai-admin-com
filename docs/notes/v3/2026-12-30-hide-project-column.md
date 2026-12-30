# 项目详情页签隐藏「所属项目」列（里程碑/任务/风险）（2026-12-30）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #683 · PR #687
- **一句话**：**项目详情页的三个页签**（里程碑 / 任务 / 风险）里的列表**隐藏「所属项目」列**（当前就在这个项目下 ⇒ 冗余）；**独立列表页**（`/pm/milestone` · `/pm/task` · `/pm/risk`）**保留**。

## 状态

**已合并**（PR #687 · issue #683 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `feat(frontend): 项目详情页签隐藏「所属项目」列（三个列表视图）` | `frontend/src/components/pm/milestone/MilestoneListView.tsx` · `task/TaskListView.tsx` · `risk/RiskListView.tsx`：三个列表视图把 **`hideProject: projectId != null`** 传给列定义（`milestoneColumns` / `taskColumns` / `riskColumns`）⇒ **详情页签里少一列** · **独立页照旧**；⛔ **筛选面板里的「所属项目」不动** · 其它列 / 列宽 / 列顺序 / 操作列 / 分页 / 筛选 / 批量操作**全不动** |

**下一步（具体到文件与命令）**：

```
本单已完结。⭐ 关键点：列定义里 `hideProject` 开关**早就写好了**（只是没人接）
  ⇒ 以后再加/改列时，别忘了「三个列表视图都要把 hideProject 传进去」
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **判据用 `projectId != null`（不是 `embedded`）** | `embedded` 管的是**外皮**（套不套白卡）· `projectId` 管的是**「有没有限定项目」** ⇒ 隐藏「所属项目」列的理由是「当前就在这个项目下」⇒ 判据必须是 `projectId`（菜单页不传 `projectId` ⇒ 自动分开） | 用 `embedded` 判 ⇒ 将来「独立页按项目过滤」时会误隐藏 |
| **三个视图各传一次**（而不是在列定义里自己判） | 列定义是**纯函数**（只管列长什么样）⇒ 「当前是不是在项目里」是**页面上下文** ⇒ 由列表视图传进去 ⇒ 列定义保持无状态 | 列定义自己去拿 context ⇒ 纯函数被破坏 ⇒ 列定义没法单独测 |
| **任务的「所属项目」列兼作搜索表单项** ⇒ 随列一起消失 | 任务列的「所属项目」是 `valueType: 'select'` ⇒ 它**同时**是列和搜索项 ⇒ 隐藏列 ⇒ 搜索项也没了 ⇒ **详情页签里本来就只能看当前项目** ⇒ 合理；**独立页照旧可按项目搜** | 强行保留搜索项 ⇒ 得在列定义里加第二套「只做搜索不做列」的逻辑 ⇒ 一份口径变两份 |
| **筛选面板里的「所属项目」不动** | issue 明确「本条只管**列表的列**」⇒ 筛选浮层里的那个下拉照旧存在（它是**过滤条件**，不是列） | 顺手删了 ⇒ 用户在详情页签里没法按项目筛（虽然本来就只有一个项目） |
| **测试钉「表头里有没有这一列」**（两个场景各一条） | 只钉「详情页签里没有」⇒ 独立页那列**可能被人删掉**而没人发现 ⇒ ⇒ 两个场景各钉一条 | 独立页的列被误删 ⇒ 跨项目列表看不出归属 |

## 怎么验

```bash
cd frontend
npx vitest run src/components/pm/milestone/MilestoneListView.test.tsx \
                src/components/pm/task/TaskListView.test.tsx \
                src/components/pm/risk/RiskListView.test.tsx     # 73 passed
npx playwright test e2e/task-tab-layout.spec.ts e2e/pm-risk.spec.ts \
                   e2e/pm-milestone.spec.ts e2e/pm-task.spec.ts   # 53 passed（先 npm run build）
npm run lint                                                    # biome + tsc
cd .. && npm run e2e:static                                     # 45 个脚本全绿
```

**反向验证**（撤掉实现 ⇒ 三条详情页签的用例必红）：

```bash
git stash push frontend/src/components/pm/milestone/MilestoneListView.tsx \
                frontend/src/components/pm/task/TaskListView.tsx \
                frontend/src/components/pm/risk/RiskListView.tsx
cd frontend && npx vitest run src/components/pm/milestone/MilestoneListView.test.tsx \
                             src/components/pm/risk/RiskListView.test.tsx \
                             src/components/pm/task/TaskListView.test.tsx
#   FAIL MilestoneListView 的「所属项目」列（issue #683）> 项目详情模式：表头里**没有**「所属项目」
#   FAIL RiskListView … / TaskListView …（同上）
#   Tests  3 failed | 70 passed
```

## 坑与提醒

- ⚠️ **表头里的列名**用 `.ant-table-thead th` 取（⛔ 不要用 `.ant-table-tbody`）⇒ antd 的数据行也在表里。
- ⚠️ **独立页与详情页是同一个组件** ⇒ 靠 `projectId` 区分 ⇒ 改任何一处列定义时，**两个场景都要看一眼**。
- 📌 **范围外的发现**：**项目详情页的其它页签**（里程碑 / 风险的**卡片视图**等）没有「所属项目」列 ⇒ 不受影响；看板 / 甘特视图本来就没有这一列 ⇒ 也不受影响。
