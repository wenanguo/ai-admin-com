# 搜索框统一成 Input.Search 形态（2026-12-14）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #342 · PR #344
- **一句话**：人 2026-12-11 给了一张截图（搜索框：**右侧一个放大镜按钮 + 一条竖分隔线**，**左边没有图标**）
  ⇒ 任务 / 项目 / 里程碑 / 风险 **四个列表页**的搜索框从「`Input`（左侧放大镜 prefix）+ 独立的「查询」按钮」
  统一改成 antd 的 **`Input.Search`** 形态（**右侧放大镜按钮**），独立的「查询」按钮**去掉**，「筛选」按钮**保留**。

## 状态

**已完成** —— PR #344 已合并，CI 全绿，issue #342 已自动关闭（PR 正文里的 `Closes #342`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `e74b372` | 四个工具栏：`Input.Search` + `enterButton`（右侧放大镜按钮）+ `onSearch` 按 `source` 分流 + 宽度 220 → 260 |
| `cf59960` | 8 个单测（4 个 `*Toolbar.test.tsx` + 4 个 `*ListView.test.tsx`）：去「查询」按钮、加「点右侧放大镜」、加「「×」不触发查询」、加宽度基线 |
| `7c8a588` | 4 个静态守卫（`scripts/e2e/*-list-toolbar.static.cjs`）：断言新形态 + 「四个页面形态一致」；里程碑 / 风险两个脚本的「别的页面工具栏不许动」护栏改成只护栏**筛选语义**那几份 |
| `29c65e6` | 4 个 Playwright spec（`pm-task` / `pm-project` / `pm-milestone` / `pm-risk`）+ `form-control-variant.spec.ts`：用右侧放大镜按钮 + 里面那个 `<input>`；新增「点「×」不多查一次」那条 |
| —— | 本文档 |

**下一步**：无（本单已完成；`docs/pm/log.md` 由 PM 自己写，**勿动**）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **`enterButton` 传 `<Button icon={<SearchOutlined />} />`，不传裸的 `<SearchOutlined />`** | antd 6.7.2 里 `enterButton` 传**裸图标**会走「自己造一个 `Button`」那条分支 ⇒ 渲染成 **实心蓝底方块、且没有竖分隔线**；传**真的 antd `Button`** 才走 `isAntdButton` 分支 ⇒ 保持 antd 默认的**描边**样式 ⇒ **有竖分隔线**（人截图里就是有的） | 传裸图标 ⇒ 跟人的截图对不上（实心蓝块 + 没有分隔线）⇒ 验收标准 1 不过 ⇒ 返工 |
| **宽度 220 → 260** | 右侧那个按钮要占 ~32px ⇒ 不加宽的话输入区会变窄 ⇒ 违反验收标准 4。实测：老形态（220 + 左侧 prefix）真正能打字的 `<input>` 只有 **162px**；新形态（260 − 按钮 32）⇒ **189px**（**反而更宽**） | 不加宽 ⇒ 输入区 162 → 130 ⇒ 变窄 ⇒ 验收标准 4 不过 |
| **`onSearch` 里按 `info.source` 分流**（`clear` ⇒ 只 `onClearKeyword()`；其余 ⇒ `onQuery()`） | ⭐ antd 6 的 `Input.Search` 在**点「×」清空时也会触发 `onSearch`**（`source: 'clear'`）⇒ 不分流就会「既清空、又查一次」。更糟的是 antd 的 `onChange` 里**先**调 `customOnSearch` **后**调 `customOnChange` ⇒ 不分流时 `onQuery()` 拿到的是**还没被清掉的草稿** ⇒ **已生效的关键词被贴回去** ⇒ 点「×」清不掉已生效的筛选（破坏 #246 的语义） | 不分流 ⇒ 点「×」后表格**不会**恢复全部 ⇒ 三个列表页的 e2e 全红 ⇒ 验收标准 3 不过 |
| **不再挂 `onPressEnter` / `onClear`** | antd 6 的 `Input.Search` 自己会把**回车**与**「×」**都转到 `onSearch` ⇒ 再挂一份就**触发两次**（回车查两次 / 「×」清两次） | 留着 ⇒ 回车触发两次查询 ⇒ 列表接口被打两遍 ⇒ 下一棒会误以为「后端重复请求」 |
| **`data-testid` 挂在 `Input.Search` 上**（`xx-search-input` / `xx-search-button`） | antd 的 `pickAttrs(restProps, { data: true })` 会把 `data-*` **搬到根节点**上 ⇒ `getByTestId('xx-search-input')` 拿到的是外层那个 `div` ⇒ 单测与 Playwright 都要**往里找一层**（`.element().querySelector('input')` / `.locator('input')`） | 直接 `getByTestId(...).fill('x')` ⇒ 报「不是可编辑元素」⇒ 12 处测试全红 |
| **静态守卫里加了 `stripComments`**（去注释后再断言） | 工具栏的注释里写着「不要再挂 `onPressEnter`」之类的话 ⇒ 不去注释 ⇒ 那些话被当成真代码 ⇒ 「不许有 `onPressEnter`」的断言**假红** | 守卫一直红 ⇒ 人就不看了（这正是 `form-control-variant.static.cjs` 里已有的做法） |
| **里程碑 / 风险两个脚本的「别的页面工具栏不许动」护栏改成只护栏筛选语义那几份** | 那两条护栏是 #294 / #295 留下的「本单不许碰别的页面」；#342 **合法地**改了四个页面的工具栏 ⇒ 还拿它们跟基线逐字比 ⇒ 每次改搜索框都假红 | 护栏没改 ⇒ 本单的 CI 直接红 ⇒ 白跑一轮 |
| **跨页一致性（四个页面形态一样）断言放在 `task-list-toolbar.static.cjs`** | 形态一致这件事**只能跨页断言** ⇒ 任务列表是四个页面里最老的那一个 ⇒ 别的三个脚本各自断言「自己那一页」⇒ 不用新增脚本、也不用改 CI 的 workflow | 新增脚本 + 改 `ci.yml` ⇒ 改动面变大（且 `workflow-schema.static.cjs` 会盯着 workflow） |
| **PR 的 base 用 `main`**（不是工作区的 `agent/pm-dev-342`） | 合并后 issue 才会自动关闭；`scripts/agent/merge-pr.cjs` 也是按 `main` 合并的 | base 用工作区分支 ⇒ 合并后 main 上没有这次改动 ⇒ issue 不会关 |

