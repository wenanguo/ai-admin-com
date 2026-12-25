# 任务详情与评论合并到一个抽屉 + 评论改「单输入框内 @」（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #584 · PR （本单）
- **一句话**：把**任务详情**与**任务评论**合并进**同一个抽屉**（上详情 / 中评论滚动 / 下固定输入框）⇒ 任务列表操作列的「评论」入口**删掉** ⇒ 评论输入区改成**一个**输入框（antd `Mentions`，输入框内 `@` 选人），那个独立的「@ 某人」多选下拉**删掉**（5 类目标一起换）。

## 状态

**已完成**（分支 `feat/584-task-detail-comments-merged` · 提交 `89ee5cd3`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `89ee5cd3` | **新增** `frontend/src/components/pm/comment/CommentInput.tsx`：**一个**输入框（antd `Mentions`）—— 输入 `@` ⇒ 远程搜人 ⇒ 选中插入 `@姓名`；`options` 的 `value` = **姓名**（rc-mentions 插进文本的就是 `option.value`）⇒ 用户 id 从候选列表反查。 |
| `89ee5cd3` | `CommentEditor.tsx`：**删掉**那个独立的 `Select`（`…comment-mention-select` 这个 testid 随之没了）⇒ 改用 `CommentInput` ⇒ 按钮行（取消 / 保存 / 发送）保留。 |
| `89ee5cd3` | `CommentCard.tsx`：回复框也换成**同一个** `CommentInput`（`…comment-reply-editor` / `…comment-reply-send` 两个 testid **保留**）⇒ 以前的 `Input.TextArea` 删掉。 |
| `89ee5cd3` | `useCommentPanel.ts`：`handleMentionChange(ids)` ⇒ `handleMentionSelect(user)`（只能加不能减）⇒ 新增 `activeMentions(text, list)` ⇒ **发送 / 保存 / 回复前按「文字里还有没有 `@名字`」过滤** ⇒ 删掉 `@某人` ⇒ `user_ids` 里不再有他；回复也支持 @（形状不变）。 |
| `89ee5cd3` | `CommentsPanel.tsx`：新增 `fill` prop（内嵌时**列表自己滚**（`flex:1` + `overflow:auto`）· **输入框固定底部**）⇒ 高度从外到内一层层传下去。 |
| `89ee5cd3` | `TaskDetailDrawer.tsx`：**内嵌**通用评论面板（`embedded` + `fill` + `testIdPrefix="task"` ⇒ testid 仍是 `task-comments-panel` / `task-comment-item` …）⇒ 结构 = **详情区（自己可滚 · `maxHeight: 40%`）· 评论列表（自己可滚）· 输入框（固定底部）** ⇒ 抽屉 body `overflow: hidden`（不然两条滚动条）⇒ ⛔ 没有 `…:query` 权限 ⇒ **整段不渲染**。 |
| `89ee5cd3` | `TaskListView.tsx`：**删掉**操作列的「评论」按钮（`commentRecord` 状态 · `openComments` / `closeComments` · 独立的 `<CommentsPanel>`）⇒ 「详情」按钮保留。 |
| `89ee5cd3` | 断言同步（**没有删断言**，全部改成钉新口径）：`TaskDetailDrawer.test.tsx`（只读收窄到**详情区** + 抽屉里唯一的可编辑控件是评论输入框 + 评论面板在抽屉里 + 没权限不渲染）· `TaskListView.test.tsx`（操作列**不再有**「评论」+ 改从「详情」进评论取数）· `CommentsPanel.test.tsx`（@ 选人改成 `Mentions` 三条 + 删掉 `@名字` 不再算）· `TaskBoard.test.tsx` / `TaskGantt.test.tsx`（补 `useModel` 与评论 service 的 mock）。 |
| `89ee5cd3` | 守卫同步：`task-detail-drawer.static.cjs`（「不许出现表单控件」收窄到**详情区** + 新增「评论并进抽屉」「详情区自己可滚」两条）· `comments-panel-card.static.cjs`（去掉 `comment-mention-select` ⇒ 加 `comment-input` / `comment-reply-input` + 新增一节「单输入框」5 条）。 |
| `89ee5cd3` | e2e `frontend/e2e/pm-task-comments.spec.ts`：改成**从「详情」进**（新增 `openTaskDetailDrawer` 助手）⇒ @ 人改成「输入框内 `@` ⇒ 弹候选 ⇒ 点「管理员」」。 |

