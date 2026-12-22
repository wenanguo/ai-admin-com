# 评论扩到 5 类目标（任务 / 里程碑 / 项目 / 风险 / 会议）+ 项目详情「评论」页签（2026-12-22）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #493 · PR #504
- **一句话**：把**只挂在任务上**的评论面板（`TaskCommentsPanel`，硬编码 `TARGET_TYPE_TASK`）泛化成通用 `CommentsPanel`（props：`open` / `targetTypeCode` / `targetId` / `onClose`）⇒ 接入**里程碑 / 风险 / 会议 / 项目**四类新目标（任务侧**行为一字不变**）⇒ 项目详情页**新增「评论」页签**（插在「风险」之后 ⇒ 8 个页签）⇒ ⭐ **纯前端 · 一行后端都不用改**（后端已支持五类）。

## 状态

**已合并**（2026-12-22 合并进 `main`，squash 提交 `d5dfdc6`；PR #504 · issue #493 已随之关闭）。

> 合并前：实现 + 单测 + 静态守卫全绿，CI 全绿、无未解决 review thread（macOS 那条只是 runner 排队，非 required check），由协调者合并。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `72e51c3` | `frontend/src/components/pm/comment/CommentsPanel.tsx` —— ⭐ **通用评论面板**（由 `components/pm/task/TaskCommentsPanel.tsx` 搬来）：props 改成 `{ open, targetTypeCode, targetId, onClose, title?, embedded? }`（**不再依赖 task 对象**）⇒ 内部**所有**目标类型来自 props（**代码里不再有 `TARGET_TYPE_TASK`**）⇒ ⭐ **白名单** `COMMENT_TARGET_TYPES`（task / milestone / project / risk / meeting）⇒ 不在白名单 ⇒ **一个请求都不发**（连面板都不渲染）⇒ `embedded` 形态（页签里用，不套抽屉）⇒ 抽屉形态**没打开就不取数**（issue #470 的既有行为）⇒ 权限门控 / 列表正序 / 不分页 / @ 选择器（复用 `loadAssigneeOptions`）/ mentions **对象**形状 —— **全部照旧** |
| `72e51c3` | `frontend/src/components/pm/comment/CommentEntry.tsx` —— **评论入口**（按钮 + 面板）：⛔ 没有 `module_pm_comment:pm_comment:query` ⇒ **按钮整个不渲染**（不是 disabled）⇒ ⛔ 白名单之外的类型 ⇒ 不渲染入口 ⇒ 里程碑 / 风险 / 会议三处**共用这一份** |
| `72e51c3` | `frontend/src/components/pm/DetailDrawer.tsx` —— 新增**可选** `extra` 插槽（抽屉标题栏右侧）⇒ 抽屉**依然是只读的**（只是一个入口按钮，不是可编辑控件 ⇒ 「输入框数为 0」那条断言一字没变） |
| `72e51c3` | `MilestoneDetailDrawer.tsx` / `RiskDetailDrawer.tsx` / `MeetingDetailDrawer.tsx` —— 各加一个**「评论」入口**（`milestone` / `risk` / `meeting`）⇒ 请求带各自的 `target_type_code` + `target_id` |
| `72e51c3` | `frontend/src/components/pm/task/TaskListView.tsx` —— 改用通用 `CommentsPanel`（`targetTypeCode='task'` + `targetId=task.id`）⇒ **行为不变**（入口仍是操作列里的「评论」按钮，仍按 `…:query` 门控） |
| `72e51c3` | `frontend/src/pages/module_pm/project/detail.tsx` —— ⭐ **新增「评论」页签**（`key: 'comments'`）：**插在「风险」之后、「会议记录」之前** ⇒ 最终 **8 个**页签（概览 / 里程碑 / 任务 / 风险 / **评论** / 会议记录 / 成员 / 进度）⇒ `embedded` 形态 ⇒ ⛔ 没有评论查询权限 ⇒ **页签整个不渲染** |
| `72e51c3` | `frontend/src/services/api/pm/comment.ts` —— **只改注释**（「本单只做 task」已过时 ⇒ 改成五类）⇒ **一行行为没动** |
| `72e51c3` | 单测：`components/pm/comment/CommentsPanel.test.tsx`（**由 `components/pm/task/TaskCommentsPanel.test.tsx` 挪/改名**，git 识别为 rename ⇒ **不是删测试**：#470 的 10 条断言一条没删 + #493 新增 6 条）· `TaskListView.test.tsx`（+2）· `MilestoneDetailDrawer.test.tsx`（+2）· `RiskDetailDrawer.test.tsx`（+2）· `MeetingDetailDrawer.test.tsx`（+2）· `pages/module_pm/project/detail.test.tsx`（+3，且 #491 那条「页签顺序」断言**按插入更新**成 8 个） |
| `ac9edf7` | ⭐ **加 `testIdPrefix`**（默认空串 ⇒ `comments-panel` / `comment-item`）⇒ **任务侧传 `'task'`** ⇒ 任务侧的 id **逐字回到旧值**（`task-comments-panel` / `task-comment-item` / `task-comment-send` …）⇒ ⇒ **既有 e2e 脚本 `frontend/e2e/pm-task-comments.spec.ts` 一个字没改**（⛔ 本单**没改任何 e2e 脚本**）⇒ 另加 1 条单测钉住这个契约 |

