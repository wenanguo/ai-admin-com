# 任务详情抽屉：详情区响应式三列 + 抽屉加宽（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #599 · PR （本单）
- **一句话**：任务详情抽屉的详情区从**一列**改成**响应式多列**（宽屏三列 · 小字段一行三列 · 长字段独占一行），抽屉**加宽 560 → 760**（评论合并布局与刷新 / AI 拆任务 / 错误提示全部保留）。

## 状态

**已完成**（分支 `feat/599-task-detail-columns`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| （本单） | `frontend/src/components/pm/task/TaskDetailDrawer.tsx`：① `Descriptions` 的 `column={1}` ⇒ **`column={DETAIL_COLUMNS}`**（`{ xs: 1, sm: 2, md: 3 }` ⇒ 宽屏三列 / 中屏两列 / 窄屏一列）② **四个长字段**（任务标题 · 任务描述 · 阻塞原因 · 标签）加 `span: FULL_ROW_SPAN`（响应式 `{ xs: 1, sm: 2, md: 3 }` ⇒ **任何断点都独占整行**）③ `<Drawer width={560}>` ⇒ **`width={760}`**。**字段内容 / 渲染逻辑一个字没改。** |
| （本单） | `frontend/src/components/pm/task/TaskDetailDrawer.test.tsx`：**新增**一个 `describe`（issue #599）两条 —— ① 宽屏下详情区**有一行是三格**（不是一列）② **长字段独占一行**（`colSpan === 3`）⇒ 既有那批字段断言**全部保留**。 |
| （本单） | `scripts/e2e/task-detail-drawer.static.cjs`：**新增**三条断言（响应式多列 · 长字段 `span` ≥ 4 处 · 抽屉宽 760）。 |

**下一步**：无（本单做完；合并与关 issue 由协调者做）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **`span` 用**响应式对象**（`{ xs: 1, sm: 2, md: 3 }`）而不是固定数字** | 固定 `span: 3` 在**窄屏（一列）**下会算出一个不存在的三列宽 ⇒ 内容溢出/错位 ⇒ ⇒ 跟着列数走才永远「整行」 | 固定数字 ⇒ 窄屏下布局坏掉 |
| **「长字段」= 任务标题 / 任务描述 / 阻塞原因 / 标签** | 人点名的两类：**小字段**（类型 / 状态 / 优先级 …）一行三列；**长字段**（任务描述）一行一列 ⇒ 标题 / 阻塞原因 / 标签同属「长」⇒ 一起整行 | 把描述也塞进三列 ⇒ 长文本被挤成一条细缝 |
| **只动 `TaskDetailDrawer`**，共享骨架 `DetailDrawer` 仍 `column={1}` | issue 明确要求「⛔ 不改 `DetailDrawer.tsx`（里程碑 / 风险 / 项目抽屉的 `column={1}` 不动）」⇒ 那三个域字段少 ⇒ 多列反而难看 | 顺手改共享骨架 ⇒ 三个域的详情区都变形 ⇒ 超出范围 |
| **抽屉加宽到 760**（而不是让三列挤在 560 里） | 人原话里就点了「三列」⇒ 560 宽放三列每格只有 ~170px ⇒ 中文标签 + 日期会被折行 ⇒ ⇒ 加宽是最小代价 | 不加宽 ⇒ 三列变成「三根面条」⇒ 等于没优化 |
| **详情区的字段顺序一个字不动** | 只调布局 ⇒ 内容与顺序**一个字不改**（issue 验收标准）⇒ 既有那批字段断言全部保持通过 | 顺手重排字段 ⇒ 既有断言全红 ⇒ 变成大改动 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/dev-599

# ① 单测
cd frontend && npx vitest run src/components/pm/task/TaskDetailDrawer.test.tsx

# ② 类型 + lint + 静态守卫
cd .. && npm run lint && npm run e2e:static

# ③ e2e（先 build：playwright 跑生产构建产物）
cd frontend && npm run build && npx playwright test e2e/pm-task.spec.ts e2e/pm-task-gantt.spec.ts
```

实测（本地）：`TaskDetailDrawer.test.tsx` **15 条全绿** · `src/components/pm/task` **211 条全绿** · `npm run e2e:static` **40 条全绿** · e2e（`pm-task` / `pm-task-board` / `pm-task-comments` 25 条 + `pm-task-gantt` / `pm-task-gantt-lightbox` / `task-tab-layout` 30 条）**全绿**。

## 坑与提醒

- ⚠️ **antd `Descriptions` 的 `column` 断点看的是「视口宽度」**，不是抽屉宽度 ⇒ 抽屉 760 宽但视口窄（手机）时仍然是**一列**（这是对的 ⇒ 窄屏就该一列）。
- ⚠️ **工作区里 `npm run build` 会失败**（1063 个 `Module not found`）：工作区的 `frontend/node_modules` 是**指向主 checkout 的 junction** ⇒ **utoopack 解析不过** ⇒ ⇒ 构建冒烟在**主 checkout** 里做（签出分支文件 → build → 拷 `dist` 回工作区 → 跑 e2e）⇒ **签出前先看主 checkout 在哪个分支**（PM agent 也在用它）⇒ **用完立刻恢复**。
- ⚠️ **共享主 checkout 会带上别人的本地改动**：合并脚本 / PM 的 `git checkout` 可能把我上一单的文件带过来 ⇒ ⇒ 开工前 `git status --short` 看一眼 ⇒ 不属于我的改动**及时清掉**（别让它们混进别人的提交）。
