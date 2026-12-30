# 任务页三视图：顶部留白统一（看板/甘特补上与列表一致的间距）（2026-12-30）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #682 · PR #685
- **一句话**：任务页三个视图的**顶部留白统一** ⇒ 看板 / 甘特视图的「切换器那一行」上方补上与**列表视图同样**的一段留白 ⇒ 切视图时内容**不再上下跳**。

## 状态

**已合并**（PR #685 · issue #682 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `fix(frontend): 看板/甘特在详情页页签补上与列表一致的顶部留白` | `frontend/src/components/pm/task/TaskBoard.tsx` + `TaskGantt.tsx`：**embedded（详情页页签）分支**的标题行 `<div className="flex items-center justify-between gap-3">` 加 **`pt-4`**（Tailwind 1rem = 16px）⇒ 与列表那一行的 16px 对齐；⛔ **独立页分支不动**（它走 `ProCard` 头部自带 `paddingBlock: 16px` ⇒ 已经齐平 ⇒ 加两次会多一截） |
| 同上 | `frontend/e2e/task-tab-layout.spec.ts`：**新增 1 条**（项目详情页的「任务」页签 ⇒ 三视图切换器行上边缘之差 **≤ 4px**）· `frontend/e2e/task-workspace.spec.ts`：**新增 1 条**（独立页 `/pm/task` ⇒ 同样 ≤ 4px ⇒ 守住「别把留白加两次」）⇒ 断言**不写死绝对像素**，只钉「三者之差」 |

**下一步（具体到文件与命令）**：

```
本单已完结。⭐ 若以后要动这三个视图的**顶部**留白：
  先跑那条 e2e（task-tab-layout 的「顶部留白一致」）⇒ 它会直接告诉你差多少像素
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只改 embedded 分支**（独立页不动） | 实测：独立页三个视图**本来就齐**（76 / 76 / 76 ⇒ 差 0px）⇒ 独立页的看板/甘特走 `ProCard`（头部自带 `paddingBlock: 16px`）⇒ 加第二次 ⇒ 多出 16px ⇒ 反而把独立页弄歪 | 独立页多一截留白 ⇒ 从「不一致」变成「另一种不一致」 |
| **用 `pt-4`（16px）而不是写死别的值** | 列表那一行的 16px 来自 ProTable 工具栏容器 `.ant-pro-table-list-toolbar-container` 的 `paddingBlock`（实测 `paddingTop = 16`）⇒ 用**同一个量**补齐 ⇒ 不是拍脑袋 | 补 12px / 20px ⇒ 差 4~8px ⇒ 切视图仍会跳 |
| **断言写成「三者之差 ≤ 4px」**（不写死绝对像素） | 绝对像素会随字体 / 视口 / 组件升级漂 ⇒ 一漂就红 ⇒ 而这条断言的**意图**是「三视图齐平」 ⇒ 只钉差值 | 写成固定值 ⇒ 每次升级都要改断言 ⇒ 大家就会开始改阈值 |
| **两个场景各钉一条**（独立页 + 详情页页签） | issue 明确「两个场景都要核」⇒ 而且**独立页那条是防「加两次」的**（它现在就该是绿的） | 只钉详情页 ⇒ 以后有人在独立页也加留白 ⇒ 没人发现 |
| **以列表视图为基准** | 人拍板「以列表视图为准」⇒ 列表那一行同时装着标题「任务管理」· 去掉它的留白会显得挤 ⇒ 所以是**补看板/甘特**，不是**削列表** | 反过来做（削列表）⇒ 列表变挤 ⇒ 还得再加回来 |

## ⭐ 实测像素（issue 明确要求：不许凭感觉改）

**测量方法**：真浏览器（Playwright）里量**切换器元素**（`.ant-segmented`）的 `getBoundingClientRect().top` ⇒ 三视图逐个切换各量一次。

| 场景 | 视图 | 改前 | 改后 |
| ---- | ---- | ---- | ---- |
| **独立页** `/pm/task` | 列表 / 看板 / 甘特 | 76 / 76 / 76（**差 0px** ⇒ 本来就齐 ⇒ 不动） | 76 / 76 / 76（差 0px） |
| **详情页页签**（embedded） | 列表 / 看板 / 甘特 | **190 / 174 / 174（差 16px）** | **190 / 190 / 190（差 0px）** |

⇒ 那 16px 的来源：列表的切换器在 ProTable 工具栏行里，容器 `.ant-pro-table-list-toolbar-container` 自带 `paddingTop: 16`（实测）；而看板 / 甘特在详情页里那一行是**裸 div** ⇒ 0。

## 怎么验

```bash
cd frontend
npx playwright test e2e/task-tab-layout.spec.ts    # 详情页页签那条新断言
npx playwright test e2e/task-workspace.spec.ts       # 独立页那条新断言
npm run lint                                          # biome + tsc
cd .. && npm run e2e:static                           # 45 个脚本全绿
```

**反向验证**（撤掉 `pt-4` ⇒ 详情页那条必红）：

```bash
git stash push frontend/src/components/pm/task/TaskBoard.tsx frontend/src/components/pm/task/TaskGantt.tsx
cd frontend && npx playwright test e2e/task-tab-layout.spec.ts -g "顶部留白"
#   Error: 三个视图的切换器行上边缘：190 / 174 / 174 ⇒ 差了 16px
#   1 failed
cd .. && git stash pop
```

⇒ 独立页那条**两种情况都绿**（它本来就齐 ⇒ 它守的是「别加两次」）。

## 坑与提醒

- ⚠️ **量「切换器行上边缘」时**：列表那一行的 16px 来自**容器的 padding**（不是行本身有 margin）⇒ 量的对象要是**切换器元素**（`.ant-segmented`）而不是行容器 ⇒ 否则量到的是容器顶（174）而不是行顶（190）。
- ⚠️ **独立页的看板 / 甘特走 `ProCard`** ⇒ 它的标题行在**卡片头部**里（`extra`）⇒ 与详情页的**裸 div**是两套结构 ⇒ 改法只能加在 embedded 分支。
- 📌 **范围外的发现**：详情页的**里程碑 / 风险**页签也有各自的「标题行 + 切换器」结构，但 issue 只管**任务页三视图** ⇒ 未动。