## 怎么验

```bash
# ① 静态守卫（不装东西 / 不联网 / 不需要构建）
node scripts/e2e/task-list-toolbar.static.cjs
node scripts/e2e/project-list-toolbar.static.cjs
node scripts/e2e/milestone-list-toolbar.static.cjs
node scripts/e2e/risk-list-toolbar.static.cjs

# ② 单测（浏览器模式，vitest）
cd frontend && npx vitest run src/components/pm/task src/components/pm/project \
                           src/components/pm/milestone src/components/pm/risk

# ③ 端到端（Playwright）
cd frontend && npm run e2e        # = build + playwright test
```

### 实测数字（PR 正文贴的就是这个）

浏览器里量 `getBoundingClientRect()`（vitest 浏览器模式，视口 414×896）：

| 形态 | 外框 | 输入框外壳（`.ant-input-affix-wrapper`） | **真正能打字的 `<input>`** | 右侧按钮 |
| ---- | ---- | ------------------------------------ | ---------------------------- | -------- |
| 改前（`Input` 220 + 左侧 prefix 图标） | 220 | 220 | **162px** | — |
| 改后（`Input.Search` 260 + 右侧放大镜） | 260 | 229 | **189px** | 32px |

⇒ 验收标准 4（「输入区可用宽度不小于现在」）：**162px → 189px**（更宽 ✅）。

## 坑与提醒

- ⚠️ **antd 6 的 `Input.Search` 会把 `data-*` 放到根节点上**
  ⇒ `getByTestId('xx-search-input')` / `page.getByTestId('xx-search-input')` 拿到的是**外层 div**
  ⇒ 单测里要 `.element().querySelector('input')`，Playwright 里要 `.locator('input')`。
- ⚠️ **antd 6.7.2 的搜索按钮类名是 `.ant-input-search-btn`**（issue #342 正文里写的 `.ant-input-search-button` **不存在**）
  ⇒ 断言按钮时用 `data-testid="xx-search-button"` 更稳。
- ⚠️ **`onSearch` 在「×」清空时也会触发**（`info.source === 'clear'`），
  而且 antd 的 `onChange` 里**先**调 `onSearch` **后**调 `onChange`
  ⇒ 不分流的话，点「×」会把**已生效的**关键词又贴回去（表格不会恢复全部）。
- ⚠️ **`.ant-input-affix-wrapper` 在 `Input.Search` 下仍然存在**（`allowClear` 会渲染 suffix）
  ⇒ `form-control-variant` 那个 e2e（量 computed 背景色）不用改。
- ⚠️ **agent 工作区里跑不了 `npm run build`**：`frontend/node_modules` 是指向主 checkout 的 **junction**
  ⇒ utoopack 解析 symlink「越出项目根」⇒ `Can't resolve '@ant-design/icons'`。
  ⇒ 要在本地跑 Playwright，得先把 `node_modules` **拷进工作区**（硬链接，快且不占空间）：
  ```bash
  # ⚠️ 先把 junction 改名挪开（别直接删）
  mv frontend/node_modules frontend/node_modules_junction
  mkdir frontend/node_modules
  # Git Bash（硬链接拷贝）
  cd frontend && cp -al /d/project/ai-admin-com/frontend/node_modules/. node_modules/
  # ⚠️ 拷完必须把 junction 删掉（否则 tsc 会把它也编译进去 ⇒ 一堆类型错误）
  cmd /c rmdir "frontend\node_modules_junction"   # ⚠️ 千万别用 rm -rf（会跟进 junction 把主 checkout 的 node_modules 删掉）
  ```
  ⇒ 本单就是这么在本地跑通 Playwright 的。
- ⚠️ **改文件一律用编辑工具，别用 PowerShell 重写整个文件**
  （`Get-Content -Raw` + `Set-Content` 会按 ANSI 解码 UTF-8 ⇒ 中文乱码）。
- ⚠️ 本单**没动** `docs/pm/log.md`（PM 的账本）、没动筛选语义那几份文件
  （`filterTasks.ts` / `filterProjects.ts` / `use*Filters.ts` / 三个 `*FilterPopover.tsx`）⇒ 静态守卫里那几条护栏仍然是绿的。
