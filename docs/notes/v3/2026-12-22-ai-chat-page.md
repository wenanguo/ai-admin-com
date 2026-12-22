# AI 聊天页：主前端一条独立路由 `/ai`（2026-12-22）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #484 · PR #（本单）
- **一句话**：主前端加一条**独立**路由 `/ai` ⇒ 一个输入框 + 一个气泡列表 ⇒ 发一句话 ⇒ 经 `/ai-api/` 代理打 `ai/` 模块 ⇒ 看到模型的真实回复。

## 状态

**已完成**（页面 + 代理 + 路由 + 组件单测 + 静态守卫全绿；**PR 只开不合并** ⇒ 等 PM 合并）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `（本单）` | `frontend/config/routes.ts`：顶层加一条 `{ path: '/ai', icon: 'comment', component: './ai' }`（**不挂** PM 任何页面 ⇒ PM 四域零改动） |
| `（本单）` | `frontend/config/proxy.ts`：加一条 `'/ai-api/'` 规则 ⇒ target 可配（`AI_PROXY_TARGET` 整 URL → `AI_PORT` 只改端口 → 默认 `3100`）· `pathRewrite: { '^/ai-api/': '/' }` · `changeOrigin: true` · 禁占端口**直接抛错** |
| `（本单）` | `frontend/src/pages/ai/index.tsx`：极简页（一个 `Input` + 一个 `Button` + 气泡列表 + 「在想…」态 + 三类失败明确提示 + 「服务不可用」明确态） |
| `（本单）` | `frontend/src/pages/ai/index.test.tsx`（9 条）· `frontend/src/pages/ai/proxy.test.ts`（8 条）—— 组件单测（vitest browser 模式） |
| `（本单）` | `scripts/e2e/ai-no-direct-backend.static.cjs` —— **负向 + 正向**的「浏览器不许直连后端端口」守卫（随 `npm run e2e:static` 进 CI） |

**下一步（具体到文件与命令）**：

