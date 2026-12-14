# 草稿 · 四个列表页的搜索框统一改成截图形态（Input.Search：右侧放大镜按钮）

> 状态：**待拍板**（人 2026-12-11 贴截图要求「搜索按钮都按这样截图样式修改」⇒ PM 查证 ⇒ 出了这份清单 ⇒ 等「批」才开单）
> 规模：小～中（**4 个组件** + **12 处测试** + e2e/守卫核对）⇒ 按 `docs/process.md` §3 不写设计文档

---

## 拟开 issue

**标题**：`[agent] 任务/项目/里程碑/风险 四个列表页：搜索框统一改成 Input.Search 形态（右侧放大镜按钮）`

**标签**：`agent-task` · `ready`　**milestone**：新建 `v2.17 · 搜索框形态统一`

---

## 人 2026-12-11 的截图（要的样子）

```
┌──────────────────────────────────────────┐
│ 搜索项目名称 / 编码                  🔍 │   ← 右侧一个放大镜按钮（带竖分隔线）
└──────────────────────────────────────────┘
```

⇒ ⇒ **这是 antd 的 `Input.Search` 形态**（输入框 + 右侧按钮 + 竖分隔线）
⇒ ⇒ 注意：**左侧没有放大镜图标**（现在的实现左侧**有**）⇒ ⇒ 左侧那个要去掉。

---

## 现状（逐个查过，四个工具栏形态完全一致）

`TaskToolbar.tsx` / `ProjectToolbar.tsx` / `MilestoneToolbar.tsx` / `RiskToolbar.tsx` 都是：

```tsx
<Input
  data-testid="xx-search-input"
  allowClear
  prefix={<SearchOutlined />}          // ← 左侧放大镜（截图里没有）
  placeholder="搜索任务标题"           // 各自的文案
  style={{ width: 220 }}
  value={keyword}
  onChange={(e) => onKeywordChange(e.target.value)}
  onPressEnter={onQuery}               // 回车 ⇒ 查询
  onClear={onClearKeyword}             // 「×」⇒ 立即清掉已生效的关键词（#246 的语义）
/>
<Button data-testid="xx-query-button" type="primary" onClick={onQuery}>查询</Button>   // ← 独立的「查询」按钮（截图里没有）
```

| 页面 | placeholder | 搜索框 testid | 查询按钮 testid |
| ---- | ----------- | -------------- | -------------- |
| 任务 | 搜索任务标题 | `task-search-input` | `task-query-button` |
| 项目 | **搜索项目名称 / 编码**（= 截图那句） | `project-search-input` | `project-query-button` |
| 里程碑 | 搜索里程碑名称 | `milestone-search-input` | `milestone-query-button` |
| 风险 | 搜索风险标题 | `risk-search-input` | `risk-query-button` |

---

## 要做的

### ① 形态换成 `Input.Search`（截图形态）

```tsx
<Input.Search
  data-testid="xx-search-input"
  allowClear
  enterButton={<SearchOutlined />}   // ← 右侧放大镜按钮（**必须显式传**，antd 默认是 false ⇒ 默认没有按钮）
  placeholder="…"
  style={{ width: … }}              // ← 要加宽（右侧按钮占位 ⇒ 输入区会变窄）
  value={keyword}
  onChange={(e) => onKeywordChange(e.target.value)}
  onSearch={onQuery}                // ← 点右侧按钮 / 回车 ⇒ 查询
  onClear={onClearKeyword}          // ← 「×」⇒ 立即清掉已生效关键词
/>
```

- **去掉** `prefix={<SearchOutlined />}`（截图里左侧没有图标）
- **去掉独立的「查询」按钮**（职责被右侧放大镜接管）
- **保留「筛选」按钮**（人只说搜索框）
- **宽度**：四个页面的输入框**保持一致**（现在都是 220）⇒ ⇒ 加了右侧按钮后要加宽 ⇒ ⇒ **输入区可用宽度不许比现在更窄**

### ② ⚠️⭐ 最容易翻车的一处：`allowClear` 的「×」

**antd 6 的 `onSearch` 签名是 `onSearch(value, event, { source: 'input' | 'clear' })`**
⇒ ⇒ **点「×」清空时，`onSearch` 也会触发**（`source === 'clear'`）
⇒ ⇒ ⇒⇒ 若不区分 ⇒ ⇒ **点「×」会「既清空、又触发一次查询」** ⇒ ⇒ **行为变了**（#246 定的语义被破坏）

⇒ ⇒ **必须按 `source` 分流**，两种正确写法任选：
- **写法 ①（推荐）**：只写 `onSearch`，在里面分流
  ```tsx
  onSearch={(_value, _event, info) => {
    if (info.source === 'clear') { onClearKeyword(); return; }   // 只清空，不查询
    onQuery();
  }}
  ```
- **写法 ②**：`onSearch` 里忽略 `source === 'clear'`，清空另用 `onClear`
  ⇒ ⇒ ⚠️ 要先确认 antd 6 里两者都触发时的**调用顺序**，别写出一个「既清空又查询」的组合

