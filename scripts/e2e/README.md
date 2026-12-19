# 端到端验收脚本

> 这些脚本**会真的改 AiAdmin 里的数据** ⇒ 只在测试环境跑。

> ⚠️ **v2.0（issue #238）：AI 产品线已删** ⇒ 与 AI 服务有关的那些验收脚本（闸门 / 智能体选择器 /
> AI 镜像 / 内核复用 / AI 管理面 / dsh profile 刷新 / dsh 独立项目 / 同会话串行 / MCP 工具快照）
> **全部删除** ⇒ 下面这张表是**剩下的全部**。

| 脚本 | 干什么 |
| ---- | ------ |
| `static-all.cjs` | **聚合跑法**（issue #396）：一条命令跑完 `scripts/e2e/*.static.cjs` 全部守卫 ⇒ 汇总成「哪个绿了 / 哪个红了」的清单 ⇒ **加守卫只改一个地方**（把脚本放进 `scripts/e2e/` 就自动被跑）⇒ `npm run e2e:static` ⇒ **不需要 docker / 不联网 / 不需要浏览器** |
| `login.cjs` | 登录取 access token（验证码答案从 Redis 读；本地开发环境才有）⇒ 写到 `.scratch/token.txt` |
| `web-container.static.cjs` | **静态断言**前端镜像的配置（Dockerfile / nginx.conf / 模板 / .dockerignore）⇒ **不需要 docker** |
| `web-container.cjs` | **真起容器**验收前端镜像（构建 → `nginx -t` → 首页 → SPA fallback → 缓存头 → `/healthz`）⇒ 需要 docker |
| `compose.static.cjs` | **静态断言** compose 编排（服务/端口/网络/限制/日志 + 两条路由口径 + `.env.example`）⇒ **不需要 docker** |
| `compose.cjs` | **真起 compose** 验收（`config` → `up -d --build` → 容器 healthy → 路由口径 + 端口边界）⇒ 需要 docker |
| `deploy-script.cjs` | 验收 `docker/deploy.sh`（默认只检查、不改东西；有回退提示；不打印凭据）⇒ 只需 **bash** |
| `deploy.cjs` | **端到端部署验收**（起 compose ⇒ 容器 healthy ⇒ 前端 HTML / `/api/` 通 ⇒ 清干净）⇒ 需要 docker |
| `dispatch-dsh.static.cjs` | **静态断言**派活器（issue #123 · #168）：依赖树里没有 pi · 源码里没有 pi · 派活器不 spawn pi · **provider 归位给 dsh** · 旧的 pi 流程提示词（`.pi/prompts/{dev,pm}.md`）**已退役**（issue #387）· 研发流程事实源 `docs/flow/研发循环.md` 在位 · 技能资产（`.pi/skills/**`）在位 ⇒ **不联网 / 不需要依赖 / 不需要模型凭据** |
| `node-version.static.cjs` | **静态断言**Node 版本基线（issue #128）：CI 的 Node 版本 / 各 `package.json` 的 engines / Dockerfile 的 `NODE_VERSION` / 文档里的版本说法 —— 四处不许漂移 |
| `task-list-toolbar.static.cjs` | **静态断言**任务列表的搜索与筛选工具栏（issue #246）：查询表单不许回来 · 条件经 `params` 进 `request` · 面板五个字段 · 「重置」立即生效 · **`filterTasks.ts` 一行未改**（语义护栏） ⇒ **不需要浏览器** |
| `project-list-toolbar.static.cjs` | **静态断言**项目列表的搜索与筛选工具栏（issue #293）：查询表单不许回来 · 条件经 `params` 进 `request` · 面板**四个**字段（不多不少）· 「重置」立即生效 · 关键词命中「名称**或**编码」 · **`filterProjects.ts` 一行未改**（语义护栏） ⇒ **不需要浏览器** |
| `milestone-list-toolbar.static.cjs` | **静态断言**里程碑列表的搜索与筛选工具栏（issue #294）：查询表单不许回来 · 条件经 `params` 进 `request`（**`order_by` 行序不许丢**）· 面板**只有状态一个**字段（不多不少）· 「重置」立即生效 · 参数名照后端 API（`name` / `status_code`）· **`columns/milestone.tsx` 与已上线的两个列表一行未改**（边界护栏） ⇒ **不需要浏览器** |
| `risk-list-toolbar.static.cjs` | **静态断言**风险列表的搜索与筛选工具栏（issue #295）：查询表单不许回来 · 条件经 `params` 进 `request`（**页签限定的 `project_id` 不许丢**·**热力图的 `probability`/`impact` 不许丢**）· 面板**四个**字段（不多不少）· 「重置」立即生效 · 参数名照后端 API（`title` / `project_id` / `category_code` / `status_code` / `owner_id`）· **`columns/risk.tsx` 与已上线的三个列表一行未改**（边界护栏） ⇒ **不需要浏览器** |
| `task-page-title.static.cjs` | **静态断言**任务页「任务管理」标题的**位置**与看板/甘特的**白底**（issue #272 · #277 · #282 · #336）：标题在 ProTable 的 `headerTitle` 上（表格上方那一行 · 与查询同行靠左）· 工作台不再写一遍（不许出现两个标题）· 看板/甘特不许没标题 · **独立页**的白底来自 `ProCard`（不许手写 `bg-white` 模仿）· **详情页的页签不套白卡**（三个视图一致）· 参照物 `MilestoneListView` 一行未改 ⇒ **不需要浏览器** |
| `task-view-switcher.static.cjs` | **静态断言**任务页「列表/看板/甘特」**视图切换器的位置**（issue #282 · #336）：切换器只有一处实现（三个视图共用）· 列表：落在 `toolBarRender` 末尾（= 「新增」之后 ⇒ 齿轮左边 ⇒ 最右）· 看板/甘特：落在 `ProCard` 的 `extra`（独立页）或自己那一行（详情页）⇒ 都切得回来 · 工作台不再自己渲染切换器（不许两个）· 切视图只改 URL（不重新取数） ⇒ **不需要浏览器** |
| `project-detail-tab-gap.static.cjs` | **静态断言**项目详情页「页签栏与内容之间那条空白带」（issue #346）：收边距只能走 Tabs 的**语义化 `styles` prop**（`styles.header`，不许全局 CSS 覆盖 `.ant-tabs-nav`）· 页签栏的下外边距收成 **0**（不许是负数）· PM 模块里不许有全局的页签栏样式覆盖 · Card 的 padding（#336 定的 12）与五个页签不许被这次改动带走 ⇒ **不需要浏览器** |
| `readme-ai-service.static.cjs` | **静态断言**README 顶部（issue #248）：简介与目录树**不许**再写已删除的 AI 服务（`backend/ai/`）· 「已在 v2.0 删除」的说明**不许被一起删掉** · `AGENTS.md` 的历史段保持现状 ⇒ **不需要浏览器** |
| `ai-residue-gone.static.cjs` | **静态断言**AI 残留已删（issue #395）：前端 AI 聊天页目录 · 那条路由 · 所有 locale 的菜单项 · `backend/` 下的 AI 元数据表冻结存档目录 —— **都不许复活** · 全仓（`frontend/` · `scripts/` · `.github/` · `config/`）搜不到那个关键词 ⇒ **不需要浏览器** |
| `flaky-off-pr.static.cjs` | **静态断言**「前端抗 flaky（连跑）」**不许回到 PR 路径**（issue #266）：`flaky-frontend.yml` 的 `on:` 段里没有 `pull_request` · `schedule` / `workflow_dispatch` 保留 · **main 兜底**（`ci.yml` 的 `frontend-flaky-nightly`）还在且仍只认 push→main · 连跑脚本还在 · 五个必过检查还在 ⇒ **不需要浏览器** |
| `deploy-gone.static.cjs` | **静态断言**模板遗留的 Pages 部署链**不许复活**（issue #288）：`deploy.yml` 不存在 · workflow 里不许再出现那个 cname 域名 / 那个**远端不存在**的触发分支 · 五个必过检查还在 · 别的既有 workflow 一个都不许少 ⇒ **不需要浏览器** |
| `workflow-schema.static.cjs` | **静态断言**workflow 结构（issue #218）：job 级不许有 `paths` 键（GitHub 的 schema 里没这个键 ⇒ 整份文件校验失败 ⇒ 0 个 job ⇒ 必过检查全没有状态） |
| `workflow-triggers.static.cjs` | **静态断言**workflow 的 **push 触发条件**（issue #429）：任何 workflow 的 `on.push.branches` 都不许含 `master`（远端不存在 ⇒ 那条触发永不响）⇒ 必须是 `main` · `antd-cli.yml` / `react-doctor.yml` 的 push 分支正好是 `main`（`pull_request` 触发仍在）· 僵尸 workflow（只在 release 时跑 ⇒ 本仓 0 个 release ⇒ 从未跑过）**不存在**且全仓无活引用 · 本单不许动的 9 条 workflow 一个都没少、关键内容还在 ⇒ **不需要浏览器** |
| `dsh-profile-real-pnpm.cjs` | **真 pnpm** 验收派活插件装进 dsh profile（issue #261）：首次安装 · 路径搬家自愈 · 幂等 ⇒ **要联网 + 要装 pnpm** |
| `structure-refs.cjs` | **只读查询工具**（issue #350）：按**关键词**列出「守卫 / e2e / 组件测试」三类文件里提到该**结构**的行（**文件 + 行号 + 该行内容**）⇒ **改结构前先跑它** ⇒ 免得漏改既有断言 ⇒ **不装依赖 / 不联网 / 不需要浏览器 / 不改任何文件** |
| `task-detail-drawer.static.cjs` | **静态断言**任务详情抽屉（issue #359 · **只读** · 二轮 #370 · 三轮 #375）：用 antd 的 `Drawer` · **打开时不请求** detail 接口（数据来自**列表行 / 看板卡片 / 甘特那一行**）· 「刷新」按钮**只在点击回调里**调 detail 且**按已有的** `…:detail` 权限门控 · 抽屉里**没有可编辑控件**（不是第二个编辑弹窗）· 顶部标注「数据来自当前视图快照」/ 刷新后「已按最新数据刷新」· 刷新失败有错误提示 · 字段清单与 `TaskModalForm` 对齐 · 「详情」入口的权限码是**已有的** `…:query` · **看板**点卡片能开抽屉且**拖拽不误触发** · **甘特**点条形能开抽屉且**拖拽不误触发**（判定复用**拖拽快照**）⇒ **不需要浏览器** |
| `gantt-actions.static.cjs` | **静态断言**甘特视图的**操作入口**（issue #417）：左表格操作列有「详情」按钮且**顺序是 详情 / 编辑 / 删除**（与列表同名同序）· 详情入口按**已有的** `…:query` 门控（**不新造权限码**）· 「详情」与「点条形」打开**同一个**抽屉（点条形不许退化）· 按钮观感走 **antd token 变量**（主色文字 / 无边框 / hover 浅色底 / 危险项错误色 · **不写死颜色**）· 删除二次确认的**标题 / 内容 / 危险按钮「删除」+「取消」**两边**共用同一份常量** · 抽屉顶部提示**视图无关**（「所在视图（列表 / 看板 / 甘特）」）⇒ **不需要浏览器** |
| `task-form-defaults.static.cjs` | **静态断言**任务弹窗的默认值与预估工时（issue #365）：默认值用**线上码**（类型 `feature` / 状态 `todo` / 优先级 `P3` —— **不是中文**）· 负责人默认**当前登录用户** · 预估工时按 `(截止 - 开始 + 1) × 8`（**含首尾**）自动算且输入框**只读** · 只填一个日期就不算 · 弹窗里**没有**「评审人」（编辑保存时原值不许丢）· 所属项目默认**当前项目**（两个入口同一口径）· 后端契约零改动 ⇒ **不需要浏览器** |
| `directory-structure.static.cjs` | **静态断言**目录结构文档（issue #393）：文档点名的**每个路径都真实存在** · 本地才有的那几个（`node_modules` / `dist` / `.umi` / `.scratch`）**必须在 `.gitignore` 里** · `AGENTS.md` 不再写「8 locales」/ `src/services/ant-design-pro/` · 已删除的 AI 服务不再被当成现有结构（提及必须写明「已删除」+ 指向 tag `ai-legacy-v1.5`）· `README.md` 的顶层目录清单与文档**对得上** ⇒ **不需要浏览器** |
| `notes-links.static.cjs` | **静态断言**`docs/notes/` 按 milestone 归并后的**链接全通**（issue #394）：`docs/notes/**` 里的每个相对链接目标都真实存在（note 互链 · `../../superpowers/**` · `../../flow/**`）· 全仓里**指向 `docs/notes/` 的**相对链接也都真实存在（移动后路径变了 ⇒ 别留死链）⇒ **不需要浏览器** |

