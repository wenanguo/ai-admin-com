# 任务页视图切换器：贴到最右（推翻 #358 的旧口径）（2026-12-29）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #661 · PR #665
- **一句话**：任务页**列表视图**的视图切换器从「⟳刷新 / ⚙密度 / ⚙列设置三个图标的**左边**」挪到「这三个图标的**右边**」⇒ 真正贴到工具栏行最右 ⇒ 与看板 / 甘特（那一行最右）**同侧统一**。

## 状态

**已合并**（PR #665 · issue #661 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `feat(frontend): 任务页列表视图的切换器贴到最右` | `frontend/src/components/pm/task/TaskListView.tsx`：把 `<TaskViewSwitcher>` 从 `toolBarRender` 的末尾**移出**，改挂到 ProTable 的 **`optionsRender`**：`optionsRender={(_toolbarProps, defaultDom) => [...defaultDom, <TaskViewSwitcher key="view-switcher" value={view} onChange={onViewChange} />]}` ⇒ 追加在 ProTable 默认那三个图标**之后**；**`options` 一个字没改**（三个图标全保留） |
| 同上 | `frontend/src/components/pm/task/TaskViewSwitcher.tsx`：头注释里「列表视图 ⇒ 落在工具栏行末尾（= 齿轮左边 ⇒ 最右）」**改成新口径**（最右容器里、三个默认图标的右边） |
| 同上 | `scripts/e2e/task-view-switcher.static.cjs`：**第②组全部改成钉新口径**（改断言，**一条没删**）—— ① 工具栏行还在（`toolBarRender`）② **工具栏行里不再渲染切换器**（它挪走了）③ `optionsRender` 在 ④ `optionsRender` 里渲染了切换器 ⑤ **切换器排在 `defaultDom` 之后** ⑥ 切换器接上了 `view` / `onViewChange` ⑦ **`optionsRender` 返回的是数组**（返回非数组 ⇒ ProTable 整块不渲染 ⇒ 切换器凭空消失）⑧ **没有改 ProTable 的 `options`**（三个默认图标还在）；头注释里「「最右」有个物理上限（#358）」那一段**改写成「#661 推翻了这条」** |
| 同上 | `frontend/e2e/task-workspace.spec.ts`：① DOM 顺序用例改成「切换器在那三个默认图标的**右边**」（`segmentedBeforeGear` → `segmentedAfterGear`）② #358 的像素用例**改成新口径**：切换器 → 工具栏行右边缘 **≤ 24px**（旧口径 60~120px）· 图标宽度仍 ≈88px · 与三个图标紧挨着（≤24px）· **切换器**才是贴着右边那个 |
| 同上 | `frontend/src/components/pm/task/TaskListView.test.tsx`：「切换器在齿轮左边」那条用例改成「**在那三个默认图标的右边**」并**新增**结构断言（三个默认图标还在 · 切换器在它们之后的那个 `.setting-item` 里） |

**下一步（具体到文件与命令）**：

