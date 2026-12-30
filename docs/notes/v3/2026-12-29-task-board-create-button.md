# 任务看板补「新增」按钮 + 三个视图按钮文案统一（2026-12-29）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #673 · PR #678
- **一句话**：**看板视图补上「新增」按钮**（与列表/甘特同能力、同位置、同权限口径）⇒ 并且**三个视图的新增按钮文案统一为「新增」**（甘特原来写的是「新增任务」）。

## 状态

**已合并**（PR #678 · issue #673 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `feat(frontend): 任务看板补「新增」按钮 + 三视图文案统一` | `frontend/src/components/pm/task/TaskBoard.tsx`：① 接上写操作 —— `useCrudTable({ create: createTask, update: updateTask, remove: deleteTasks, reload })`（**`reload` 必须是 `useBoardColumns` 自己那个**）② 工具栏行（搜索 / 筛选那一行）**最右**加「新增」按钮（`type="primary"` + `PlusOutlined` + `disabled={!canCreate}` + `ml-auto` + `data-testid="task-board-create"`）③ 挂**同一个** `TaskModalForm`（`projectId` / `projectName` 都透传）④ `useProjectNames` 的 `loading` 取出当 `optionsLoading` |
| 同上 | `frontend/src/components/pm/task/TaskWorkspace.tsx`：把 **`projectName` 透传给 `TaskBoard`**（列表 / 甘特早就有了，**只差看板这一路** ⇒ #659 的「所属项目显示当前项目名」在看板里才生效） |
| 同上 | `frontend/src/components/pm/task/TaskGantt.tsx`：按钮文案「**新增任务**」改成「**新增**」（三视图统一） |
| 同上 | `frontend/src/components/pm/task/TaskBoard.test.tsx`：**新增 3 条** —— 工具栏行最右有「新增」按钮（primary + 文案「新增」）· 没有 `…:create` 权限时**禁用**（可见但点不了）· 点它打开**同一个**新增任务弹窗（标题「新增任务」）；文件顶部的 mock 补了 `toProSelectRequest` / `listTasks` / `listMilestones` / `updateTask` / `deleteTasks`（挂了 `TaskModalForm` ⇒ 导入链变长） |
| 同上 | `frontend/e2e/pm-task-board.spec.ts`：**新增 2 条**（没有 create 权限 ⇒ 按钮禁用 · 有权限 ⇒ 点它打开新增任务弹窗）+ 夹具加 `canCreate` 选项；`frontend/e2e/task-workspace.spec.ts`：**新增 1 条**（列表 / 看板 / 甘特的按钮文案**都是「新增」**，且甘特不再有「新增任务」） |

**下一步（具体到文件与命令）**：

```
本单已完结。**已知的不对称**（不在本单范围 · 等主人另行拍板）：
  看板卡片目前**只有「详情」**入口 ⇒ 补了「新增」之后，用户能在看板里建任务，
  却不能在看板里改 / 删它（列表有编辑/删除，甘特也有「详情/编辑/删除」）。
  ⇒ 若主人要补：在 TaskBoard 的卡片上加两个按钮（照甘特的 useBoardColumns
    → moveTask 那套 + TaskModalForm 的编辑态）。
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **`useCrudTable` 必须传 `reload`（`useBoardColumns` 那个）** | 看板**没有 ProTable** ⇒ `useCrudTable` 的默认刷新（刷 ProTable）在这儿是**空转** ⇒ 新建完**页面纹丝不动**（看着像「没生效」）⇒ 必须把自己的刷新回调传进去（甘特早就这么处理了） | 新建成功但看板不动 ⇒ 用户以为功能坏了 |
| **按钮「禁用」而不是「隐藏」** | 与列表 / 甘特**同一口径**（列表的「新增」是 `disabled={!hasPermission(create)}`）⇒ ⛔ 不是隐藏按钮 | 三个视图口径不一 ⇒ 用户困惑 |
| **`projectName` 只差看板这一路** | `TaskWorkspace` 已经把它给了 `TaskListView` 与 `TaskGantt` ⇒ 漏了看板 ⇒ 项目详情页签里新增任务时「所属项目」显示的是**下拉框**而不是当前项目名（与 #659 的口径不一致） | 详情页里看板新增 ⇒ 「所属项目」那一栏显示不对 |
| **看板用 `ml-auto` 把按钮顶到工具栏行最右** | 那一行是 `flex flex-wrap items-center gap-3` ⇒ `ml-auto` 一行解决（不用改布局容器）⇒ 与列表「新增」在工具栏**末尾**的观感一致 | 按钮挤在搜索框旁边 ⇒ 三个视图位置不统一 |
| **挂 `TaskModalForm`（同一个）而不是新造表单** | 后端契约只有一份 ⇒ 新造表单 = 两份口径迟早走偏 | 两份表单 ⇒ 字段/校验漂移 |
| **测试里给 `TaskBoard.test.tsx` 补 mock 导出** | 挂了 `TaskModalForm` ⇒ 导入链变长 ⇒ 它要 `listTasks`（远程搜候选）/ `listMilestones` / `toProSelectRequest` ⇒ 少一个就是「模块没有该导出」⇒ **整个测试文件挂掉**（不是单条用例红） | 别的用例被连带打挂 |

## 怎么验

```bash
cd frontend
npx vitest run src/components/pm/task/TaskBoard.test.tsx    # 19 passed
npx playwright test e2e/pm-task-board.spec.ts                # 9 passed（先 npm run build）
npx playwright test e2e/task-workspace.spec.ts               # 14 passed
npm run lint                                                  # biome + tsc
cd .. && npm run e2e:static                                   # 44 个脚本全绿
```

**反向验证**（撤掉实现 ⇒ 必须红）：

```bash
git stash push frontend/src/components/pm/task/TaskBoard.tsx frontend/src/components/pm/task/TaskGantt.tsx frontend/src/components/pm/task/TaskWorkspace.tsx
cd frontend
npx vitest run src/components/pm/task/TaskBoard.test.tsx
#   FAIL 工具栏行最右有「新增」按钮（primary + 图标）
#   FAIL 没有 create 权限 ⇒ 按钮禁用（可见但点不了）
#   FAIL 点「新增」⇒ 打开新增任务弹窗（同一个 TaskModalForm）
#   Tests  3 failed | 16 passed
npx playwright test e2e/pm-task-board.spec.ts -g "新增"          # 2 failed
npx playwright test e2e/task-workspace.spec.ts -g "三个视图的「新增」按钮"  # 1 failed
```

## 坑与提醒

- ⚠️ **给组件测试补 mock 导出前先看导入链**：`TaskBoard` 挂了 `TaskModalForm` 之后，测试文件里 `vi.mock('@/services/api/pm/task', …)` 少一个导出 ⇒ **整个测试文件导入失败**（不是某条用例红）⇒ 症状是「0 test」。
- ⚠️ **按钮文案统一后**：e2e 里 `getByRole('button', { name: '新增' })` 在**看板视图**也会命中看板那个按钮 ⇒ 断言「只有一个新增按钮」时要限定容器（`mainContent` / testid）。
- ⚠️ 甘特的「新增」按钮上有个 `title` 提示（「新建的任务要填『计划开始日期』…」）⇒ **改文案时别把 title 一起改掉**（那是提示，不是文案）。
- 📌 **范围外的发现**：**看板卡片只有「详情」入口** ⇒ 补了「新增」之后「能建不能改/删」⇒ 这是**已知的不对称**（本单明确不做）⇒ 等主人另行拍板。