## 用法

```bash
# 1) 起前端
cd frontend && npm run dev        # 8000

# 2) 取 token（要改数据的验收才需要）
node scripts/e2e/login.cjs
```

## 一次跑完所有 static 守卫（issue #396）

```bash
npm run e2e:static                              # 全部
node scripts/e2e/static-all.cjs                # 同上
node scripts/e2e/static-all.cjs toolbar        # 只跑文件名里带 toolbar 的
```

⚠️ **static = 只读文件做断言** ⇒ **不需要 docker / 不联网 / 不需要浏览器 / 不需要装依赖**
⇒ 本机与 CI 都能跑 ⇒ 「本地能过的，CI 也能过」。

它做什么：

| 项 | 口径 |
| -- | ---- |
| **跑哪些** | `scripts/e2e/` 下**所有** `*.static.cjs`（按文件名排序 ⇒ 每次跑的顺序一样）⇒ 含 `node-version` / `workflow-schema` / `web-container` / `compose` 等 |
| **不含** | `*.test.cjs`（那是 `node --test` 的单测）· 需要真 docker / 真浏览器 / 真网络的脚本 |
| **输出** | 每个脚本的日志**原样透出**（子进程 `stdio: 'inherit'`）⇒ 末尾给一份「✓/✗ + 耗时」的汇总 |
| **退出码** | 全绿 ⇒ 0；**任何一个红 ⇒ 1** ⇒ CI 直接红 ⇒ 不会带着红的守卫合进去 |
| **筛选** | 传关键词 ⇒ 只跑文件名含该关键词的（调试单个守卫时用） |

