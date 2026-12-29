# 项目详情页签的「所属项目」改成显示但不可操作（disabled）· 行位置固定（2026-12-29）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #659 · PR #667
- **一句话**：#618 / #621 把项目详情页签里弹窗的「所属项目」**整个不渲染** ⇒ 那一行空出来 ⇒ **下面的输入框顶上来占那一行**（行位置不固定）⇒ 本条把它改成 **「渲染出来但 disabled」**（灰底、点不开、搜不了）· 显示**当前项目名** ⇒ **行位置固定**（与菜单页完全一致）· 表单值仍是 `project_id` ⇒ **提交形状不变**。

## 状态

**已合并**（2026-12-29 合并进 `main`，squash 提交 `fc1eebaf`；PR #667 · issue #659 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| （本单） | `frontend/src/components/pm/LockedProjectSelect.tsx`（**新**）：**共享组件** —— `name="project_id"` 的 `ProFormSelect` + `fieldProps={{ disabled: true }}` + `options=[{ label: projectName, value: projectId }]` ⇒ **三个弹窗共用一份口径**（显示项目名 · 值仍是 id · disabled） |
| （本单） | `frontend/src/components/pm/milestone/MilestoneModalForm.tsx`：接 `projectName` prop · `lockProject` 分支从「不渲染」改成 `<LockedProjectSelect …>` · 注释同步改成新口径 |
| （本单） | `frontend/src/components/pm/risk/RiskModalForm.tsx`：同上 |
| （本单） | `frontend/src/components/pm/task/TaskModalForm.tsx`：同上 |
| （本单） | `frontend/src/components/pm/milestone/MilestoneListView.tsx` · `risk/RiskListView.tsx` · `task/TaskListView.tsx` · `task/TaskGantt.tsx` · `task/TaskWorkspace.tsx`：接 `projectName` prop 并往下传（与 `projectId` **完全同一条线**） |
| （本单） | `frontend/src/pages/module_pm/project/detail.tsx`：把 `project?.name` 传给三个页签 |
| （本单） | 测试：`MilestoneModalForm.test.tsx` · `RiskModalForm.test.tsx` · `TaskModalForm.test.tsx` · `MilestoneListView.test.tsx`（**旧口径的断言全部改钉新口径**）· `frontend/e2e/task-form-defaults.spec.ts` |
| （本单） | static 守卫：`scripts/e2e/modal-project-lock.static.cjs`（**新增 ⑦ 共享组件那组** · 判据从「不渲染」改成「渲染但 disabled」· 加 `projectName` 接线断言）· `scripts/e2e/modal-form-layout.static.cjs` ⑧（里程碑那组同改） |

**下一步（具体到文件与命令）**：

```
① 要给别的弹窗加「锁定项目」⇒ 直接用 <LockedProjectSelect projectId={…} projectName={…} />（别自己写一份）
② 要改「显示的是不是项目名」⇒ 改 LockedProjectSelect 一处即可（三个弹窗都跟着变）
③ 「运行期切项目」/「跨项目移动任务」⇒ 仍是 #499 的 B25 / B26（排 v3.4）⇒ 本条**不做**
```

---

## 一、起因（⭐ 人 2026-12-28 的原话）

> 「现在新增/编辑里程碑和任务，虽然实现了在项目详情里面不展现当前项目选择，
>   但是下面的输入框会自动跳到隐藏的所属项目一行，我觉得这个地方应该是固定的，
>   把原来的不显示改成显示，但是是不可操作的」

⇒ **#618 / #621 的口径（「**不渲染**」）要改成「**渲染但 disabled**」**。

### 为什么「不渲染」会让下面的输入框顶上来

弹窗是**两列栅格**（`colProps={{ span: 12 }}`）⇒ 每行两个字段：

- 渲染「所属项目」时 ⇒ 第 1 行 = 名称（左）· 所属项目（右）· 第 2 行 = 下一个字段；
- **不渲染**时 ⇒ 第 1 行 = 名称（左）· **下一个字段（右）** ⇒ **「所属项目」那一行凭空消失**
  ⇒ 人看到的「输入框跳到隐藏的所属项目一行」。

⇒ 「显示但 disabled」⇒ 那一行**占住了** ⇒ 行位置与菜单页**完全一致**。

## 二、现在的样子（三个弹窗同一口径）

| 场景 | 「所属项目」那一栏 | 表单值 | 提交载荷 |
| ---- | ------------------ | ------ | -------- |
| **项目详情页签**（传了 `projectId`） | **渲染** · `disabled`（灰底、点不开、搜不了）· 显示**当前项目名** | `project_id` = 当前项目（编辑用记录自身的） | `project_id` 照旧（**形状不变**） |
| **菜单页**（不传 `projectId`） | 照旧：可搜索的下拉 · 必填校验照旧 | 用户选的 | 用户选的 |