```
生产链路：docker/ 的 nginx 模板加 /ai-api/ 上游 + compose 里加 ai 服务（⛔ 本单不做 · 等人拍板）
后端菜单：AiAdmin 那个仓下发一条 route_path=/ai 的菜单 ⇒ 侧边栏才有入口（⛔ 不在本仓）
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **浏览器只打相对路径 `/ai-api/chat`**，一个字都不许出现后端地址 | AI 服务**自身不鉴权** ⇒「只绑回环 + 前端代理」是**唯一的门** ⇒ 页面里出现一个后端地址就等于**绕过那道门** | 门形同虚设 ⇒ 本机任何进程/扩展都能直连 ⇒ 模型花费暴露 |
| **守卫要「负向 + 正向」两个方向** | 只有负向的话：把 `proxy.ts` 里的 `/ai-api/` 映射**整个删掉** ⇒ 负向**照样绿** ⇒ ⇒ **但页面就没门了** ⇒ ⇒ 「没有直连」≠「有代理」 | 门被删了而 CI 全绿 ⇒ 页面 404 / 落到 SPA 的 index.html 却没人发现 |
| **守卫只扫 `frontend/src/` 的 `.ts` / `.tsx`** | ① `config/proxy.ts` 里**本来就该**写回环地址（那就是门本身）+ 它的注释里有 `PROXY_TARGET=http://127.0.0.1:8001` 的示例 ⇒ 扫它必然误伤；② `frontend/src/pages/cheatsheet.{zh-CN,en-US}.md` 第 470 行是 `proxy.ts` 的**文档示例**（含 `target: 'http://localhost:8080'`）⇒ 扫 `.md` 必然误红 | 守卫误红 ⇒ 人开始加白名单 ⇒ 守卫慢慢失去意义 |
| **`pathRewrite` 是必要的**（仓里此前没有先例） | `/api/` 那条**不用**改写（baseURL 自带 `/api/v1` ⇒ 路径本来就是后端要的形状）⇒ 后人容易以为「`pathRewrite` 多余 ⇒ 删掉」⇒ ⇒ 而 `/ai-api/chat` 去掉前缀才是 AI 服务认的 `/chat` ⇒ ⇒ 删了就 404 | AI 服务收到 `POST /ai-api/chat` ⇒ **404** ⇒ 白排查 |
| **发话之前先探一次 `/ai-api/health`** | 生产链路（第一版未接入）里 `/ai-api/health` 会落进 nginx 的 `location /` ⇒ 返回 **SPA 的 index.html（200）** ⇒ ⇒ 「200」**不等于**「服务在」⇒ ⇒ 直接 POST 的话用户看到的是「Unexpected token < in JSON」这种**诡异报错** | 用户看到解析报错的原文 ⇒ 以为页面坏了 ⇒ 报障 |
| **端口解析收成纯函数 `resolveAiProxyTarget(env)`** | vitest 跑 **browser 模式** ⇒ 浏览器里**没有 `process`** ⇒ 直接读 `process.env` 会炸 ⇒ ⇒ 入参收成「环境变量表」⇒ 单测直接喂表 | 代理配置在浏览器里 import 就炸 ⇒ 单测跑不起来 ⇒ 纪律失去机器可查的证据 |
| **路由**故意**不写** `name`** | 侧边栏菜单**由后端下发**（`src/app.tsx` 的 `menuDataRender` 用的是后端菜单）⇒ ⇒ 前端自造一个 name 只会多一个**没有 i18n 文案**的菜单项 | 多一个 i18n 缺键的菜单项（要么显示原始 key，要么得再动两个 locale 文件 ⇒ 违反「前端只碰三处」） |
| **页面文案硬编码中文**（不引 i18n key） | issue 明写「前端只碰三处」⇒ 加 i18n 要动 `src/locales/{zh-CN,en-US}/menu.ts` ⇒ **那就是第 4、5 处** ⇒ ⇒ 要国际化**另起一条单** | v3.0 阶段英文环境看到中文 ⇒ 可接受（v1 内部工具）⇒ 但**别忘**这条欠账 |
| **`ai/` 的单测**加了**带路径过滤的 CI job**（独立 workflow 文件） | `npm run test:ai`（41 条）**不在任何 workflow 里** ⇒ CI 上**从不跑** ⇒ `ai/` 这个新模块**没有单测覆盖**（只有两条 static 守卫钉住「版本锁漂移」与「凭据入库」）⇒ ⇒ 而单测**不 spawn 真 dsh**（`bootstrap.test.mjs` 用打桩的假二进制应答 `--dump-config`）⇒ 纯进程内 ~337 ms ⇒ ⇒ 成本很低 | `ai/` 以后**改了代码但 CI 不报** ⇒ 回归全靠人肉 |
| **CI job 跑在 `windows-latest`（不是 ubuntu）** | `ai/` 模块**按 Windows 设计**（`DSH_HOME` 默认落在 **D 盘**）⇒ ⇒ 在 Linux 上 `path.isAbsolute('D:/dsh-ai-home')` 是 **false** ⇒ ⇒ `config.mjs` 直接抛「DSH_HOME 必须是绝对路径」⇒ ⇒ **config 那几条单测必红** | 这条 job 在 ubuntu 上**永远红** ⇒ ⇒ 大家会以为「单测坏了」⇒ 其实是**跑错了操作系统** |

## v3.0 的已知边界（★ 不是 bug · 是既定的范围）

⭐ **v3.0 的 AI 功能只在「开发者本地 dev 环境」可用** ⇒ 它是「**一个能跑通的最小基座**」，**不是「一个用户能用的功能」** ⇒ ⇒ **收工回写别写成「AI 功能上线了」**。

| 边界 | 后果 | 依据 | 本单的处理 |
| ---- | ---- | ---- | ---- |
| **① 生产（docker / nginx）不通** | `/ai` 页**只在 dev 可用** | nginx 模板（`docker/web/templates/default.conf.template`）只有 `location /api/`（proxy_pass）+ `location / { try_files $uri /index.html; }` ⇒ ⇒ `/ai-api/chat` 落进 `location /` ⇒ 返回 SPA 的 **index.html（200）**；且 docker-compose 里**没有 ai 服务** ⇒ 生产压根没这个服务 | ⛔ 本单**不改 `docker/`**（issue 明写）⇒ ⇒ 页面**先探 `/ai-api/health`** ⇒ 探不通就显示「**AI 服务未就绪（当前部署未接入）**」⇒ **绝不**让用户看到「Unexpected token < in JSON」 |
| **② 侧边栏没有入口** | `/ai` **只能直接访问 URL** | `frontend/src/app.tsx` 白纸黑字：「**菜单由后端下发：后端决定『显示哪些』，前端路由表决定『能点开什么』**」⇒ ⇒ 而那条后端菜单在 **AiAdmin 那个仓** | ⛔ 本线**不碰**那个仓 ⇒ ⇒ v3.0 **没有侧边栏入口**（直接敲 URL 就能用） |