⇒ CI（`ci.yml` 的 `agent-scripts` job）现在**只有一条** `npm run e2e:static`
⇒ **加一个守卫只改一个地方**：把 `scripts/e2e/xxx.static.cjs` 放进仓里就自动被跑
（以前要同时改根 `package.json` 与 `ci.yml` 两处 ⇒ 漏一处就白跑）。

## 前端镜像验收（issue #38）

```bash
# 静态断言（不需要 docker，任何机器都能跑）
node scripts/e2e/web-container.static.cjs
# 或
npm run e2e:web:static

# 真起容器（需要 docker；没 docker ⇒ 打印 SKIP 并退出 0）
node scripts/e2e/web-container.cjs
# 或
npm run e2e:web
```

CI（`.github/workflows/docker-web.yml`）在 PR 上跑这两条 —— runner 自带 docker ⇒ 容器验收是真跑的。

| 变量 | 默认 | 说明 |
| ---- | ---- | ---- |
| `IMAGE` | `ai-admin-web:local` | 容器验收用的镜像名 |
| `PORT` | `18080` | 容器验收占用的宿主机端口 |
| `SKIP_BUILD` | — | `=1` 时跳过构建（用已有镜像） |

## compose 编排验收（issue #40）

```bash
# 静态断言（不需要 docker，任何机器都能跑）
node scripts/e2e/compose.static.cjs
# 或
npm run e2e:compose:static

# 真起 compose（需要 docker；没 docker ⇒ 打印 SKIP 并退出 0）
node scripts/e2e/compose.cjs
# 或
npm run e2e:compose
```

⚠️ 脚本**不读 `docker/.env`**：它自己写一份**假值** env 文件传给 compose（`--env-file`）⇒ 不会碰到真值。

CI（`.github/workflows/docker-compose.yml`）在 PR 上跑这两条 —— runner 自带 docker ⇒ 容器验收是真跑的。

| 变量 | 默认 | 说明 |
| ---- | ---- | ---- |
| `WEB_PORT` | `8080` | 验收占用的宿主机端口 |
| `SKIP_BUILD` | — | `=1` 时跳过构建（用已有镜像） |

## 部署脚本验收（issue #41）

```bash
node scripts/e2e/deploy-script.cjs     # 或：npm run e2e:deploy-script
```

⚠️ 只需要 **bash**（Windows 用 Git Bash / WSL；CI 是 ubuntu）⇒ **不需要 docker**。
它会真的跑一次 `bash docker/deploy.sh`（**默认只检查模式**）并断言：**工作区没变**、**没写状态文件**、
缺依赖时**明确报缺什么**、`--help`/未知参数的退出码对。

## 端到端部署验收（issue #42）

```bash
node scripts/e2e/deploy.cjs            # 或：npm run e2e:deploy
```

⚠️ 需要 **docker**（没 docker ⇒ 打印 SKIP 并退出 0）。
它会**用独立的 compose project name**（`ai-admin-e2e-<pid>`）+ 临时 env 文件（全是占位）
起一套 ⇒ 验「容器 healthy / `/` 是前端 HTML / `/api/` 通」
⇒ 结束 `down -v` 清干净 ⇒ **不碰开发者的本地环境与真凭据**。

| 变量 | 默认 | 说明 |
| ---- | ---- | ---- |
| `WEB_PORT` | `18080` | 验收占用的端口（不抢 8080） |
| `E2E_AIADMIN_URL` | 用夹具里的桩 | 指向**真实** AiAdmin 后端时用（那时的 `/api/` 会回 401，也算「通」） |
| `SKIP_BUILD` | — | `=1` 时跳过构建（用已有镜像） |

## 派活器守卫（issue #123 · #168）

```bash
node scripts/e2e/dispatch-dsh.static.cjs
```

⚠️ **零依赖 / 不联网 / 不需要模型凭据** ⇒ CI 的 `agent-scripts` job 每次都跑。

它钉住：

| # | 断言 |
| - | ---- |
| ① | **依赖树里没有 pi**（各 `package.json` 的**直接依赖**里没有 `@earendil-works/pi-*`） |
| ② | **源码里没有 pi**（我们的代码不 import 任何 pi 包） |
| ③ | **派活器不 spawn pi**（`pi-launcher` 那条路不许复活） |
| ④ | **派活器确实用 dsh**（profile 起得来 ⇒ 派得了活） |
| ⑤ | **provider 归位给 dsh**（不许自研 provider 复活） |
| ⑥ | **旧提示词已退役**（`.pi/prompts/{dev,pm}.md` 不存在）· **流程事实源在位**（`docs/flow/研发循环.md`）· **技能资产在位**（`.pi/skills/**`）（issue #387） |

## Node 版本基线（issue #128）

```bash
```

CI 的 `node-baseline` job 每次都跑。⚠️ 它要拿得到**基线分支**（`origin/main`）才能比对 lock
⇒ 浅克隆时**只警告并跳过**（不误报）。

## workflow 结构守卫（issue #218）

```bash
node scripts/e2e/workflow-schema.static.cjs
```

CI 的 `workflow-schema` job 每次都跑。⚠️ **纯文本扫描** ⇒ 不用装任何东西。

## 任务列表的搜索与筛选工具栏（issue #246）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
它钉住「这次改造不许回退」的几件事：

| # | 断言 |
| - | ---- |
| ① | **查询表单不许回来**（`search={false}`）· 条件经 `params` 进 `request` · 本地切片仍走 `filterTasks` |
| ② | 工具栏三个控件（搜索框 / 查询 / 筛选面板）· 搜索框有「×」· 回车即查询 |
| ③ | 筛选面板五个字段 + 「重置」/「确定」· 处理人远程搜索失败 ⇒ 空候选（不崩） |
| ④ | 「重置」与「×」都是**立即生效**（草稿与已生效一起清） |
| ⑤ | 负责人候选：列与面板**共用** `assigneeOptions` |
| ⑥ | **语义护栏**：`filterTasks.ts` 与基线分支逐字相同（筛选语义没动） |