⇒ ⇒ **验收必须覆盖**：**点「×」⇒ 只清空已生效关键词、且不额外触发一次查询**

### ③ ⚠️ 连带必做：**12 处测试**依赖「查询」按钮

`grep -rn "query-button"` ⇒ ⇒ **12 处**：
- `frontend/src/components/pm/{task,project,milestone,risk}/*Toolbar.test.tsx`（4 处）
- `frontend/src/components/pm/{task,project,milestone,risk}/*ListView.test.tsx`（8 处）

⇒ ⇒ 「查询」按钮没了 ⇒ ⇒ **这些断言都要改**（**不许删测试**）
⇒ ⇒ 推荐改成**按回车**触发（语义等价、稳）⇒ ⇒ 另可加一条 e2e 用 `.ant-input-search-button` 点右侧按钮

⇒ ⇒ ⚠️ **这个坑已经踩过三次**（#327 改 label ⇒ #322 的 e2e 漏改；#336 改白底 ⇒ #306 的 e2e 漏改）
⇒ ⇒ ⇒⇒ **动手前先 grep**：`query-button` / `search-input` / `ant-input-search` / `prefix`（宽度与 prefix 的断言）

---

## 验收标准

1. **四个列表页**的搜索框都是截图形态：**左侧无图标 + 右侧放大镜按钮（带竖分隔线）**
2. **独立的「查询」按钮消失**；**「筛选」按钮仍在**
3. ⭐ **行为与 #246 完全一致**：
   - 关键词**回车**或**点右侧放大镜** ⇒ 才生效（打字过程中**不**触发请求）
   - **点「×」** ⇒ **只**清掉已生效的关键词，**不**额外触发一次查询
   - 筛选面板的「确定 / 重置」行为不变
4. **输入区可用宽度不小于现在**；四个页面**宽度一致**
5. **12 处**依赖 `xx-query-button` 的测试**已改**（**不许删**）⇒ ⇒ 并**新增**一条断言「点右侧放大镜也能触发查询」
6. **PR 正文贴出实测**：四个页面的搜索框**渲染后的样子**（截图或 computed 尺寸）
7. **不许**：
   - 改**筛选**面板的行为（#246 的确定/重置）· 改 `filterTasks.ts` / `filterProjects.ts`（筛选语义）
   - 改各页面的 **placeholder 文案**（项目那句已是截图原话）
   - 改「新增」按钮 · 改后端接口 · 删既有测试 · 动 `docs/pm/log.md`

---

## 影响面

| 文件 | 性质 |
| ---- | ---- |
| `frontend/src/components/pm/{task,project,milestone,risk}/*Toolbar.tsx` | 4 个 · 换形态 + 去 prefix + 去「查询」按钮 + 宽度 |
| 对应 `*Toolbar.test.tsx` / `*ListView.test.tsx` | 12 处断言改动 |
| e2e / 静态守卫 | 按 grep 结果同步 |

⇒ ⇒ **只动四个工具栏与其测试** ⇒ ⇒ 不碰筛选面板 · 不碰取数 · 不碰后端 · 不碰独立页以外的东西

## 风险

| 风险 | 处置 |
| ---- | ---- |
| ⭐ **点「×」变成「既清空又查询」**（antd 6 的 `onSearch` 在 clear 时也触发） | 验收标准 3 明确盯；issue 里给了两种正确写法 |
| **12 处测试**漏改 ⇒ ⇒ CI 红 | 验收标准 5；且要求**动手前先 grep**（这个坑踩过 3 次） |
| 加了右侧按钮 ⇒ **输入区变窄** | 验收标准 4（不许更窄 + 四页一致） |
| 「查询」按钮消失 ⇒ 有人不习惯 | 人给的就是这个形态（截图里没有独立按钮）⇒ ⇒ **回车仍然可用** |

---

## 交接说明（给开发 agent）

- **动手前先读**：四个 `*Toolbar.tsx`（它们是**复制**的 ⇒ 四个都要改、且改法要一致）·
  `frontend/src/components/pm/task/useTaskFilters.ts`（关键词状态与 `onClearKeyword` 的语义）
- ⭐ **`allowClear` 的「×」**：`onSearch` 在 clear 时**也会触发**（`source: 'clear'`）⇒ ⇒ **必须分流**
- ⚠️ **动手前先 grep**：`query-button` · `search-input` · `ant-input-search` · `prefix`（前面 3 次都是漏改既有测试）
- **按 AGENTS.md**：`npx antd info Input`（`enterButton` 默认 `false` ⇒ 必须显式传才有右侧按钮；`onSearch` 的第三个参数有 `source`）
- **本地跑 e2e 必须用 `npm run e2e`**（= `build && playwright test`）⇒ ⇒ 直接 `npx playwright test` 验的是旧 dist
- 提交信息用 Conventional Commits；PR 的 base 显式写 `main`
- **三条硬规矩**：不动 `docs/pm/log.md` · 不删既有测试 · 不超范围