```
本单已完结。若以后要动 ProTable 的工具栏行：
  1. 先读 node_modules/@ant-design/pro-components/lib/table/components/ListToolBar/index.js
     （settings → `.ant-pro-table-list-toolbar-setting-items` → 每项再包一层 `.setting-item`）
  2. 想在最右容器里加东西 ⇒ 用 `optionsRender` 追加在 `defaultDom` 之后（**返回数组**）
  3. 守卫 `scripts/e2e/task-view-switcher.static.cjs` 第②组会盯住这件事
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **用 `optionsRender`（方案 B）**，不改 `options` | ProTable 的 `optionsRender(props, defaultDom)` 里 `defaultDom` = 那三个默认图标（reload → density → setting）⇒ 把切换器**追加在它们之后** ⇒ 既保留三个图标、又真正贴到最右；**⛔ 不许改 `options`**（关掉图标换位置 = 拿功能换位置） | 关掉图标 ⇒ 「贴右」的上限变了 ⇒ 口径要重评 |
| **`optionsRender` 返回值必须是数组** | ProTable 内部按 `settings.length` 判存在、按 `settings.map` 渲染 ⇒ 返回非数组 ⇒ **整块不渲染** ⇒ 切换器**凭空消失**（而且没有任何报错） | 页面上一个切换器都没有 ⇒ 三个视图都切不过去 |
| **#358 的旧口径（「最右 = 齿轮左边 ≈ 88px」）作废** | 当年没找到 `optionsRender` 这个口子 ⇒ 「绝对最右做不到」是**错的** ⇒ 已在守卫头注释与两个测试文件里**改掉**（不许留下会误导后人的旧说法） | 后人照着旧口径验收 ⇒ 把正确实现判成错 |
| **像素口径改成「切换器 → 工具栏行右边缘 ≤ 24px」** | issue #661 定的口径；实测 **4px**（= 容器自己的内边距）⇒ 「真正最右」被像素钉住 | 口径含糊 ⇒ 以后挪位没人发现 |
| **「那三个默认图标」的个数改成「**不含切换器**的 `.setting-item`」** | `optionsRender` 的**每一项**都被 ProTable 包了一层 `.setting-item` ⇒ 容器里现在有 **4** 个 `.setting-item`（3 图标 + 切换器）⇒ 直接数会变成 4 ⇒ 断言要按「不含切换器的那些」数 | 断言写成「= 3」⇒ 永远红（或改成 4 ⇒ 以后真关掉一个图标也发现不了） |
| **DOM 顺序断言用「第一个 `.setting-item`」当图标锚点** | 三个图标各自一个 `.setting-item` ⇒ 取第一个（⟳ 刷新）⇒ 断言「切换器在它**之后**」 | 取最后一个 ⇒ 锚点变成切换器自己 ⇒ 断言自证 |
| **既有断言一条没删** | issue 明确「改断言，不许删断言」⇒ 旧的那条「切换器是 `toolBarRender` 里的最后一个」被**替换**成「工具栏行里**不再**有切换器 + 它在 `optionsRender` 里」 | 静默的验收缺口 |

## 怎么验

```bash
cd frontend
npx vitest run src/components/pm/task/TaskListView.test.tsx   # 29 passed
npx playwright test e2e/task-workspace.spec.ts                 # 13 passed（先 npm run build）
npm run lint                                                    # biome + tsc
cd .. && npm run e2e:static                                     # 44 个脚本全绿
```

**实测像素**（e2e 打出来的，PR 正文引的就是它）：

```
[issue #661] 切换器右边：到工具栏行右边缘 4px · 与那 3 个图标间隔 16px · 那 3 个图标自己 80px · 切换器贴着右边（差 4px）
```

⇒ **旧口径是 60~120px（88px 量级）**，**新口径 ≤ 24px，实测 4px** ⇒ 真的贴到最右了。

**守卫的反向验证**（造违规实现 ⇒ 守卫必须变红并点名 ⇒ 撤掉 ⇒ 回绿）：

```bash
git stash push frontend/src/components/pm/task/TaskListView.tsx   # 把切换器挪回 toolBarRender
node scripts/e2e/task-view-switcher.static.cjs
#   ✗ TaskListView：工具栏行里**不再**渲染 <TaskViewSwitcher（它挪到 optionsRender 了）
#   ✗ TaskListView：optionsRender 在（切换器的新落点）
#   ❌ 2 项失败（通过 40 项）· exit 1
git stash pop                                              # 撤掉 ⇒ 回绿（46 项）
```

⇒ 单测也同样反向验证过：撤掉实现 ⇒ `TaskListView.test.tsx` 那条用例**红**（28 passed | 1 failed）。

## 坑与提醒

- ⚠️ **`.ant-pro-table-list-toolbar-setting-item` 现在有 4 个**（3 个默认图标 + 切换器自己那层包装）⇒ 量图标宽度**不能**直接量整个 `.setting-items` 容器（会把切换器的 ~200px 算进去 ⇒ 实测 318px ⇒ 断言红）⇒ 要按「不含切换器的那些 item」自己算跨度。
- ⚠️ `optionsRender` 的第一个参数是 `ToolbarProps`（含 `action` / `columns` / `selectedRowKeys` …）⇒ 用 `(_toolbarProps, defaultDom) => …` 忽略它即可。
- ⚠️ **本单只改列表视图**；看板 / 甘特的切换器**仍在 `ProCard` 的 `extra`**（那一行没有那三个图标 ⇒ 本来就是最右）⇒ 守卫第③组与相关单测**不用改**。
- ⚠️ 本仓的**主 checkout 会被别的 agent 占用**（本轮它停在 PM 的 `pm/issue-661-open` 分支上）⇒ **别在主 checkout 里 `git pull`**（会把别人的分支拉出冲突）⇒ 干活一律在自己的 worktree 里。