**下一步（收尾）**：

```
盯 PR #504 的 checks 与 review（失败的 check / 冲突 / 未解决的 review thread ⇒ 自己修好再推）
⇒ ⛔ 不要合并、⛔ 不要关 issue #493（合并由协调者做）
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| ⭐ **组件搬到 `components/pm/comment/CommentsPanel.tsx`（旧文件删掉）**，**不留薄封装** | 需求人员的验收条件：「**不许留两份实现**（否则泛化等于没做）」⇒ ⇒ 留一个只转发 props 的壳 ⇒ 下一个人会以为还有两份 | 两份实现 ⇒ 改一处漏一处 ⇒ 五个目标的评论行为慢慢漂开 |
| ⭐ **既有测试文件「挪 + 改名」**（`TaskCommentsPanel.test.tsx` ⇒ `comment/CommentsPanel.test.tsx`，git 识别为 **rename**） | 组件挪位置 ⇒ 测试必须跟着挪；**改名不是删测试** ⇒ 里面 #470 的 10 条断言**一条没删** | 删测试 ⇒ 「任务侧行为不变」没人证 ⇒ 泛化改坏了也不知道 |
| ⭐ **`CommentsPanel` 加 `testIdPrefix`（默认空串）**，**任务侧传 `'task'`** ⇒ 任务侧的 `data-testid` **逐字不变** | 泛化后 id 一度从 `task-comments-panel` 变成 `comments-panel` ⇒ **既有 e2e 脚本直接红**（第一版就踩了，CI 的 e2e 挂了才发现）⇒ ⇒ 组件支持前缀（仓里 `DetailDrawer` 本来就有 `testIdPrefix` 这个约定）⇒ ⇒ **既有 e2e 脚本一个字不用改** ⇒ **「任务侧行为一字不变」有了机器证据** | 改 e2e 脚本的定位符 ⇒ 「既有验收脚本被改了」⇒ 评审要多问一句；且 id 语义从「任务」变成「通用」后，**下一个**按旧 id 写的脚本/用例会踩坑 |
| ⭐ **目标类型做**白名单**（`COMMENT_TARGET_TYPES`），不在白名单 ⇒ **一个请求都不发** | 需求人员的验收条件（防误查）⇒ 后端字典 `module_pm_comment_target_type` 只有五类 | 前端能拼出任意 `target_type_code` ⇒ 误查/误写后端不认识的类型 ⇒ 报错没人懂 |
| ⭐ **抽屉形态「没打开就不取数」**（`active` 标志） | issue #470 的既有行为（面板是**另一个抽屉**，不是详情抽屉的页签）⇒ 打开详情抽屉时**不许**顺带发评论请求 | 打开任意详情抽屉都打一把评论接口 ⇒ 无谓的请求 + 慢了 |
| ⭐ **「评论」入口放在**详情抽屉的标题栏右侧**（`DetailDrawer` 加可选 `extra`），**不是**列表的操作列 | issue #493 点名的是**三个详情抽屉文件**（`MilestoneDetailDrawer` / `RiskDetailDrawer` / `MeetingDetailDrawer`）⇒ ⇒ 抽屉里一个入口 ⇒ 「打开详情 ⇒ 看评论」是一条路 | 入口散在两处（列表操作列 + 抽屉）⇒ 用户不知道该点哪 ⇒ 以后维护要改两遍 |
| ⭐ **入口用 `CommentEntry` 抽出来（三处共用一份）** | 三处要同一套口径（权限门控 / 打开 / 关闭 / 请求参数）⇒ ⇒ 别三处各抄一遍 | 三份拷贝 ⇒ 改权限口径要改三处 ⇒ 迟早有一处漏 |
| ⭐ **抽屉仍然是**严格只读**（入口只是按钮）** | #359 的既定口径（「输入框数为 0」）在里程碑 / 风险抽屉的测试里钉着 ⇒ ⇒ 评论**不做进抽屉**，是**另一个抽屉** | 评论输入框进抽屉 ⇒ 「只读」这条断言红了 ⇒ 详情抽屉变成第二个编辑弹窗 |
| ⭐ **项目详情页的「评论」页签**插在「风险」之后**，「进度」**留在最后** | 需求人员 2026-12-22 确认（原型里「风险 → 评论」的相对次序）⇒ ⇒ **插入**不是重排 ⇒ ⇒ 「进度」若被挪走，#491 的静态守卫 `progress-health-single-source.static.cjs` 会红 | 顺序不一致 ⇒ PM 找不到页签；动「进度」⇒ #491 守卫红 ⇒ CI 挂 |
| ⭐ **页签按权限**整个不渲染**（不是 disabled）** | 「没有评论权限 ⇒ 不渲染入口，别白屏」⇒ ⇒ 不给一个点开是空白的页签 | 显示一个空白页签 ⇒ 用户以为坏了 |
| ⭐ **`embedded` 形态**（页签里不套抽屉） | 「形态与其它页签一致」⇒ ⇒ 同一个组件的**两种外壳**、**一份内容实现** | 另写一套页签版面板 ⇒ 两份实现 ⇒ 又漂了 |
| ⭐ **AI 字段（`ai_summary` / `ai_action_items`）**一个都不渲染**，也不留占位 | PRD §6.6 的 AI 能力留 v3.3 ⇒ ⇒ 显示空位只会让人以为坏了 | 显示「AI 总结：—」⇒ 用户以为功能坏了 / 或以为数据丢了 |
| ⛔ **不碰后端仓**（后端已支持五类）⇒ 一行后端都不用改 | 本单是纯前端可独立完成的活 | 顺手改后端 ⇒ 跨仓 PR ⇒ 流程变复杂 |
| ⛔ **不改评论的层级规则**（仍**仅 1 层嵌套**）· ⛔ **不做附件上传的新入口** | issue #493 的明确边界 | 越界 ⇒ 评审打回 |

## 怎么验

```bash
cd frontend