## 怎么验

```bash
# 组件单测（17 条 · vitest browser 模式）
npm --prefix frontend run test -- src/pages/ai

# 静态守卫（负向 + 正向）
node scripts/e2e/ai-no-direct-backend.static.cjs

# 全部 static 守卫
npm run e2e:static

# ai/ 模块的单测（41 条）—— ⚠️ 两个前提：
#   ① ai/ 是**独立包** ⇒ 先 `cd ai && npm ci`（否则 ERR_MODULE_NOT_FOUND）
#   ② **给文件 glob，不要给目录** ⇒ Node 24 不认 `node --test ai/test/`
npm run test:ai

# 本地手动试（要先起 ai/ 模块 · 见上一条 note 的「怎么验」）
#   cd ai && npm ci && node src/start.mjs
#   然后另开一个终端：cd frontend && npm run dev
#   浏览器打开 http://localhost:8000/ai
```

## 坑与提醒

- ⛔ **端口**：`/ai-api/` 代理默认指 **3100**（`AI_PORT` 可配 · `AI_PROXY_TARGET` 可整 URL 覆盖）⇒ 禁占端口（`8010 / 8011 / 8001 / 3000 / 3200 / 3400 / 3800 / 3514`）在代理配置里**直接抛错**（起不来，好过指错）。
- ⚠️ **vitest 是 browser 模式** ⇒ 浏览器里**没有 `process`** ⇒ `config/proxy.ts` 里读环境变量要过 `readEnv()`（空表兜底）⇒ 端口解析要收成**纯函数**才能测。
- ⚠️ **`data-testid` 挂在 antd 的 `Input` 上** ⇒ antd 会把它透传到内层 `<input>` ⇒ `userEvent.fill(page.getByTestId('ai-chat-input'), …)` 才能填进去。
- ⚠️ **vitest browser 的 `expect.element` 只支持一小部分 matcher**（`toBeVisible` / `toBeInTheDocument` / `toBeDisabled` …）⇒ **`toContainText` 不存在**（会报 `Invalid Chai property`）⇒ ⇒ 断言「某段文字不存在」要用 `page.getByTestId(…).query()?.textContent` 自己查。
- ⚠️ **`getByText(/没有/…)` 找不到元素时会抛错**（不是「断言失败」）⇒ ⇒ 「**不该**出现某段文字」这类断言别用 `getByText` + `.not` ⇒ 用 `query()?.textContent`。
- ⛔ **`ai/` 是独立包** ⇒ 跑它的单测前**必须** `cd ai && npm ci`（否则 `ERR_MODULE_NOT_FOUND`）。
- ⚠️ **Node 24 不认 `node --test <目录>`** ⇒ 它把目录当成 glob 命中了目录**自己** ⇒ `Cannot find module '.../ai/test'` ⇒ **一条测试都没跑就红**（目录搜索是 Node 26 才有的行为 · nodejs/node#64637）⇒ ⇒ 一律给**文件 glob**（`node --test ai/test/*.test.mjs`）⇒ 仓根的 `npm run test:ai` 已按这个口径改过。
- ⚠️ **「glob 写错 ⇒ 0 条测试却 exit 0」**是最阴的坑 ⇒ ⇒ CI 里额外加了一步「数一遍测试文件数」⇒ 别把那个检查删了。
- ⚠️ **`ai/` 的单测只能在 Windows 上跑**（`DSH_HOME` 默认 `D:/dsh-ai-home` ⇒ Linux 上 `isAbsolute` 为 false ⇒ `config.mjs` 抛错）⇒ ⇒ CI job 用 `windows-latest`（与 `ci.yml` 的 build 矩阵一致）。
