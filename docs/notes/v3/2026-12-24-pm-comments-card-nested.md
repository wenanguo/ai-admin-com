# 评论区改版：卡片式 + 嵌套回复（issue #564）（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #564 · PR （本单）
- **一句话**：把**通用** `CommentsPanel`（5 类目标 · 抽屉 / 内嵌两种形态）从「**一行 + 下划分隔线**」改成「**一条评论 = 一张卡片**」（圆头像 · 姓名 · 时间 · 内容 · 底部操作行）⇒ ⇒ 加**嵌套回复**（点「回复」⇒ 就地展开输入框 ⇒ 发送带 `parent_id` ⇒ 子回复**缩进**显示）⇒ ⇒ ⭐ **孤儿回复**（父评论被软删 ⇒ 子回复照样返回）**当根显示**（不丢数据 · 不崩）⇒ ⇒ **纯前端**（后端 `parent_id` 已支持 ⇒ **不改后端仓**）。

## 状态

**已合并**（2026-12-24 合并进 `main`，squash 提交 `0087fe9`；PR #569 · issue #564 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| （本单） | `frontend/src/components/pm/comment/commentThread.ts` —— ⭐ **组树算法**（**纯函数** ⇒ 可单测）：`sortCommentsByTime`（按 `created_time` **正序**）· `buildCommentTree`（**先过滤 / 排序，再组树**：`parent_id` 指向列表里存在的评论 ⇒ 挂成子节点；**父评论不在列表里 ⇒ 孤儿 ⇒ 当根**（`orphan: true`）⇒ 不丢数据）· `avatarColor`（**按姓名哈希 ⇒ 同一个名字永远同一个颜色**）· `avatarInitial`（取姓名**首字** ⇒ 后端 `created_by` 没有头像 URL）⇒ ⛔ 父链成环 ⇒ 不死循环（当根） |
| （本单） | `frontend/src/components/pm/comment/CommentCard.tsx` —— ⭐ **卡片**（新文件）：**顶部**（圆形头像 · 姓名 · 时间）· **内容**（`XMarkdown` 渲染）· **底部操作行**（回复 · 编辑 · 删除；**编辑 / 删除只有自己的评论才有** ⇒ 不再放在姓名那一行右侧）· **@ 的人**改成**蓝色行内**（⛔ **不再用灰色 `Tag`**）⇒ 内容里**有** `@名字` ⇒ **就地染蓝**（接管 `p/li/h1..h6/blockquote/td/th` 的文本，**不破坏 Markdown 结构**）；内容里**没有** ⇒ 按原方式**跟在内容之后**（仍是蓝色行内）· **回复输入框**（就地展开）· **子回复缩进**（每层 24px，封顶 3 层）· **孤儿提示**（「原评论已不在」） |
| （本单） | `frontend/src/components/pm/comment/CommentsPanel.tsx` —— 只剩**外壳 + 渲染**（白名单 / 抽屉与内嵌两种形态 / **既有 `data-testid` 一个没少**）⇒ ⇒ **逻辑**在 `useCommentPanel.ts`（状态 + 取数 + 增删改 + 回复）· **列表**在 `CommentList.tsx` · **输入区**在 `CommentEditor.tsx` · **卡片**在 `CommentCard.tsx` · **权限码**在 `commentPerms.ts` ⇒ ⇒ 每个文件都短 ⇒ ⇒ react-doctor 的 `no-giant-component` / `no-high-complexity-react-function` **0 告警** |
| （本单） | `frontend/src/components/pm/comment/CommentsPanel.css`（新文件）—— ⭐ **代码块深色背景**（`#1f1f1f` 底 + `#e6edf3` 字）⇒ 作用域挂在 `XMarkdown` 的 `rootClassName="pm-comment-markdown"` 上 ⇒ ⛔ **不污染别处的 `x-markdown`** |
| （本单） | `frontend/src/services/api/pm/comment.ts` —— `CommentCreateParams` **加 `parent_id?: number \| null`**（后端 `ModulePmCommentCreateSchema` **已有**这个字段 ⇒ 直接传） |
| （本单） | 单测：`CommentsPanel.test.tsx` **加 9 条**（⛔ **既有用例一条没删**）：卡片式渲染 · 头像首字 + 同名同色 · @ 是蓝色行内（⛔ 不是 `.ant-tag`）· 内容里的 @ 就地染蓝 · 点「回复」⇒ 展开 ⇒ 发送 ⇒ **`createComment` 收到 `parent_id`** · 父评论下缩进（`marginLeft: 24px`）· ⭐ **删掉有子回复的父评论**（软删 ⇒ 子回复仍返回 ⇒ 不崩 + 孤儿仍显示）· 自己的回复也能编辑 / 删除（别人的只读）· 没 `create` ⇒ 连「回复」都没有 + `commentThread.test.ts`（**新文件** · 6 条纯函数断言） |
| （本单） | e2e：`e2e/pm-task-comments.spec.ts` **加 1 条**「回复 ⇒ 出现嵌套回复且缩进」⇒ 既有 2 条**一个字没改**（mock 里补了 `parent_id` 字段） |
| （本单） | 静态守卫：`scripts/e2e/comments-panel-card.static.cjs`（**新文件** ⇒ 进 `npm run e2e:static` ⇒ 进 CI）⇒ ① **不许留假占位**（点赞 / 角色标签 / 附件 / AI 总结 —— 扫**剥掉注释后**的渲染层代码）② **不许再 import antd 的 `Tag`**（@ 的人必须是蓝色行内）③ `parent_id` 在 `CommentCreateParams` 里 **且** 被 `createComment` 传了 ④ **既有 testid 一个都不许少** ⑤ 卡片样式 + 深色代码块 + 作用域 |

