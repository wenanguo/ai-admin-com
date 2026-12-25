# 里程碑列表：行展开看任务子表（只读）（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #602 · PR （本单）
- **一句话**：里程碑列表的行**可展开** ⇒ 展开后显示**该里程碑的任务子表**（**只读**，只有「详情」）⇒ 子表按 `milestone_id` 各自取数，互不干扰。

## 状态

**已完成**（分支 `feat/602-milestone-task-subtable`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `a83a8639` | **新增** `frontend/src/components/pm/milestone/MilestoneTaskTable.tsx`：里程碑的**任务子表**（只读）——列 = 任务（`#id` + 标题）· 状态（DictTag）· 负责人 · 估时/实际 · 截止 · 标签 · 操作（**只有「详情」**）⇒ 按 `milestone_id` 取数（一次全取 `page_size: 100`）⇒ **loading / 空（「暂无任务」）/ 失败提示**三态都有 ⇒ 「详情」打开**现有的** `TaskDetailDrawer`（只读查看 · #584 含评论）。 |
| `a83a8639` | `MilestoneListView.tsx`：ProTable 加 `expandable` ⇒ **默认收起**（不传 `defaultExpandedRowKeys`）⇒ 点箭头才展开 ⇒ **展开谁取谁**（子表自己按那个里程碑的 id 取）⇒ 菜单页 `/pm/milestone` 与项目详情「里程碑」页签**两处都生效**（共用同一个组件）。 |
| `a83a8639` | `MilestoneListView.test.tsx`：**新增**一个 `describe`（issue #602）三条 —— ① 展开 ⇒ 按 `milestone_id` 取数 ② 子表**只读**（没有新增/编辑/删除，只有「详情」）③ 点「详情」⇒ 打开任务详情抽屉。 |
| `182633fd` | **新增** e2e `frontend/e2e/pm-milestone-task-subtable.spec.ts`（**独立的验收脚本**）：两条 —— ① 展开 ⇒ 显示该里程碑的任务 + 子表**只读** ② 点「详情」⇒ 打开任务详情抽屉。 |

**下一步**：无（本单做完；合并与关 issue 由协调者做）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **子表是独立组件**（`MilestoneTaskTable.tsx`） | 它有自己的取数状态（loading / 空 / 错误）⇒ 塞进列表组件 ⇒ 那个组件变「巨型组件」⇒ react-doctor 会报警 | 塞进列表组件 ⇒ 列表组件膨胀 + 状态互相污染 |
| **取数放在子表里**（不在列表里预先取所有里程碑的任务） | 展开谁取谁 ⇒ **互不干扰** + 不用为没展开的行发请求 ⇒ 也满足 issue 的「展开某个里程碑时取数」 | 在列表里一次取全部 ⇒ 请求量爆炸 + 里程碑多时很慢 |
| **「详情」按钮按 `…:task:query` 门控**（与任务列表的详情入口同一个码） | 与既有口径一致 ⇒ 没权限的角色看不到那个入口（不是 disabled） | 不门控 ⇒ 没权限的人点了就报错 |
| **子表不分页**（`page_size: 100` 一次全取） | 里程碑下的任务量不大 ⇒ 分页控件在只读子表里是多余的 | 分页 ⇒ 只读子表里塞一个翻页控件 ⇒ 与「只读查看」的调性不符 |
| **⛔ 不做「依赖」列** | 后端没有任务依赖接口（#499）⇒ 前端做不出来 | 硬做 ⇒ 前端编数据 ⇒ 骗人 |
| **子表里**没有任何**任务写操作入口** | 人原话：「里程碑界面不支持任务的新增和修改，只能查看详情」⇒ ⇒ 增删改任务**只能**回任务列表 | 在子表里放「编辑」⇒ 违反需求 + 权限口径要另算 |
| **里程碑本身的列 / 筛选 / CRUD 一个字没动** | issue 范围明确「不重做里程碑本身的列」 | 顺手改 ⇒ 变成另一个大单 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/dev-602

# ① 单测
cd frontend && npx vitest run src/components/pm/milestone

# ② 类型 + lint + 静态守卫
cd .. && npm run lint && npm run e2e:static

# ③ e2e（先 build）
cd frontend && npm run build && npx playwright test e2e/pm-milestone-task-subtable.spec.ts e2e/pm-milestone.spec.ts
```

实测（本地）：`src/components/pm/milestone` **55 条全绿** · 整仓单测 1289 条全绿（`PermissionModal.test.tsx` 有一条**既有随机红**，单跑即绿 · 与本单无关）· `npm run e2e:static` **40 条全绿** · e2e：新脚本 **2 条全绿** + `pm-milestone` / `pm-project` **40 条全绿**。

## 坑与提醒

- ⚠️ **e2e 里子表的「详情」按钮要有 `…:task:query` 权限** ⇒ 只给里程碑菜单的话**按钮不渲染**（门控按设计）⇒ ⇒ 菜单里要加一个**按钮节点**（`buttons: [{ title: '任务详情', permission: 'module_pm_project:pm_task:query' }]`）。
- ⚠️ **子表里的任务详情抽屉会发评论请求**（#584 起抽屉含评论）⇒ e2e 里要**拦评论 list 接口**（不然 401 ⇒ 请求层清登录态 ⇒ 页面跳登录 ⇒ 用例全红）。
- ⚠️ **工作区里 `npm run build` 会失败**（1063 个 `Module not found`）：工作区的 `frontend/node_modules` 是**指向主 checkout 的 junction** ⇒ **utoopack 解析不过** ⇒ ⇒ 构建冒烟在**主 checkout** 里做（签出分支文件 → build → 拷 `dist` 回工作区 → 跑 e2e）⇒ **用完立刻恢复主 checkout**（PM agent 也在用它）。
- ⚠️ **测试里给 `vi.fn()` 写类型**：`listTasks: vi.fn((_params: Record<string, unknown>) => Promise.resolve({ data: { items: [] as unknown[], total: 0 } }))` ⇒ 不写类型的话 `mockResolvedValue({ data: { items: [TASK] } })` 会报「类型 `never` 不匹配」。