浏览器里的真验收在 `frontend/e2e/pm-task.spec.ts`（playwright ⇒ CI 的 `e2e` job 跑）。

## 项目列表的搜索与筛选工具栏（issue #293）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
项目列表的搜索与筛选从 ProTable 自带的查询表单搬到了表格上方的一行工具栏
（`[🔍 搜索框] [查询] [筛选]`）⇒ 交互约定与任务列表（#246）**一字不差**。

它钉住：

| # | 断言 |
| - | ---- |
| ① | **查询表单不许回来**（`search={false}`）· 条件经 `params` 进 `request` · 本地切片仍走 `filterProjects` · 「新增」按钮与它的权限判断还在 |
| ② | 工具栏三个控件（搜索框 / 查询 / 筛选面板）· 搜索框有「×」· 回车即查询 |
| ③ | 筛选面板**四个**字段（状态 / 优先级 / 负责人 / 编码，**不多不少**）· 「重置」/「确定」· 负责人远程搜索失败 ⇒ 空候选（不崩） |
| ④ | 「重置」与「×」都是**立即生效**（草稿与已生效一起清）· 关键词走自己的参数 key（不与面板的「编码」条件打架） |
| ⑤ | **语义护栏**：`filterProjects.ts` 与基线分支逐字相同（筛选语义没动） |
| ⑥ | **关键词命中「名称 或 编码」**（两次 `filterProjects` 取并集 ⇒ 不是「名称**与**编码」） |
| ⑦ | 负责人候选与任务列表**共用** `assigneeOptions` |

浏览器里的真验收在 `frontend/e2e/pm-project.spec.ts`（playwright ⇒ CI 的 `e2e` job 跑）。

## 里程碑列表的搜索与筛选工具栏（issue #294）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
里程碑列表的搜索与筛选从 ProTable 自带的查询表单搬到了表格上方的一行工具栏
（`[🔍 搜索框] [查询] [筛选]`）⇒ 交互约定与任务列表（#246）**一字不差**。

⚠️ **里程碑的筛选在**后端**跑**（后端分页）⇒ 条件经 `params` **原样**传给后端
⇒ 参数名照 `MilestoneListParams`（`name` / `status_code`）⇒ **后端不用改**。

它钉住：

| # | 断言 |
| - | ---- |
| ① | **查询表单不许回来**（`search={false}` · 旧的 `search={{ labelWidth: 80 }}` 也不许在）· 筛选仍走后端分页 · 「新增」按钮与它的权限判断还在 |
| ② | ⚠️ **`params` 要合并**：`…filters.params` 与 `order_by: TIMELINE_ORDER_BY`（竖排时间线的行序）**两个都在**，且 `order_by` 写在展开**之后**（不被顶掉）· 项目限定 `project_id` 仍然带着 |
| ③ | 工具栏三个控件（搜索框 / 查询 / 筛选面板）· 搜索框有「×」· 回车即查询 |
| ④ | 筛选面板**只有状态一个**字段（**不多不少** —— 代码里 `setField(...)` 的字段只有 `status_code`）· 不许出现 `project_id` / `start_date` / `health_score` / `sort_order` 等列定义里标了 `search: false` 的字段 · 「重置」/「确定」 |
| ⑤ | **生效时机**：「重置」与「×」都是**立即生效**（草稿与已生效一起清）· 关键词走后端参数 **`name`**（不是 `keyword` / `title`） |
| ⑥ | **边界护栏**：`columns/milestone.tsx` 与任务/项目列表那六个文件，与基线分支**逐字相同** |

浏览器里的真验收在 `frontend/e2e/pm-milestone.spec.ts`（playwright ⇒ CI 的 `e2e` job 跑）。

## 风险列表的搜索与筛选工具栏（issue #295）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
风险列表的搜索与筛选从 ProTable 自带的查询表单搬到了表格上方的一行工具栏
（`[🔍 搜索框] [查询] [筛选]`）⇒ 交互约定与任务列表（#246）**一字不差**。

⚠️ **风险的筛选在**后端**跑**（后端分页）⇒ 条件经 `params` **原样**传给后端
⇒ 参数名照 `RiskListParams`（`title` / `project_id` / `category_code` /
`status_code` / `owner_id`）⇒ **后端不用改**。

它钉住：

| # | 断言 |
| - | ---- |
| ① | **查询表单不许回来**（`search={false}` · 旧的 `search={{ labelWidth: 80 }}` 也不许在）· 筛选仍走后端分页 · 「新增」按钮与它的权限判断还在 |
| ② | ⚠️ **`params` 要合并**：`…filters.params` + 热力图格子的 `probability`/`impact` + 页签限定的 `project_id` **三个都在**，且后两个写在展开**之后**（不被顶掉）⇒ **页签限定优先于筛选面板里选的「所属项目」**（丢了 ⇒ 页签变成「全部项目的风险」） |
| ③ | 工具栏三个控件（搜索框 / 查询 / 筛选面板）· 搜索框有「×」· 回车即查询 |
| ④ | 筛选面板**四个**字段（所属项目 / 分类 / 状态 / 负责人，**不多不少** —— 代码里 `setField(...)` 的字段只有那 4 个）· 不许出现 `probability` / `impact` / `score` / `due_date` 等列定义里标了 `search: false` 的字段 · 关键词的 `title` 不在面板里 · 「重置」/「确定」· 负责人走远程搜索（`loadAssigneeOptions`） |
| ⑤ | **生效时机**：「重置」与「×」都是**立即生效**（草稿与已生效一起清）· 关键词走后端参数 **`title`**（不是 `keyword` / `name`） |
| ⑥ | **边界护栏**：`columns/risk.tsx` 与任务/项目/里程碑列表那**九**个文件，与基线分支**逐字相同** |

浏览器里的真验收在 `frontend/e2e/pm-risk.spec.ts`（playwright ⇒ CI 的 `e2e` job 跑）。

## 任务页「任务管理」标题的位置（issue #272）＋ 看板/甘特的白底（issue #277）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
标题从「工作台第一行的左上角」挪到了**表格上方那一行**（跟搜索 / 查询 / 筛选**同行、靠左**
⇒ 与里程碑页 `headerTitle` 同构）。

它钉住：

