# 任务页三视图：切换器横向对齐（切视图时不再向右跳）（2026-12-30）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #693 · PR #694
- **一句话**：任务页三个视图的「列表 / 看板 / 甘特」切换器**横向位置完全一致** ⇒ 切视图时按钮**不再左右跳**（改前从列表切到看板/甘特会向右跳 1~2px）。

## 状态

**已合并**（PR #694 · issue #693 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `fix(frontend): 看板/甘特的切换器补 4px 右边距（三视图横向对齐）` | `frontend/src/components/pm/task/TaskBoard.tsx` + `TaskGantt.tsx`：**四处**切换器（看板的 embedded 标题行 / 看板的 `ProCard` extra / 甘特的 embedded 标题行 / 甘特的 `ProCard` extra）各包一层 `<span style={{ marginRight: 4 }}>`（模块级常量 `SWITCHER_RIGHT_GAP_STYLE`）⇒ 与列表视图对齐；⛔ **不改 `TaskViewSwitcher` 组件本身** |
| 同上 | `frontend/e2e/task-workspace.spec.ts`：**新增 1 条**（独立页 `/pm/task` ⇒ 三视图切换器**右边缘 x 坐标**之差 ≤ 1px）· `frontend/e2e/task-tab-layout.spec.ts`：**新增 1 条**（项目详情页的「任务」页签 ⇒ 同上） |
| 同上 | 既有守卫 `scripts/e2e/task-view-switcher.static.cjs`：**第③组那条按新口径改**（`extra={<TaskViewSwitcher` ⇒ 允许外面包一层 `<span>`）⇒ **一条没删** |

**下一步（具体到文件与命令）**：

```
本单已完结。⭐ 关键点：列表那 4px 来自 ProComponents 的
  `.ant-pro-table-list-toolbar-setting-item { marginInline: 4px }`
  ⇒ 以后升级 ProComponents 时，这条断言（切换器右边缘之差 ≤ 1px）会告诉你有没有漂
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| ⭐ **方案 A：给看板 / 甘特补 4px**（不改列表） | 列表的 4px 来自 ProComponents 的 `.ant-pro-table-list-toolbar-setting-item { marginInline: 4px }` ⇒ 反过来去**覆盖**它 ⇒ ① ProComponents 升级可能被覆盖回去 ② 切换器会比左边三个图标**多探出 4px**（图标自己也有 `marginInline: 4px`）⇒ ⇒ 人 2026-12-29 拍板 A：**以列表为基准，给另外两个补上** | 覆盖样式 ⇒ 升级后漂 ⇒ 又变成一次「视觉回退」 |
| **改在**调用处**（包一层 `<span>`），⛔ 不改 `TaskViewSwitcher` 组件** | 组件是**三个视图共用**的 ⇒ 在组件里加 margin ⇒ 列表视图也会被加上（**列表是基准** ⇒ 不能动）⇒ ⇒ 只能在**看板 / 甘特的调用处**加 | 在组件里加 ⇒ 列表的切换器右移 4px ⇒ 基准自己歪了 ⇒ 变成另一种不一致 |
| **四处都改**（embedded 标题行 + `ProCard` extra，各两个视图） | 两个场景（独立页 / 详情页页签）各有一处落点 ⇒ 只改一处 ⇒ 另一个场景仍会跳 | 只改一个场景 ⇒ 另一个场景的跳动没修 ⇒ 用户还是会看到 |
| **断言钉「右边缘 x 坐标之差 ≤ 1px」**（不写死绝对像素） | 绝对 x 会随视口宽度 / 侧栏 / 字体漂 ⇒ 写成固定值 ⇒ 一漂就红 ⇒ 而这条断言的**意图**是「三视图切换器**同一个位置**」⇒ 只钉**差值** | 写死绝对值 ⇒ 大家开始改阈值 ⇒ 断言失效 |
| **既有守卫那条按实现改**（`extra={<TaskViewSwitcher` ⇒ 允许包一层） | 切换器**仍然在 `extra` 里**（口径没变）⇒ 只是外面多了一层包装 ⇒ 断言跟着实现改（**不是**放松口径） | 删掉那条 ⇒ 「切过去回不来」这个回归就没人守了 |

## ⭐ 实测像素（issue 明确要求：不许凭感觉改 ⇒ 改前/改后各一次）

**测量方法**：真浏览器（Playwright）里量**切换器元素**（`.ant-segmented`）的 `getBoundingClientRect().right`，三视图逐个切换各量一次。

| 场景 | 视图 | 改前 | 改后 |
| ---- | ---- | ---- | ---- |
| **项目详情页签**（embedded） | 列表 / 看板 / 甘特 | 1565 / 1569 / 1569（**差 4px**） | **1565 / 1565 / 1565（差 0px）** |
| **独立页** `/pm/task` | 列表 / 看板 / 甘特 | 1554 / 1558 / 1558（**差 4px**） | **1554 / 1554 / 1554（差 0px）** |

⇒ 那 4px 的来源：列表的切换器被 ProComponents 包在 `.ant-pro-table-list-toolbar-setting-item` 里 ⇒ 该 class 有 `marginInline: 4px`（**旁证**：#661 那条 e2e 实测「切换器离工具栏行右边缘 **4px**」）。

## 怎么验

```bash
cd frontend
npx playwright test e2e/task-tab-layout.spec.ts   # 详情页页签那条新断言（横向）
npx playwright test e2e/task-workspace.spec.ts    # 独立页那条新断言（横向）
npm run lint                                        # biome + tsc
cd .. && npm run e2e:static                         # 45 个脚本全绿
```

**反向验证**（撤掉那 4px ⇒ 两条横向断言**都必红**）：

```bash
git stash push frontend/src/components/pm/task/TaskBoard.tsx frontend/src/components/pm/task/TaskGantt.tsx
cd frontend && npx playwright test e2e/task-tab-layout.spec.ts -g "横向一致"
#   Error: 三个视图的切换器右边缘：1565 / 1569 / 1569 ⇒ 差了 4px
npx playwright test e2e/task-workspace.spec.ts -g "横向一致"
#   Error: 三个视图的切换器右边缘：1554 / 1558 / 1558 ⇒ 差了 4px
```

⇒ 而 **#682 的纵向断言**（上边缘之差 ≤ 4px）与 **#661 的「贴右」断言**（`switcherFlushRight ≤ 24px`）**继续成立**（本单没有动纵向）。

## 坑与提醒

- ⚠️ **量横向要量「同一个锚点下的绝对 x」**：本单用**切换器自身的右边缘**（三个视图在同一个页面里 ⇒ 同一个坐标系）⇒ 直接比 x 坐标 ⇒ 不用管各自的容器内边距。
- ⚠️ **CRLF**：本仓的文件是 **CRLF 行尾** ⇒ 用脚本改文件时**必须带 `\r\n`**（否则字符串匹配不上 ⇒ 静默不生效）。
- 📌 **范围外的发现**：**项目详情页的 `ProjectWorkspace`** 也有一个 `Segmented`（项目自己的视图切换）⇒ 本单**不涉及**（issue 明确）。