**下一步**：无（本单做完；合并与关 issue 由协调者做）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **详情区自己可滚（`maxHeight: 40%` + `overflow: auto`）**，评论列表也自己滚 | issue 验收要求「详情区太长时也有办法看到」⇒ 两种实现都行（详情区可滚 / 整段限高）⇒ **选了「详情区限高 + 自己滚」** ⇒ 评论列表拿到剩下的高度 | 详情区不滚 ⇒ 详情一长就把评论区挤到看不见 ⇒ 等于没合并 |
| **抽屉 body `overflow: hidden`** | body 默认自己滚 ⇒ 里面再有一块滚动区 ⇒ **两条滚动条** ⇒ 人 2026-12-14 那次「多一条滚动条」的账刚还完 | 两条滚动条 ⇒ 又回到 #306 那个老问题 |
| **`Mentions` 的 `options[].value` 设成「姓名」而不是 id** | rc-mentions 插进文本的**就是 `option.value`** ⇒ 设成 id 会把「@7」插进正文 ⇒ ⇒ 用户 id **从候选列表反查** | 正文里出现 `@123` ⇒ 用户看到的是 id 不是名字 |
| **@ 的人按「文字里还有没有 `@名字`」过滤后再提交** | issue 验收：「删掉 `@名字` 后，`user_ids` 不再包含他」⇒ 单输入框可以**直接把字删掉** ⇒ 只记「选过谁」不够 | 幽灵 @ ⇒ 后端通知了没被 @ 的人 |
| **回复框也用同一个 `CommentInput`** | issue 验收：「回复（嵌套线程）与编辑态都用同一套单输入框」⇒ ⇒ 顺带让**回复也能 @**（形状不变） | 回复框是另一套实现 ⇒ 改一处要改两处 |
| **`CommentsPanel` 加 `fill` prop，而不是在抽屉里自己拼** | 面板是**通用**的（5 类目标）⇒ 布局能力属于面板 ⇒ 抽屉只负责「嵌进来 + 给高度」 | 在抽屉里自己拼列表 ⇒ 面板的布局逻辑散到两处 |
| **没有 `…:query` 权限 ⇒ 抽屉里整段不渲染** | 以前「评论」按钮就按 `…:query` 门控 ⇒ 门控**不能因为合并就消失** ⇒ 渲染一个空评论区是倒退 | 没权限的人看到空评论区 ⇒ 以为没有评论 |
| **「只读」这条收窄到「详情区」** | issue 明写「#359 的『只读 · 输入控件数为 0』口径被本单覆盖」⇒ ⇒ 断言**反转成新口径**（明确允许 1 个评论输入） | 保留旧断言 ⇒ 抽屉永远打不开评论功能 |
| **其他三个抽屉（里程碑 / 风险 / 项目）一个字不动** | issue ⛔ 明确要求（它们的 `DetailDrawer` 与测试都不动）⇒ ⇒ 只有**编辑器**换了（`CommentEditor` 是共用的 ⇒ 5 类目标一起换） | 顺手改 ⇒ 超出范围 + 它们的测试要重写 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/dev-584/frontend

# ① 单测（评论 + 任务详情 + 列表）
npx vitest run src/components/pm/comment src/components/pm/task

# ② 整仓单测
npx vitest run

# ③ 类型 + lint（根目录）+ 静态守卫
cd .. && npm run lint && npm run e2e:static

# ④ e2e（先 build：playwright 跑生产构建产物）
cd frontend && npm run build && npx playwright test e2e/pm-task-comments.spec.ts e2e/pm-task.spec.ts
```

## 坑与提醒

- ⚠️ **工作区里 `npm run build` 会失败（1063 个 `Module not found`）**：工作区的 `frontend/node_modules` 是**指向主 checkout 的 junction** ⇒ **utoopack（Rust 打包器）解析不过这个 junction**（Node 解析得过 ⇒ vitest / tsc 都正常 ⇒ **只有 build 会炸**）。
  ⇒ **e2e 的产物在主 checkout 里 build**：主 checkout 签出本分支的 `frontend/src` `frontend/e2e` `scripts` → `npm run build` → 把 `frontend/dist` 拷进工作区 → 工作区里跑 playwright。
  ⇒ ⚠️ **主 checkout 里会多出一个未跟踪的新文件**（`CommentInput.tsx`）⇒ `git checkout main -- frontend/src` **不会**删掉它 ⇒ ⇒ **记得手动删**。
- ⚠️ **vitest（browser 模式）里 `userEvent.type` 输中文** ⇒ **不发 keyup** ⇒ rc-mentions 的 `onSearch` **不会触发** ⇒ 测试里**必须用 ASCII 关键词**（`'@zh'`）⇒ 候选名可以是中文（mock 返回固定列表）。
- ⚠️ **antd `Mentions` 的候选下拉类名**是 `.ant-mentions-dropdown` + `.ant-mentions-dropdown-menu-item`（**不是** `.ant-select-dropdown` / `.ant-mentions-menu-item`）。
- ⚠️ **Playwright 的 `fill()` 不会触发 keyup** ⇒ e2e 里要「输入 `@`」必须用 `pressSequentially(' @')`（不能用 `fill`）。
- ⚠️ **抽屉里内嵌评论面板 ⇒ 别的测试文件也会被牵连**：`TaskBoard.test.tsx` / `TaskGantt.test.tsx` 的 `@umijs/max` mock **缺 `useModel`** ⇒ 报「useModel is not a function」⇒ ⇒ 凡是**渲染详情抽屉**的测试都要补 `useModel` + 评论 service 的 mock。
- 📌 **范围外的发现**：`PermissionModal.test.tsx` 有一条**既有随机红**（issue #193 / #462 的老账），本单没碰那个文件 ⇒ 单跑即绿。