| # | 断言 |
| - | ---- |
| ① | **列表视图**：ProTable 有 `headerTitle="任务管理"` · 工具栏还在（标题与查询同一行）· 旧的「别加标题」那条注释已经不在了 |
| ② | **工作台**：不再渲染「任务管理」（同一个标题只出现一次）· **不再自己渲染 `Segmented`**（#282：切换器搬进各个视图了 ⇒ 不许两个切换器） |
| ③ | **看板 / 甘特**：各有「任务管理」标题（带 `data-testid="task-view-title"`）⇒ 切过去标题不消失；**独立页那种外皮**里标题走 `ProCard` 的 `title`（#277：标题与白底同一个组件提供 ⇒ 一处来源）；**详情页那种外皮**（`embedded`）里也有标题（#336） |
| ④ | **参照物只读**：`MilestoneListView.tsx` 与基线分支**逐字相同**（任务页要与它同构） |
| ⑤ | **两个入口共用同一个工作台**：独立任务页 + 项目详情页的「任务」页签都挂 `TaskWorkspace` ⇒ 标题行为一致 |
| ⑥ | **白底同款同源**（#277）：**独立页那种外皮**的根容器是 `<ProCard>`（白底/圆角/内边距与列表视图**同一个组件**）· 没有手写 `bg-white` 去模仿 · 卡片带 `data-testid="task-view-card"` |
| ⑦ | **详情页的页签**（#336）：三个视图（任务 / 里程碑 / 风险）**都不套白卡**，且**三个视图一致** ⇒ 列表 `cardProps={embedded ? false : undefined}` · 看板/甘特的 `embedded` 分支里**没有 `ProCard`**（但标题与切换器都还在）· **独立页不传 `embedded`** ⇒ 保持现状（仍有白卡） |

⚠️ **筛选语义不在本脚本里** —— 它由上面那个 `task-list-toolbar.static.cjs`（issue #246）钉着。

⚠️ **「有没有白卡」分两种场景**（issue #336）：**独立页**有白卡（#277 的成果）·
**详情页的页签**没有白卡（人拍板的方案「乙」）⇒ 断言**按场景**写（**改断言，不许删断言**）。

浏览器里的真验收在 `frontend/e2e/task-workspace.spec.ts`（看板/甘特的白底卡片）
与 `frontend/e2e/pm-task-gantt.spec.ts`（甘特图在白卡里正常铺开）
· `frontend/e2e/pm-project.spec.ts`（playwright ⇒ CI 的 `e2e` job 跑）。

⚠️ **详情页的页签**（#336）的真验收在 `frontend/e2e/task-tab-layout.spec.ts`：
**实测像素**（左右留白 ≤ 32px）· 三个视图都不套白卡且一致 · 独立页**留白没变**。

## 任务页「列表 / 看板 / 甘特」视图切换器的位置（issue #282）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
切换器从**工作台层**（页面顶上那一行）挪进了**各视图自己的那一行**：

| 视图 | 切换器落点 |
| ---- | ---------- |
| 列表 | ProTable 的 **`toolBarRender` 末尾**（= 「新增」之后 ⇒ 齿轮左边 ⇒ 那一行的最右） |
| 看板 / 甘特 | **独立页那种外皮**：`ProCard` 的 **`extra`**（标题行右侧）⇒ 切过去**回得来**；**详情页那种外皮**（`embedded`）：自己那一行的右侧（#336 ⇒ 那里没有 `ProCard`） |

它钉住：

| # | 断言 |
| - | ---- |
| ① | **切换器只有一处实现**（`TaskViewSwitcher`）⇒ 三个视图共用一份选项与图标 |
| ② | **列表**：切换器在 `toolBarRender` 里，且在**「新增」之后**（= 最右）· 接上了 `view` / `onViewChange` |
| ③ | **看板 / 甘特**：**独立页那种外皮**里切换器在 `ProCard` 的 `extra` 里（切过去回得来）· **详情页那种外皮**（`embedded`）里也有切换器（#336）· 两种外皮都接上了 `view` / `onViewChange` |
| ④ | **工作台不再自己渲染切换器**（页面上不许有两个切换器）· 三个视图都接到了 `view` / `onViewChange` · 三个视图都接到了 `embedded`（#336：详情页里不套白卡） |
| ⑤ | **切视图只改 URL**（`setSearchParams`）⇒ 不重新取数 |

⚠️ **「最右」有个物理上限**：ProTable 工具栏行**最右固定是齿轮**（列设置 + 密度）
⇒ 切换器最多到「齿轮左边」⇒ 断言按「齿轮左边」写。

浏览器里的真验收在 `frontend/e2e/task-workspace.spec.ts`（playwright ⇒ CI 的 `e2e` job 跑）。

## 项目详情页「页签栏与内容之间那条空白带」（issue #346）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
人 2026-12-14 标红的那条：项目详情页（`/pm/project/:id`）的**页签栏**（概览 / 里程碑 / 任务 / 风险 / 成员）
与**其下方内容**之间的那条**横向空白带**。

根因（读 antd 6 源码，不是猜）：`.ant-tabs-nav`（页签栏）自带 `margin: 0 0 16px 0`
⇒ 页签栏自己就有 16px 的下边距；antd 给「Card 里的 Tabs」还有一层负的 `--ant-card-tabs-margin-bottom`
⇒ **两层 margin 会叠加**（Tabs 是 flex 列容器 ⇒ 子项 margin 不折叠）⇒ 改的时候必须**一起看净效果**。

⇒ 改法：用 antd 6 的**语义化样式 prop** `styles={{ header: { marginBottom: 0 } }}`
（`header` = 页签栏那块）**精确收掉这一条** ⇒ **不写全局 CSS 覆盖 `.ant-tabs-nav`**（会影响全站所有 Tabs）。

它钉住：

| # | 断言 |
| - | ---- |
| ① | 收边距走的是 Tabs 的**语义化 `styles` prop**（`styles.header`）⇒ 不许用全局 CSS 覆盖 `.ant-tabs-nav` |
| ② | 页签栏的下外边距收成 **0**（不许是负数 ⇒ 内容不许顶到页签文字上） |
| ③ | **PM 模块里没有**覆盖 `.ant-tabs-nav` / `.ant-tabs-top` 的样式（会影响整个模块） |
| ④ | Card 的 body padding **还是 12**（#336 定的值不许被这次改动带走）· Tabs 的位置没改（不许 `tabPosition`）· 五个页签还在（它们共用这一个 Tabs） |

浏览器里的真验收在 `frontend/e2e/project-detail-tab-gap.spec.ts`（playwright ⇒ CI 的 `e2e` job 跑）：
**实测像素**（`getBoundingClientRect`）——「页签栏下沿 → 面板内容顶边」≤ 2px（人拍板的方案「甲」= 0）·
净效果 ≥ 0（内容不许顶到页签文字上）· **五个页签都量一遍**（一致）·
收掉空白带后内容区**不滚**（滚动条仍然只有表格体那条 ⇒ #306 的成果不许回退）。

## README 顶部的 AI 服务描述（issue #248）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
AI 服务（`backend/ai/`，Express + pi SDK）已在 v2.0 删除（issue #238 · PR #240）
⇒ 但 README 的**顶部**（简介 + 目录树）还照着旧样子写 ⇒ 新人读第一眼会以为仓里还有它。