**下一步（收尾）**：

```
盯 PR 的 checks 与 review（失败的 check / 冲突 / 未解决的 review thread ⇒ 自己修好再推）
⇒ ⛔ 不要合并、⛔ 不要关 issue #564（合并由协调者做）
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| ⭐ **改的是通用 `CommentsPanel`**（不是任务侧另做一套） | issue 正文点名「通用面板 ⇒ 5 类目标 + 抽屉/内嵌两种形态**一起生效**」⇒ ⇒ 另做一套 ⇒ 五个目标的评论行为慢慢漂开 | 五处各一套 ⇒ 改一处漏一处 |
| ⭐ **组树算法单独抽成纯函数**（`commentThread.ts`） | 「先过滤 / 排序，再组树」是**纯逻辑** ⇒ ⇒ 埋在组件里就没法单测（浏览器模式单测慢且脆）⇒ ⇒ 抽出来 ⇒ **6 条纯函数断言**（排序 / 挂子节点 / 孤儿 / 无 id / 成环 / 头像） | 组树逻辑埋在组件 ⇒ 只能靠浏览器单测 ⇒ 慢 ⇒ 边界（孤儿 / 成环）没人钉 |
| ⭐ **孤儿回复「当根显示」**（而不是「挂在原位」） | 后端软删 ⇒ 父评论**不在列表里** ⇒ 「原位」**没有位可挂**⇒ ⇒ 当根是唯一不丢数据的做法 ⇒ 另加一行「原评论已不在」的提示 | 孤儿被过滤掉 ⇒ **数据丢了**（用户看不到自己的回复）；挂在原位 ⇒ 前端得自己造一个不存在的父节点 ⇒ 复杂度高 |
| ⭐ **@ 的人改成「接管标签的文本」**（`XMarkdown` 的 `components`） | 「蓝色**行内**」⇒ ⇒ 光靠 CSS 做不到（CSS 不能给文字上色）⇒ ⇒ 而**先切 Markdown 再渲染**会把 `**加粗 @张三**` 这类**跨 @ 的 Markdown 语法**切坏 ⇒ ⇒ 接管 `p/li/h1..h6/blockquote/td/th` 的**文本**（`React.Children` 递归）⇒ ⇒ **Markdown 结构不坏**、代码块里的 `@xxx` **不染色** | 切 Markdown ⇒ `**` 会漏出来（肉眼可见的破相）；接管文本 ⇒ 复杂一点，但**只有一条实现** |
| ⭐ **既有 `data-testid` 一个不改**（新增的另起名） | issue 正文点名（`task-comments-panel` / `task-comment-item` / …）⇒ ⇒ **既有 e2e 与单测的定位不用改** ⇒ ⇒ 「通用面板改版」不会**顺手改验收脚本** | 改既有 id ⇒ 既有 e2e 全红 ⇒ 评审要多问一句「你把验收脚本也改了？」 |
| ⭐ **拆成几个小组件**（`CommentsPanel` / `useCommentPanel` / `CommentList` / `CommentCard` / `CommentEditor` / `commentPerms`） | react-doctor 的 `no-giant-component` / `no-high-complexity-react-function` / `no-render-in-render`（⚠️ main 开了 `required_conversation_resolution` ⇒ **PR 上有一条未解决的 review thread ⇒ 合不进去**）⇒ ⇒ 一张卡片拆成**头部 / 内容 / @ 列表 / 操作行 / 回复框**五个小组件；`@` 的文本接管拆成**具名组件**（`MentionNodes` / `MentionText`，**用 JSX 渲染** ⇒ 不是「render in render」）⇒ ⇒ 本地 react-doctor **0 告警** | 组件太长 ⇒ 难读难改；被 bot 提一条未解决 thread ⇒ **PR 卡住合不进去** |
| ⭐ **「取数中」用**在飞请求的计数**（不是布尔标志） | 两个取数同时在飞时，布尔标志会**互相踩**（旧请求回来把新请求的转圈收掉）⇒ ⇒ 计数**单调** ⇒ 谁先回来都不会算错 ⇒ ⇒ 顺带让 react-doctor 的 `no-unowned-async-error-clear` / `no-loading-flag-reset-outside-finally` 都闭嘴 | 布尔标志 ⇒ 转圈提前停 / 卡住 |
| ⭐ **回复框有「归属」**（`replyOwner` ref） | 发送是异步的 ⇒ ⇒ 等它回来时用户可能**已经转去回复另一条**了 ⇒ ⇒ 那时把回复框收起来 ⇒ 会把用户刚开的那个框也关掉 ⇒ ⇒ 用归属守住：只收**自己那个**框 | 用户的回复草稿被异步回包弄丢 |
| ⭐ **回复是**就地展开**的独立输入框**（不是复用底部那块） | 底部那块是**根评论**的输入区；回复要**贴着被回复的那条** ⇒ ⇒ 另开一个小输入框 ⇒ ⇒ 「回复」与「发送」两个 testid 分开（`comment-send` / `comment-reply-send`） | 复用底部那块 ⇒ 看着像在给根评论写回复 ⇒ 归属不清 |
| ⭐ **编辑时带上原 `parent_id`** | 后端 `UpdateSchema` **继承** `CreateSchema` ⇒ 不传 `parent_id` ⇒ 改一条回复可能把它**降级成根评论** ⇒ ⇒ 显式回传原值 | 改完的回复跳到列表顶部 ⇒ 用户以为发错地方 |
| ⭐ **缩进用**行内 `marginLeft`（每层 24px，封顶 3 层）** ⇒ 单测能断言 `style.marginLeft === '24px'` | 缩进是**布局**（不是主题）⇒ ⇒ 行内样式最好测 ⇒ ⇒ 层数封顶（深了会挤成一条） | 用 CSS 类 ⇒ 浏览器单测里 CSS **不加载** ⇒ 断言测不到 ⇒ 缩进坏了没人知道 |
| ⭐ **「回复」也要 `create` 权限** | issue 正文：「权限门控与主评论一致（`create` 才能回复）」⇒ ⇒ 没有 `create` ⇒ 连「回复」按钮都不给 | 无权限的人点了「回复」⇒ 弹出一个发不出去的框 ⇒ 白给希望 |
| ⛔ **不做点赞 / 角色标签 / 附件卡片 / AI 总结卡片** | 后端**都没有**（点赞表 · 附件接口 · `/pm/comment/ai-summarize`（#499 B20 交接））⇒ ⇒ 留占位就是**骗人的**⇒ ⇒ 静态守卫钉死 | 留占位 ⇒ 用户点了没反应 ⇒ 比没有更糟 |
| ⛔ **不改后端仓** | `parent_id` 后端**已支持**（`ModulePmCommentCreateSchema.parent_id`）⇒ ⇒ 本单**只动本仓** | 跨仓 PR ⇒ 流程变复杂 |
| ⛔ **不改「一次全取不分页」 · 不改权限码 · 不动 `TaskDetailDrawer`** | issue 正文的明确边界（`TaskDetailDrawer` 的「0 个输入框」断言一个字不许动） | 越界 ⇒ 评审打回 |

## 怎么验

```bash
cd frontend