# 单测（评论面板 + 任务 / 里程碑 / 风险 / 会议 + 项目详情页）
npx vitest run src/components/pm/comment src/components/pm/task src/components/pm/milestone src/components/pm/risk src/components/pm/meeting src/pages/module_pm/project

# 类型
npx tsc --noEmit

# lint（Biome + tsc）
npm run lint

# 静态守卫（34 个脚本）
npm run e2e:static
```

**本机真实输出（2026-12-22）**：

```
① npx vitest run …（上面那六条路径）
 Test Files  41 passed (41)
      Tests  365 passed (365)

② npx tsc --noEmit                → 无输出（exit 0）
③ npm run lint                    → Checked 494 files … Found 9 warnings（既有告警）· exit 0
④ npm run e2e:static              → ✓ 全部 34 个 static 脚本通过
   （含 progress-health-single-source.static.cjs ✓ ——「进度」仍在最后）

⑤ 既有 e2e（本单**没改任何 e2e 脚本**）
npx playwright test               → 264 passed (3.3m)
   （含 e2e/pm-task-comments.spec.ts 2/2 —— 任务评论面板的端到端逐字未变）
```

**任务侧既有测试（单独列出）**：

| 文件 | 结果 |
| ---- | ---- |
| `components/pm/comment/CommentsPanel.test.tsx`（**由 `task/TaskCommentsPanel.test.tsx` 挪来**） | **16 / 16 passed** |
| `components/pm/task/TaskListView.test.tsx` | **22 / 22 passed** |
| 全量 `npx vitest run`（123 个文件） | **1098 / 1098 passed**，exit 0 |
| 既有 e2e `npx playwright test`（**脚本一个字没改**） | **264 passed**，exit 0（含 `pm-task-comments.spec.ts` **2/2**） |

## 坑与提醒

- ⚠️ **vitest 是 browser 模式**（浏览器里**没有 `process`**）⇒ 测 `MeetingDetailDrawer` / `MilestoneDetailDrawer` / `RiskDetailDrawer` **必须打桩 `@umijs/max`**（`useAccess` **+ `useModel`** —— 评论面板要用当前用户判「是不是自己的评论」）⇒ 否则 `import '@umijs/max'` 直接炸（`process is not defined`）。
- ⚠️ **打桩 comment service 才有办法断言请求体**：`vi.mock('@/services/api/pm/comment', …)`（`listComments` / `createComment` / `updateComment` / `deleteComments` 四个都要给，缺一个 import 就炸）。
- ⚠️ **antd 6 的 `Tabs` 是懒挂载** ⇒ 页签没点开 ⇒ 面板里没有那个组件 ⇒ 用例要**先点开再断言**（项目详情页那条「评论」页签的用例就是先 `userEvent.click(getByRole('tab', { name: '评论' }))`）。
- ⚠️ **既有那条「页签顺序」断言要按插入更新**（`detail.test.tsx` 里 #491 的 `expect(labels).toEqual([...])`）⇒ #493 插入「评论」后是 **8 个** ⇒ 只**插入**、既有 7 个的相对顺序不变。
- ⚠️ **评论面板的 `data-testid` 改成了通用名**（默认 `comments-panel` / `comment-item` / `comment-send` …，原来是 `task-comments-panel` / `task-comment-item` …）⇒ ⇒ **任务侧传 `testIdPrefix="task"`** ⇒ 旧 id **逐字保留** ⇒ **既有 e2e 脚本不用改**；别的调用处若按旧 id 找元素 ⇒ 用新的通用 id。
- ⚠️ **本地跑 e2e 要先 `npm run build`**（playwright 的 `webServer` 起的是 **preview（生产构建）**，不是 dev server）⇒ 端口 **8010**。
- ⚠️ **浏览器模式偶发 provider 级 unhandled 报错**（`vitest-browser-react` 的 `mark()`）与一条**既有**的 `MeetingModalForm.test.tsx` 偶发红（该文件本单**没碰**）⇒ 单独跑都是绿的 ⇒ **与本单无关**，别去「修」它。
- ⚠️ **`frontend/node_modules` 在本工作区是真实目录拷贝** ⇒ ⛔ 别换成 junction/symlink。
