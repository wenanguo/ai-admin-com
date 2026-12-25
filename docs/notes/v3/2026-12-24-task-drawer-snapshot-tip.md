# 任务详情抽屉：去掉顶部那条讲数据来源的提示框（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #580 · PR （本单）
- **一句话**：任务详情抽屉（`TaskDetailDrawer.tsx`）顶部那条蓝色 info 提示框（讲「数据来自哪」）**删掉** ⇒ 「刷新」「AI 拆任务」两个按钮与**刷新失败时的错误提示**保留 ⇒ **其他三个抽屉（里程碑 / 风险 / 项目 · `DetailDrawer.tsx`）一个字不动**。

## 状态

**已完成**（分支 `feat/580-task-drawer-snapshot-tip` · 提交 `b82b05b8`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `b82b05b8` | `frontend/src/components/pm/task/TaskDetailDrawer.tsx`：**删掉**那条 `type="info"` 的 `Alert`（含两句文案）⇒ 顶部那个 flex 行**只剩两个按钮**（`task-detail-refresh` / `task-ai-split-button`，位置不变 ⇒ 加 `justifyContent: 'flex-end'` 保持贴右）；**刷新失败**的 `type="error"` `Alert` **保留**；`Alert` 的 import **保留**（错误提示还在用）⇒ 文件里**不再有**那两个文案字面量（**注释里也清了**）。 |
| `b82b05b8` | `frontend/src/components/pm/task/TaskDetailDrawer.test.tsx`：顶部那条用例**改成钉新口径**（「不存在」+ 抽屉里没有 `.ant-alert-info`）⇒ **没有删断言**；刷新那条用例**删掉**「标注变了」的两行、**换成**「刷新后也不许冒出那条提示」；「没 `…:detail` 权限」那条用例**改成**断言「不存在」。 |
| `b82b05b8` | `frontend/src/components/pm/task/TaskListView.test.tsx`：列表「点详情打开抽屉」那条用例**改成**断言「不存在那条提示」（**没删**）。 |
| `b82b05b8` | `scripts/e2e/task-detail-drawer.static.cjs` ④ 段：两条「必须标注」的断言 ⇒ **一条**「⛔ 不许再有那条提示框」（查三个字面量 + 不许有 `type="info"`）⇒ 头部说明同步改。 |
| `b82b05b8` | `scripts/e2e/gantt-actions.static.cjs` ⑤ 段：原来四条「文案视图无关」的断言 ⇒ **两条**「⛔ 顶部没有那条提示框」+「不许写『数据来自列表快照』」⇒ 头部小节标题同步改。 |

**下一步**：无（本单做完；合并与关 issue 由协调者做）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只删任务详情抽屉**，其他三个抽屉（`DetailDrawer.tsx`）**一个字不动** | issue ⛔ 明确要求 ⇒ 那三个抽屉的提示框是**里程碑 / 风险 / 项目**的快照来源说明（各自组件、各自的测试） | 顺手改掉 ⇒ 违反 issue + 它们的测试（`MilestoneDetailDrawer` / `RiskDetailDrawer` / `ProjectDetailDrawer` 三套）会红 |
| **删的是整块 `Alert`（含两句文案）**，不是只改文案 | 人要的是「**不要**这个文字说明框」⇒ 留个空壳没意义 | 改文案 ⇒ 框还在 ⇒ 人还是看到那个蓝框 ⇒ 需求没满足 |
| **断言改成钉「不存在」**，不是删掉 | issue 验收标准明写：「改成钉住新口径（不存在该提示）而不是简单删掉」⇒ 顺便守住「不许复活」 | 删掉断言 ⇒ 下一个人把蓝框加回来也没人拦 |
| **静态守卫把「不许有 `type="info"`」也钉上** | 光查两个中文字面量不够 ⇒ 有人换个说法写个 info 框就绕过去了 | 守卫有洞 ⇒ 提示框复活但 CI 绿 |
| **按钮位置保持贴右**（加 `justifyContent: 'flex-end'`） | 以前那条例 info 框 `flex: 1` 把两个按钮顶到了右边 ⇒ 删掉它若不管，两个按钮会突然跳到左边 | 布局漂移 ⇒ 属「范围外的副作用」 |
| **`Alert` 的 import 保留** | 刷新失败的 `type="error"` 还在用 | 直接删 import ⇒ 编译错（`tsc` 会抓到） |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/dev-580/frontend

# ① 单测（抽屉 + 列表）
npx vitest run src/components/pm/task/TaskDetailDrawer.test.tsx src/components/pm/task/TaskListView.test.tsx

# ② 整仓单测
npx vitest run

# ③ 类型 + lint（根目录）+ 静态守卫
cd .. && npm run lint && npm run e2e:static

# ④ e2e（先 build：playwright 跑生产构建产物）
cd frontend && npm run build && npx playwright test e2e/pm-task.spec.ts e2e/pm-task-gantt.spec.ts
```

## 坑与提醒

- ⚠️ **工作区里 `npm run build` 会失败（1063 个 `Module not found`）**：工作区的 `frontend/node_modules` 是**指向主 checkout 的 junction** ⇒ **utoopack（Rust 打包器）解析不过这个 junction**（Node 解析得过 ⇒ vitest / tsc 都正常 ⇒ **只有 build 会炸**）。
  ⇒ **e2e 的产物在主 checkout 里 build**：主 checkout 签出本分支的那几个文件 → `npm run build` → 把 `frontend/dist` 拷进工作区 → 工作区里跑 playwright（`webServer` 用工作区的 `dist`）。
  ⇒ **别把这个报错误判成代码坏了**。
- ⚠️ **有一个「顺手才发现」的受影响文件不在 issue 清单里**：`frontend/src/components/pm/task/TaskListView.test.tsx` 也断言了那条提示框（列表点「详情」的那条用例）⇒ **不改它就红** ⇒ 本单一并改成钉「不存在」。
- ⚠️ **`frontend/e2e/**` 里没有任何一条断言碰那条提示框**（只断言抽屉可见 + 抽屉里有任务标题）⇒ e2e 不用改。
- 📌 **范围外的发现**：删掉那条提示框 ⇒ 抽屉里**不再有任何**关于数据新鲜度的文字 ⇒ 用户若想知道数据是不是旧的，只能自己点「刷新」（或看列表刷新时间）。这是人明确要的取舍，**记在这儿**以备后问。