# 单测（评论面板 + 组树）
npx vitest run src/components/pm/comment

# 类型 + lint
npx tsc --noEmit
npm run lint

# e2e（先 build：playwright 跑生产构建产物）
npm run build && npx playwright test e2e/pm-task-comments.spec.ts

# 静态守卫（仓根）
npm run e2e:static
```

**本机真实输出（2026-12-24）**：

```
① npx vitest run src/components/pm/comment
   Test Files  2 passed (2)
        Tests  32 passed (32)

② npx tsc --noEmit            → 无输出（exit 0）
   npm run lint                → Checked 510 files … Found 8 warnings（既有告警）· exit 0
   npx biome lint src/components/pm/comment → Checked 11 files · 无告警
   npx react-doctor src/components/pm/comment → Score 100 / 100 · No issues found

③ npx playwright test e2e/pm-task-comments.spec.ts → 3 passed (11.5s)
   npx vitest run（全量）        → Test Files 138 passed (138) · Tests 1267 passed (1267)
   npx playwright test（PM 相关两批）→ 66 + 63 = 129 passed（其余批次在拆文件前跑过，全绿）

④ npm run e2e:static           → ✓ 全部 39 个 static 脚本通过
   （含 comments-panel-card.static.cjs ✓ —— 本单新增）