它钉住：

| # | 断言 |
| - | ---- |
| ① | 顶部简介**不再**出现「AI 服务（Express + pi SDK）」 |
| ② | 目录树里**不再有** `backend/ai/`（`backend/` 整个目录已删 · issue #395） |
| ③ | README 里两处「已在 v2.0 删除」的说明**还在**（有效信息 ⇒ 不许被一起删掉） |
| ④ | `AGENTS.md` 的 AI 段**保持现状**（标着「只留作历史背景」） |
| ⑤ | 事实侧：仓里**真的**没有 `backend/ai/` 目录（文档不许比现实更超前）· 也没有 AI 元数据表的冻结存档目录与 `backend/`（issue #395） |

## AI 残留已删（issue #395）

```bash
node scripts/e2e/ai-residue-gone.static.cjs     # 或：npm run e2e:ai-residue-gone:static
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
v2.0 删 AI 产品线（issue #238）时**漏了两处**：前端的 AI 聊天页目录（连带那条路由与菜单项）
与 `backend/` 下的 AI 元数据表冻结存档目录 ⇒ **issue #395 补删** ⇒ 这个脚本钉住「不许复活」。

它钉住：

| # | 断言 |
| - | ---- |
| ① | 那个前端页面目录**不存在** |
| ② | 路由表里**没有**那条路由（`path` / `name` / `component` 三处） |
| ③ | 所有 locale 的 `menu.ts` 里**没有**对应的菜单项（⇒ 侧边栏不留空白项 / 死链） |
| ④ | 那个存档目录**不存在**（连 `backend/` 目录整个都不存在） |
| ⑤ | 全仓（`frontend/` · `scripts/` · `.github/` · `config/`）**搜不到**那个关键词 |

## 「连跑」不许回 PR 路径（issue #266）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
「前端抗 flaky（连跑 N 轮）」原来在 **PR 路径**上 ⇒ 每个动 `frontend/**` 的 PR 要**多等 4~7 分钟**
（实测：连跑 10 轮 = 6 分 29 秒 / 4 分 49 秒 / 6 分 29 秒）⇒ 而它**不是必过检查**
（必过 context 只有 `body-check` / `tsc` / `lint` / `e2e` / `build`）⇒ **红了也不卡合并，只是误导人**。

⇒ issue #266 把它**挪出 PR 路径**（删掉 `flaky-frontend.yml` 的 `pull_request:` 触发块），
覆盖改由**已有的 main 兜底**承担（`ci.yml` 的 `frontend-flaky-nightly` ⇒ 每次 push 到 main dispatch 一次）。

它钉住：

| # | 断言 |
| - | ---- |
| ① | `flaky-frontend.yml` 的 `on:` 段里**没有** `pull_request` ⇒ PR 不再触发连跑 |
| ② | `schedule`（带 cron）与 `workflow_dispatch`（带 `rounds` 输入）**都还在** |
| ③ | `ci.yml` 里**还有** `frontend-flaky-nightly` job（main 兜底不许被删） |
| ④ | 那个 job 的条件**仍只认 push 到 main** ⇒ **不影响 PR** |
| ⑤ | 它 dispatch 的**正是** `flaky-frontend.yml` |
| ⑥ | `frontend/scripts/repeat-vitest.mjs` **还在**（连跑脚本不许被删） |
| ⑦ | 五个**必过检查**还在（`body-check` / `tsc` / `lint` / `e2e` / `build`） |
| ⑧ | `flaky-frontend.yml` 的注释里**写清楚了**「为什么删 · 覆盖靠谁 · 代价」 |

CI：`ci.yml` 的 `agent-scripts` job 每次都跑（**纯文本扫描 ⇒ 不用 `npm install`**）。

## 模板遗留的 Pages 部署链不许复活（issue #288）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。
`.github/workflows/deploy.yml` 是 **ant-design-pro 模板的遗留**（GitHub Pages 预览站）：
触发分支**远端不存在** · **一次都没跑过** · 仓库**没启用 Pages** · `cname` 指向**别人的域名**
· 无 secrets · 无消费者 ⇒ **纯僵尸文件**（还声明着 `pages: write` 权限）
⇒ issue #288 把它**删掉**（与 #243/#244 删 Surge 预览链**同一个口径**）。

它钉住：

| # | 断言 |
| - | ---- |
| ① | `.github/workflows/deploy.yml` **不存在** |
| ② | workflow 里**不许再出现**那个 cname 域名（模板遗留的 Pages `cname`） |
| ③ | workflow 里**不许再出现**那个**远端不存在**的触发分支 |
| ④ | 五个**必过检查**还在（`body-check` / `tsc` / `lint` / `e2e` / `build`）⇒ 本单不许动它们 |
| ⑤ | 别的既有 workflow **一个都没少**（不许顺手改别人）⇒ 只钉「不许少」· **不钉「不许多」**（以后新增 workflow 不必改它） |

⚠️ **本守卫只扫 `.github/workflows/`** ⇒ `frontend/public/CNAME` 与 `frontend/package.json` 里的
`deploy` 脚本**不在本单范围**（issue #288 明令不许改 `cname`）⇒ 本守卫也不管它们。

⚠️ **以后若真的要 GitHub Pages 部署 ⇒ 另开一条正经的独立单**（Pages 站点启用 · 自己的 cname ·
SPA 回退 404 → `index.html` · monorepo 里的 base / 资源前缀 · 管理后台是否公开要人拍板）
—— **不是**把这个遗留文件改个分支名就上线。

CI：`ci.yml` 的 `agent-scripts` job 每次都跑（**纯文本扫描 ⇒ 不用 `npm install`**）。

## 派活插件的真 pnpm 端到端验收（issue #261）

```bash
node scripts/e2e/dsh-profile-real-pnpm.cjs     # 或：npm run e2e:dsh-profile
```

⚠️ **要装 pnpm**（没装 ⇒ 脚本给可读提示并退出 1，**不吐 stack trace**）· **要联网**
（真 pnpm 要装插件的那 17 个 `@deepseek-ai/*` 依赖）· 本机实测 pnpm 11.22.0 全绿 25 项。

它是 #255 那条「插件路径搬家 ⇒ 自愈」的**唯一**用**真 pnpm** 跑的验收
（单测里用的是**假 pnpm** ⇒ pnpm 一升级、单测照样全绿 ⇒ 派活照样卡死）。

它钉住三件事：

| # | 场景 | 断言 |
| - | ---- | ---- |
| ① | **首次安装**（空的 profile 目录） | 插件拷贝在位（**内容指纹**与仓里真插件一致）**且** 它的 **17 个依赖逐个断言真的装上了** |
| ② | **路径搬家自愈** | **真 pnpm** 先装旧路径 ⇒ 插件搬走 ⇒ ①**负控制**：真 pnpm 在旧现场里**真的 ENOENT**（⇒ 复现 #255）② 自愈成功：spec 换新路径 · 拷贝在位 · **lockfile 被重建** |
| ③ | **幂等**（紧接着再调一次） | **不重装**：fingerprint / `installedAt` / 目录内容 / 目录 mtime **都没变** |

⚠️ **每次用临时目录** ⇒ 可重复跑、不污染真 profile。

CI：`.github/workflows/dsh-profile-real-pnpm.yml`（独立 workflow）⇒ **由 `ci.yml` 里那个
「只在 push→main 时 dispatch」的 job 触发** ⇒ **PR 路径零影响**。
⚠️ **它不是必过检查**（rc 包 + 联网 ⇒ flaky；rc 包可能从 registry 消失 ⇒ 与代码对错无关）。

## 结构断言查询工具（issue #350）

```bash
node scripts/e2e/structure-refs.cjs <关键词> [更多关键词…]
```

⚠️ **只读**（不装依赖 / 不联网 / 不需要浏览器 / **不改任何文件**）⇒ 跑完 `git status` 一定干净。

### 为什么要有它

「改结构 ⇒ 既有测试没跟着改」这件事**已经踩了三次**：

| # | 改了什么 | 漏改了什么 | 后果 |
| - | -------- | ---------- | ---- |
| 1 | **#327** 改了 label（「开始日期」→「计划区间」） | #322 留下的 `form-control-variant.spec.ts` | CI 红 ⇒ 补改才绿 |
| 2 | **#336** 详情页不套白卡 | #306 的 `task-tab-layout.spec.ts`（两条找「白底」的断言） | CI 红 2 项 ⇒ 补改才绿 |
| 3 | **#342** 搜索框改 `Input.Search`（去掉「查询」按钮） | **十几处** `xx-query-button` 断言 | CI 一度红 6 项 |

⇒ 共同点：改的是**结构**（label / 白底 / 布局 / 搜索框形态 / 配色），
而**断言那个结构的测试散落在多个文件**（守卫 + 组件测试 + e2e + **别的模块的 e2e**）
⇒ ⇒ 改的人**不知道要一起改**。

### ⚠️ 改结构前先跑它

**改「结构」（label / 白底 / 布局 / 搜索框形态 / 配色）之前 ⇒ 先跑它 ⇒ 列出所有要一起改的地方。**

```bash
# 例 1：你要改「查询按钮」那个结构
node scripts/e2e/structure-refs.cjs query-button

# 例 2：你要改「白底」⇒ 搜组件与类名
node scripts/e2e/structure-refs.cjs ProCard ant-pro-card

# 例 3：你要改一个 label ⇒ 中文标签**原样写**
node scripts/e2e/structure-refs.cjs 开始日期
```

输出 = **文件 : 行号 : 该行内容**（按文件分组）⇒ 末尾给「**共 N 个文件 / M 处**」
⇒ **整段贴进 PR 正文** ⇒ 证明「该一起改的都改了」。

### 它怎么用

| 项 | 口径 |
| -- | ---- |
| **多个关键词** | **并集**（任一命中即列出） |
| **大小写** | **不区分**（搜 `title` 也能命中 `headerTitle` / `task-view-title`） |
| **无参数** | 打印用法 + **内置常用关键词清单**（10 个）⇒ **退出码 0**（**不是错误**） |
| **没有命中** | 打印提示 ⇒ **退出码 0**（查询工具不是守卫 ⇒ 查不到不是失败） |
| **扫描范围** | `scripts/e2e/*.static.cjs` · `frontend/e2e/*.spec.ts` · `frontend/src/` 下的 `*.test.*` / `*.spec.*` |
| **注释** | **也扫**（守卫里的说明性注释会命中）⇒ 那是「这个文件知道这个结构」的线索 |

内置常用关键词：`ProCard` · `ant-pro-card` · `headerTitle` · `task-view-title` ·
`query-button` · `search-input` · `embedded` · `marginBottom` · `variant` · `title`

⚠️ **为什么是「查询工具」而不是「静态 md 清单」**：清单**会过期**（下次加了守卫就漏了）
⇒ ⇒ 那正是 issue #350 要根治的病 ⇒ ⇒ 所以清单**由脚本现场扫出来**。

它自己的验收脚本：`node --test scripts/e2e/structure-refs.test.cjs`
（CI 的 `agent-scripts` job 每次都跑）。

## 任务详情抽屉（只读 · issue #359 · 二轮 #370 · 三轮 #375）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。

任务列表的操作列多了一个「详情」入口 ⇒ 点开是**只读抽屉**（数据来自**列表行**，
**打开时**不请求 detail 接口 —— 与编辑弹窗同一口径）。
**二轮（#370）**：**看板**点卡片也能打开同一个抽屉（拖拽不误触发），
抽屉里多了一个**「刷新」按钮**（**按 `module_pm_project:pm_task:detail` 权限门控**）。
**三轮（#375）**：**甘特**点条形也能打开同一个抽屉（**点 vs 拖**用**拖拽快照**判定）。

它钉住：

| # | 断言 |
| | - | ---- |
| ① | 抽屉用 antd 的 `Drawer` · 内容用 `Descriptions` · detail 接口**只调一次**且**只在「刷新」按钮的回调里** · 「刷新」按 `…:detail` 权限门控 · 顶部标注「数据来自当前视图快照」/ 刷新后「已按最新数据刷新」· 刷新失败有错误提示 · 类型/状态/优先级**复用 `DictTag`** |
| ② | 抽屉里**没有**任何可编辑控件（`Input` / `Select` / `DatePicker` / `Form` …）⇒ 它**不是第二个编辑弹窗** |
| ③ | 字段清单与 `TaskModalForm` 对齐（表单的字段一个都不许少） |
| ④ | 入口：操作列有「详情」· 权限码是**已有的** `module_pm_project:pm_task:query`（**不是** `update`） |
| ⑤ | **不许新造权限码**：前端里出现的 `pm_task:*` 只能是 `query` / `create` / `update` / `delete` / `detail` 五个（`detail` 是**后端 detail 接口要的码**，见 issue #370 的查证） |
| ⑥ | 共享脚手架 `useCrudColumns` 支持 `onDetail` / `detailPerm`（成对给才渲染 · 没权限就不渲染 · 「详情」在「编辑」左边） |
| ⑦ | **看板**：渲染同一个 `TaskDetailDrawer` · 详情入口按 `…:query` 门控 · **用位移阈值区分「点」与「拖」** · **拖拽改状态的逻辑没丢** |
| ⑧ | **甘特**（#375）：`GanttChart` 暴露「点条形」的回调 · **捕获阶段**的原生监听（dhtmlx 会吞掉冒泡事件）· **「点 vs 拖」用拖拽快照判定**（不另造阈值机制）· **分组行**不报 · **拖拽写回的三个函数没丢** · `TaskGantt` 渲染同一个 `TaskDetailDrawer` · 入口按 `…:query` 门控 · 数据来自共享数据集（**不发请求**） |

浏览器里的真验收在 `frontend/src/components/pm/task/TaskDetailDrawer.test.tsx`、
`frontend/src/components/pm/task/TaskBoard.test.tsx`、
`frontend/src/components/pm/gantt/GanttChart.test.tsx`、
`frontend/src/components/pm/task/TaskGantt.test.tsx` 与
`frontend/src/components/pm/task/TaskListView.test.tsx`（vitest 浏览器模式 ⇒ CI 的 `build` job 之外的
测试 job 跑；`frontend/e2e/*.spec.ts` 那边只钉**页面级**的行为）。

## 任务弹窗的默认值与预估工时（issue #365）

```bash
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器。

新增任务时，弹窗里**先填好一部分**（人 2026-12-14 的要求）：
所属项目 = **当前项目** · 类型 = **功能** · 状态 = **待办** · 优先级 = **低** ·
负责人 = **当前登录用户**；**预估工时不用手填**（按计划起止自动算，每天 8 小时）；
**评审人**这个字段**不显示**。

它钉住：

| # | 断言 |
| | - | ---- |
| ① | 默认值用的是**线上码**（`feature` / `todo` / `P3`）—— **不是中文**（后端不认中文）· 负责人默认当前登录用户 |
| ② | 预估工时 = `(截止 - 开始 + 1) × 8`（**含首尾** · 8/1→8/10 = 80）· 只填一个日期就不算 · 输入框**只读**（实际工时照旧能手填） |
| ③ | 弹窗里**没有**「评审人」这个字段/label · 但提交时**仍然带上** `reviewers`（编辑时是行里的原值 ⇒ 不许被清空） |
| ④ | 所属项目默认**当前项目**（独立任务页没有「当前项目」⇒ 不预填）· 列表视图与甘特视图**同一口径** |
| ⑤ | 后端契约零改动（`services/api/pm/task.ts` 里没有 `date_range` · `estimate_hours` / `reviewers` 照旧） |

浏览器里的真验收在 `frontend/src/components/pm/task/TaskModalForm.test.tsx`
（vitest 浏览器模式 ⇒ 默认值/自动算/只读/无评审人/编辑态都有用例）与
`frontend/e2e/pm-task.spec.ts`（页面级：提交出去的请求体里是什么）。

## 目录结构文档不许漂移（issue #393）

```bash
node scripts/e2e/directory-structure.static.cjs     # 或：npm run e2e:directory-structure:static
```

⚠️ **纯文本扫描 + `fs.existsSync`** ⇒ 不装任何东西、不联网、不需要浏览器。
`docs/directory-structure.md` 回答「东西放在哪」⇒ 它的价值**全在准确**
⇒ 而「文档写的目录被删了 / 改名了」这种漂移**没人会发现** ⇒ 直到有人按文档扑空。

它钉住：

| # | 断言 |
| - | ---- |
| ① | 文档里点名的**每个路径都真实存在**（逐个 `fs.existsSync` ⇒ 少一个就红） |
| ② | **本地才有的**那几个（`node_modules` / `dist` / `dist-dev` / `.umi` / `.scratch`）**必须在 `.gitignore` 里**（⇒ 不许悄悄进库）· 且**文档里必须写明**它们 |
| ③ | `AGENTS.md` 不再写「8 locales」· 不再写 `src/services/ant-design-pro/`（该目录早已不存在） |
| ④ | 文档**不再把已删除的 AI 服务当现有结构**：技术栈速览里没有「AI 服务」那一行 · 提到它的那一行**必须写明「已删除」** · 必须指向 tag `ai-legacy-v1.5` |
| ⑤ | `README.md` 的**顶层目录清单与文档 §1 对得上**（索引表 + 顶部目录树都要对） |
| ⑥ | 「怎么核对」与「本地才有」那两节不许丢 · 「业务 vs 模板自带」不许被删 |

⚠️ **为什么「本地才有的」要单列**：CI 的 checkout 里**没有** `node_modules` / `dist` / `.umi`
⇒ 若按「必须存在」判定 ⇒ 每次 CI 都红 ⇒ 那是**误报** ⇒ 守卫会被人关掉
⇒ ⇒ 改成「**必须在 `.gitignore` 里**」⇒ 既不误报，又守住「不许进库」。
## `docs/notes/` 按 milestone 归并后的链接全通（issue #394）

```bash
node scripts/e2e/notes-links.static.cjs
```

⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器、不联网。

`docs/notes/` 从「89 篇平铺」改成「按 milestone 的**代**分 5 个子目录」
（`v0/` `v1/` `v2/` `v6/` `_未归档/`）之后，**链接最容易碎**：

- note 之间的**互链**（4 处，都指向 `2026-11-19-拔掉-pi.md`）；
- note 里指向 `../superpowers/**` 与 `../flow/**` 的链接 —— **深度变了**（多了一层）⇒ 要改成 `../../`；
- **从别处链进 `docs/notes/` 的**链接（`docs/superpowers/specs/**` 等）—— 目标搬了家 ⇒ 路径要跟着改。

⇒ 本脚本把「链接全通」变成**机器可查**的证据（**不靠肉眼**）：

| # | 断言 |
| | - | ---- |
| ① | `docs/notes/**` 里的**每个**相对链接 ⇒ 目标**真实存在** |
| ② | **全仓**里**指向 `docs/notes/` 的**相对链接 ⇒ 目标**真实存在** |

⚠️ **为什么 ② 扫全仓、而 ① 只扫 `docs/notes/**`**：
仓里**本来就有 23 个坏链接**（`docs/archive/ai/` · `docs/legacy/` · `docs/superpowers/plans/` 里的历史文档）
⇒ 全仓「不许有坏链接」是**别的单**的事（而且会一直红）⇒ 本脚本只盯**与 `docs/notes/` 有关的**那些。

CI：`ci.yml` 的 `agent-scripts` job 每次都跑（**纯文本扫描 ⇒ 不用 `npm install`**）。

## 环境变量

| 变量 | 默认 | 说明 |
| ---- | ---- | ---- |
| `FRONTEND_URL` | `http://localhost:8000` | 前端地址 |
| `USER_TOKEN` / `TOKEN_FILE` | `.scratch/token.txt` | token 来源 |
| `AIADMIN_BASE_URL` | `https://www.pmdict.cn/api/v1` | AiAdmin 后端 |
| `REDIS_HOST` / `REDIS_PASSWORD` … | 见脚本 | 只用于读验证码答案 |

## 为什么它们在仓里

写在 `.scratch/` 里的脚本会被 gitignore ⇒ 不能复跑、不能进 CI、同事看不到。
⇒ 这些是**验收的证据**，要能重跑。