## 三、决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **「显示但 disabled」而不是「不渲染」** | 人的原话；且「不渲染」⇒ 那一行空出来 ⇒ **下面的输入框顶上来**（行位置不固定） | 退回「不渲染」⇒ 行位置又不固定 ⇒ 人还是会提同样的需求 |
| **disabled 而不是「只读文本框」** | 需求明说「**不可操作**」（灰底、点不开、搜不了）⇒ 那是 **Select** 的 disabled，不是 Input 的 readonly | 做成只读文本框 ⇒ 控件形状与菜单页不一样 ⇒ 看着像另一个东西 |
| **做成**共享组件**（`LockedProjectSelect`）而不是三处各写一份** | 三个弹窗要的东西**完全一样**（同 label · 同 disabled · 同「显示项目名、值是 id」）⇒ 三份 ⇒ 迟早漂 | 三份 ⇒ 改一处忘另两处 ⇒ 三个弹窗三个样 |
| **项目名顺着 props 传**（`projectName`）而不是弹窗自己拉一次详情 | 项目详情页**手里就有** `project.name` ⇒ 传下去**零额外请求**；弹窗自己拉 ⇒ 每次开弹窗多一个请求 | 侧载的 `projectNames` 映射**不可靠**（只侧载最新 100 个项目 ⇒ 当前项目未必在里面）⇒ **不能只靠它**（需求里也点名了） |
| **`projectName` 与 `projectId` **完全同一条线**（`detail.tsx` → 列表/工作台 → 视图 → 弹窗） | 两个 prop 永远成对出现 ⇒ 分两条线走 ⇒ 迟早只传一个 ⇒ 显示裸 id | 只传 id ⇒ 「所属项目」显示 `7` ⇒ 人看不懂 |
| **表单值仍然是 `project_id`（id）** | 后端要的是 id ⇒ 提交载荷**一个字不改** ⇒ 「显示名」和「存的值」分离（Select 的 `options` 天然能做到：label 是名字、value 是 id） | 改成存名字 ⇒ 后端 422 ⇒ 契约被动过 |
| **提交时那层「补 `project_id`」的兜底**保留 | 弹窗里那一项**始终有值** ⇒ 兜底本不该生效 ⇒ 保留它 ⇒ 将来任何一次改动也不会漏 | 删掉兜底 ⇒ 万一某条路径没填上 ⇒ 422（而且只在真提交时才炸） |
| **`rules` 保留「必填」** | 值**始终有值** ⇒ 校验恒过 ⇒ 保留它只是防「将来有人把 options 传空」 | 去掉 ⇒ 将来传空时静默提交 `undefined` |
| **不加只读提示文字**（沿用 #618 / #621 的口径） | 人明确不要「当前项目 / 不可修改」这类提示 ⇒ 显示了项目名本身就是说明 | 加提示 ⇒ 那一行变高 ⇒ 行位置又变了 |
| **static 守卫的判据从「不渲染」改成「渲染但 disabled」** | 守卫钉的是**结构** ⇒ 结构变了 ⇒ 判据必须跟着变（否则守卫会挡下正确实现） | 留着旧判据 ⇒ 守卫永远红 ⇒ 被人「改回不渲染」来迁就守卫 ⇒ 退回 bug |

## 四、怎么验

```bash
# ① 前端单测（浏览器模式）
cd frontend && npx vitest run \
  src/components/pm/milestone/MilestoneModalForm.test.tsx \
  src/components/pm/risk/RiskModalForm.test.tsx \
  src/components/pm/task/TaskModalForm.test.tsx \
  src/components/pm/milestone/MilestoneListView.test.tsx
#   ⇒ 全绿（新增/编辑都断言「有这一行 · disabled · 显示项目名」）

# ② static 守卫
npm run e2e:static
#   ⇒ 44 个脚本全绿（modal-project-lock 33 项 · 新增 ⑦ 那组）

# ③ 端到端（页面级）
cd frontend && npx playwright test e2e/task-form-defaults.spec.ts
#   ⇒ 「项目详情页的任务页签：「所属项目」显示但不可操作，其余默认值铺好了」
```

## 五、坑与提醒

- ⚠️ **`disabled` 的 Select 是「渲染出来的一格」** ⇒ **它在栅格里占位** ⇒ 这正是本单要的（「行位置固定」）；
- ⚠️ **别把 `disabled` 写成「不渲染」**（那是 #618 / #621 的旧口径）⇒ 静态守卫会红；
- ⚠️ **`options` 的 `label` 是名字、`value` 是 id** ⇒ antd Select 天然「显示名、存 id」⇒ **不用**改提交逻辑；
- ⚠️ **「所属项目」的显示值在**编辑态**用**记录自身的** `project_id`**（`record?.project_id ?? projectId`）
  ⇒ 但**显示的名字**是**当前项目名**（详情页里两者是同一个项目）；
- ⚠️ **`ProjectDetail` 里 `project` 是异步拉的** ⇒ 首帧 `project?.name` 是 `null`
  ⇒ 弹窗那时还没打开 ⇒ 无影响；但若将来在详情页**别处**用 `projectName`，要考虑这个时序；
- ⛔ **后端契约零改动**（`services/api/pm/*.ts` 一行没动）⇒ **不涉及 AiAdmin 那个仓**；
- ⛔ **菜单页行为一个字没变**（不传 `projectId` ⇒ 可搜索的下拉 + 必填校验照旧）；
- ⛔ **别 `git add .`** ⇒ 提交前逐条核 `git status --porcelain`。

## 六、范围外的发现

- 📌 **`PermissionModal.test.tsx`（`module_system/role`）有一条用例在并行跑时偶发红**
  （单独跑绿）⇒ 与本单**无关**（本单没碰 role 模块）⇒ 已在 note 里记一笔，待人判断是否单开一条。
- 📌 **「所属项目」这一栏在**里程碑弹窗**里是「名称左边 / 所属项目右边同一行」**（#618 的口径）
  ⇒ 「显示但 disabled」**不改变**这个顺序 ⇒ 里程碑弹窗的第 1 行仍是那两格。