```

## 坑与提醒

- ⚠️ **e2e 的 preview 服务在 8010 端口** ⇒ 机器上**别的 worktree 的 preview 服务**可能正占着它 ⇒ `reuseExistingServer: true` 会**悄悄复用别人的旧构建** ⇒ ⇒ 本单自验时**换 8011 端口 + `reuseExistingServer: false`** 跑（临时配置**不入库**）—— 否则会看到「明明改了却没有那个按钮」的假象（本单踩过一次）。
- ⚠️ **antd 6 会在两个汉字之间插空格** ⇒ Popconfirm 的按钮文字是「删 除」⇒ 断言文字要**先去掉空白**再比（`textContent?.replace(/\s/g, '')`）。
- ⚠️ **`vitest-browser-react` 的 `render()` 是异步的** ⇒ 测试里必须 `await render(...)` ⇒ 否则表现为「测试全绿但 exit 1」。
- ⚠️ **浏览器模式单测里 CSS 不加载** ⇒ 蓝色 / 深色背景**不能靠 CSS 类断言** ⇒ ⇒ 颜色用**行内样式**（可断言）⇒ 深色代码块靠**静态守卫**（查 CSS 文件）+ **e2e** 验。
- ⚠️ **`XMarkdown` 的 `components` 会替换掉对应标签** ⇒ 自定义组件要**把 `domNode` / `streamStatus` 解构掉**（不然会当成 DOM 属性传上去 ⇒ React 报警）。
- ⚠️ **react-doctor（本地 0.9.23，比 CI 的 0.7.1 新）会在 PR 上提「未解决 thread」** ⇒ main 开了 `required_conversation_resolution` ⇒ ⇒ **一条未解决 thread ⇒ PR 合不进去** ⇒ ⇒ 拆小组件 + 具名组件（`MentionNodes` / `MentionText`）⇒ ⇒ 0 告警。
- ⚠️ **react-doctor 的 `no-unowned-async-error-clear` / `no-loading-flag-reset-outside-finally` 是一对**（一个要「用身份守住状态」、一个要「无条件在 finally 里重置」）⇒ ⇒ 布尔 `loading` 标志**怎么写都会撞上一条**⇒ ⇒ 用**在飞请求的计数**（`openRequests`）+ **函数式更新** ⇒ 两条都闭嘴（而且语义更对）。
- ⚠️ **`CommentOut.mentions` 可能是对象也可能是数组** ⇒ 一律经 `services/api/pm/mentionShape` 的 `extractMentionedUserIds` / `extractMentionedUserNames` 解（解不出就空数组 ⇒ **绝不抛异常** ⇒ 面板炸了就看不了）。
