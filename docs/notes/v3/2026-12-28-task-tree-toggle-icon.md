# 任务树形列表：展开 / 收起图标换成里程碑同款 `+` / `-` 方框（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #609 · PR #616
- **一句话**：任务列表树形展开的展开 / 收起图标，从 `RightOutlined` / `DownOutlined` 箭头换成**里程碑列表同款的 `+` / `-` 方框图标**（`PlusSquareOutlined` / `MinusSquareOutlined`）⇒ **只换图标样式**，位置 / 缩进 / 树结构 / testid / aria-label 一个字不动。

## 状态

**已合并**（2026-12-28 合并进 `main`，squash 提交 `8b02f752`；PR #616 · issue #609 已随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `fba9077` | `frontend/src/components/pm/task/TaskListView.tsx`：`TaskTreeTitleCell` 的图标换成 `PlusSquareOutlined`（折叠）/ `MinusSquareOutlined`（展开）；import 收掉 `RightOutlined` / `DownOutlined` |
| `fba9077` | `frontend/src/components/pm/task/TaskListView.test.tsx`：新增 `toggleIconName()` 助手 + 在「点箭头 ⇒ 收起 / 展开」那条里钉住图标切换（`minus-square` → `plus-square` → `minus-square`） |
| `fba9077` | `scripts/e2e/task-view-switcher.static.cjs`：新增两条断言（用 `+`/`-` 方框图标 · 旧箭头图标不许回退） |
| `fba9077` | `frontend/e2e/pm-task-tree.spec.ts`：「点箭头 ⇒ 收起 / 展开」那条补图标断言（`aria-label` = `minus-square` / `plus-square`） |
| `fba9077` | 本 note + `docs/notes/INDEX.md` 一行 |

**下一步（具体到文件与命令）**：

```
例：以后给别的树形 / 可展开视图换图标时，参照 TaskTreeTitleCell 的写法：
    图标组件用 antd 公开的 PlusSquareOutlined / MinusSquareOutlined（别照抄 antd 内部 class），
    断言取 .anticon 的 aria-label（plus-square / minus-square），
    并在 scripts/e2e/task-view-switcher.static.cjs 里钉住旧图标不许回退
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **用 `PlusSquareOutlined` / `MinusSquareOutlined`**（不是照抄 antd 的 `.ant-table-row-expand-icon` 内部类） | issue 明确允许两条路。antd 6 的默认展开图标是 **CSS 画的**（`::before` / `::after` + `ant-table-row-expand-icon-collapsed/expanded` 内部类）⇒ 照抄要依赖 antd 内部类名（升级即碎）且要手写样式；图标组件是公开 API、声明式、可断言（`aria-label` = `plus-square` / `minus-square`） | 照抄内部类 ⇒ antd 升级后样式静默失效（图标变空白/错位） |
| **只换图标组件，不动外层 `Button`（`type="text" size="small"`）与布局** | issue 的验收写死「位置 / 缩进 / 树形结构 / testid / aria-label 不变」⇒ 外层按钮、`TOGGLE_PX` 占位、`INDENT_PX=24` 全部原样 | 改布局 ⇒ 会踩到 `#306` / `#336` 等高度 / 间距守卫 |
| **旧箭头图标从文件里彻底移除（守卫钉死）** | 留着 import 或分支 ⇒ 以后改回去没人发现（样式静默回退）⇒ 守卫 `!list.includes('RightOutlined') && !list.includes('DownOutlined')` 钉住「不许回退」 | 只加新图标不清旧 ⇒ 回退无牙 |
| **图标断言用 antd 图标的 `aria-label`**（`plus-square` / `minus-square`） | 稳定、语义化（不依赖 DOM 结构 / class 哈希） | 用 class 或 `data-icon` ⇒ 耦合 antd 内部实现 |

## 怎么验

```bash
cd frontend

# ① 单测
npx vitest run src/components/pm/task/TaskListView.test.tsx     # 29 passed

# ② 类型 + lint
npm run lint

# ③ 静态守卫
cd .. && node scripts/e2e/task-view-switcher.static.cjs         # 44 项
npm run e2e:static                                              # 41 个脚本全绿

# ④ 浏览器 e2e（需 build；playwright 跑生产构建产物）
cd frontend && npm run build && npx playwright test e2e/pm-task-tree.spec.ts   # 6 passed
```

实测（2026-12-28 本机）：

- ① `Test Files 1 passed` / `Tests 29 passed`（连跑 3 次全绿）；整仓单测 `140 files / 1316 tests` 全绿
- ② `lint`（Biome + tsc）无 error（10 条既有告警）
- ③ `task-view-switcher.static.cjs` 44 项 · `e2e:static` 41 个脚本全绿
- ④ `pm-task-tree.spec.ts` **6 passed**

## 坑与提醒

1. ⚠️ **工作区的 `frontend/node_modules` 是指向主 checkout 的 junction** ⇒ utoopack 解析不过（`npm run build` 报一堆 `Module not found` / `Symlink ... could not be resolved`）⇒ 本地要跑 e2e：**在主 checkout 里 build + 跑 playwright**（把 4 个改动文件拷过去跑完再 `git checkout --` 还原），或等 CI 跑。同 #578 记的坑。
2. ⚠️ antd 图标渲染成 `<span role="img" aria-label="plus-square" class="anticon anticon-plus-square">` ⇒ 断言取 `aria-label` 即可；外层还有 `data-role="task-tree-toggle-icon"` 包着（既有结构，没动）。
3. ⛔ 不要动里程碑列表的展开机制（antd Table `expandable` 默认图标）—— 那是参照物，不是本单的改动对象。

## 关联

- issue #609（本次）· #562（树结构并进列表视图 · 图标的前身）
