# 评论只留三维 + 里程碑/风险抽屉合并评论（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #591 · PR （本单）
- **一句话**：评论只保留 **任务 / 里程碑 / 风险** 三维（**项目评论页签删掉**、`project` 与 `meeting` 不再支持）；里程碑与风险的评论**照任务那样并进详情抽屉**（详情上 / 评论滚 / 输入框固定底部）。

## 状态

**已完成**（分支 `feat/591-comments-three-dims` · 提交 `50ebe061`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `50ebe061` | `comment/CommentsPanel.tsx`：`COMMENT_TARGET_TYPES` **5 类 → 3 类**（`task` / `milestone` / `risk`）⇒ `project` 与 `meeting` **不再支持**（传它们 ⇒ **一个请求都不发**、面板不渲染）。 |
| `50ebe061` | `pm/DetailDrawer.tsx`（里程碑 / 风险 / 项目**共用**的骨架）：新增 `comments` 槽位 ⇒ 抽屉 body 变纵向 flex（详情区**自己可滚** `maxHeight: 40%` · 评论列表自己滚 · **输入框固定底部**）⇒ 与 `TaskDetailDrawer`（#584）**同一套布局** ⇒ **没有评论时保持原布局**（不多一条滚动条）⇒ ⛔ 没有 `…:query` 权限 ⇒ **整段不渲染**。 |
| `50ebe061` | `MilestoneDetailDrawer.tsx` / `RiskDetailDrawer.tsx`：**删掉** `extra` 里的 `CommentEntry` 入口 ⇒ 改成 `comments={{…}}` 槽位（评论就在抽屉里）。 |
| `50ebe061` | `meeting/MeetingDetailDrawer.tsx`：**删掉**评论入口（会议不在三维里）⇒ 后端已有数据不动。 |
| `50ebe061` | `project/detail.tsx`：**删掉**「评论」页签（页签 **7 → 6**）⇒ 去掉 `CommentsPanel` import 与 `canQueryComments` 门控。 |
| `50ebe061` | `comment/CommentEntry.tsx`：**删除**（去掉里程碑 / 风险 / 会议后**已无任何使用者**）。 |
| `50ebe061` | 断言同步（**没有删断言**，全部改成钉新口径）：`CommentsPanel.test.tsx`（白名单 3 类 + **新增**「project / meeting 不再被支持」）· `project/detail.test.tsx`（页签 6 个 + **一个评论请求都不发」）· `MilestoneDetailDrawer.test.tsx` / `RiskDetailDrawer.test.tsx`（评论**并进抽屉** + 不再有入口 + 没权限不渲染；「只读」收窄到**详情区**）· `MeetingDetailDrawer.test.tsx`（**没有评论入口**）· `MilestoneListView.test.tsx` / `RiskListView.test.tsx`（「只读」收窄到**详情区**）。 |

**下一步**：无（本单做完；合并与关 issue 由协调者做）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **评论的「三列/整行」布局只写在 `TaskDetailDrawer`**，共享骨架 `DetailDrawer` 仍 `column={1}` | issue #591 说「三个抽屉的布局只有一份实现」指的是**评论槽位**（详情 / 评论 / 输入框）⇒ 那是 `DetailDrawer` 的事；**详情区的列数**是各域自己的字段密度 ⇒ 任务 17 个字段最需要多列 | 硬塞进共用骨架 ⇒ 里程碑 / 风险的字段被拉成多列（它们的字段少 ⇒ 反而难看） |
| **共享骨架 `DetailDrawer` 加 `comments` 槽位**，而不是各抽屉自己拼 | 三个抽屉的评论布局**只有一份实现**（issue 明确要求）⇒ ⇒ 里程碑 / 风险都只是传 `targetTypeCode` / `targetId` | 各自拼 ⇒ 两份布局代码 ⇒ 以后改一处漏一处 |
| **没有评论时** `DetailDrawer` **保持原布局**（不做 flex） | 项目抽屉没有评论 ⇒ 若也上 flex + `maxHeight: 40%` ⇒ 它的详情区被压到 40% 高 ⇒ **行为变了** | 无脑套 flex ⇒ 项目抽屉详情区变矮 ⇒ 超范围的副作用 |
| **`CommentEntry.tsx` 整个删掉** | 去掉里程碑 / 风险 / 会议后**零使用者** ⇒ 留着就是死代码（且它还带着旧的「独立抽屉」形态） | 留着 ⇒ 下一个人以为还能用 ⇒ 又把独立评论入口加回来 |
| **「只读」断言收窄到「详情区」**（而不是删掉） | #584 已经定过这个口径（抽屉里有评论输入框 ⇒ 「整个抽屉输入框数为 0」不成立）⇒ ⇒ 这次沿用 | 删断言 ⇒ 「详情区可编辑」这种回退没人拦 |
| **评论区的权限门控放在 `DetailDrawer` 里**（`…:query`） | 以前那个门控在 `CommentEntry` 里（按钮不渲染）⇒ ⇒ 合并进抽屉后**门控搬进骨架** ⇒ 没权限 ⇒ 整段不渲染（不是渲染空壳） | 忘了门控 ⇒ 没评论权限的人看到一块空评论区 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/dev-591

# ① 单测
cd frontend && npx vitest run src/components/pm/comment src/components/pm/milestone src/components/pm/risk src/components/pm/meeting src/pages/module_pm/project

# ② 类型 + lint + 静态守卫
cd .. && npm run lint && npm run e2e:static

# ③ e2e（先 build）
cd frontend && npm run build && npx playwright test e2e/pm-project.spec.ts e2e/pm-milestone.spec.ts e2e/pm-risk.spec.ts e2e/pm-meeting-tab.spec.ts
```

实测（本地）：单测 **1285 条全绿** · `npm run lint` 通过 · `npm run e2e:static` **40 条全绿** · e2e（`pm-project` / `pm-milestone` / `pm-risk` / `pm-meeting-tab` 58 条 + `pm-task-comments` / `pm-task` 18 条）**全绿**。

## 坑与提醒

- ⚠️ **改测试文件时要注意行尾**：仓里的测试文件是 **CRLF**（`git config core.autocrlf=true`）⇒ 用脚本改的时候**先归一成 LF 再替换、最后写回 CRLF**，否则 diff 会炸成整文件。
- ⚠️ **替换一个 `describe` 块**不能靠 `indexOf('});')` ⇒ 块里第一个 `});` 是 `beforeEach` 的结尾 ⇒ ⇒ 要**按大括号配对**找块尾。
- ⚠️ **工作区里 `npm run build` 会失败**（1063 个 `Module not found`）：工作区的 `frontend/node_modules` 是**指向主 checkout 的 junction** ⇒ **utoopack 解析不过** ⇒ ⇒ 构建冒烟在**主 checkout** 里做（签出分支文件 → build → 拷 `dist` 回工作区 → 跑 e2e）。
- ⚠️ **主 checkout 是共享的**：PM agent 正在用它（当时在 `docs/599-task-detail-layout` 分支上）⇒ ⇒ 用 `git checkout <分支> -- <路径>` 签出文件做构建会**弄脏它的工作区** ⇒ ⇒ **签出前先看 `git branch --show-current`**，用完**立刻恢复成它那个分支的内容**（`git checkout <它的分支> -- <路径>`）。
- 📌 **范围外的发现**：`CommentEntry` 删掉后，**没有任何地方能再开「独立评论抽屉」**了 ⇒ 以后若要「在别处看评论」，只能新写（别把 `CommentEntry` 复活）。
