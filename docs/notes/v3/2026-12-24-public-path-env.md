# 子路径部署：`PUBLIC_PATH` 环境变量化（issue #589）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #589 · PR （本单）
- **一句话**：产物部署到 nginx **子路径**（当时是 `/web2/`）下时 JS/CSS 加载失败 ⇒ 根因是 `PUBLIC_PATH` **写死 `'/'`** ⇒ ⇒ 改成**构建时用环境变量 `PUBLIC_PATH` 指定**（默认仍是 `/`）⇒ 并同步 umi 的 `base`、修掉 `headScripts` 在 Windows 上拼出反斜杠的 bug。

## 状态

**已完成**（分支 `feat/589-public-path-env`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `ae7e7e9a` | **新增** `frontend/src/utils/publicPath.ts`：`normalizePublicPath(value?)` —— **纯函数**（切 `/` · 去空段 · 首尾补 `/`）⇒ `'web2'` / `'/web2'` / `'/web2/'` **都等价**于 `'/web2/'` ⇒ 空值 ⇒ `'/'`。⛔ **不用 `path.join`**（Windows 上拼出 `\`）。 |
| `ae7e7e9a` | `frontend/config/config.ts`：`PUBLIC_PATH` ⇒ `normalizePublicPath(process.env.PUBLIC_PATH)`；**新增 `base: PUBLIC_PATH`**（与 `publicPath` **同一个变量** ⇒ 不会漂移）⇒ `headScripts` ⇒ `` `${PUBLIC_PATH}scripts/loading.js` ``（**不再 `join`**）。 |
| `ae7e7e9a` | **新增** `frontend/src/utils/publicPath.test.ts`：5 条（默认根路径 · 三种写法等价 · 多级 · 首尾都带 `/` · **结果里没有反斜杠**）。 |
| `ae7e7e9a` | **新增** `scripts/e2e/public-path-env.static.cjs`（13 项）：① 从环境变量读 + 不再写死 + 规范化来自同一模块 ② 规范化口径（不许 `path.join` · 空值 ⇒ `/` · 去空段 · 首尾 `/`）③ `base` 与 `publicPath` 同一个值 ④ `headScripts` 手动拼 URL。 |
| `ae7e7e9a` | `frontend/README.md`：新增「部署到**子路径**（`PUBLIC_PATH`）」一节（构建命令 · nginx 对应写法 · **Windows Git Bash 的坑**）。 |

**下一步**：无（本单做完；合并与关 issue 由协调者做）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **规范化逻辑放在 `src/utils/publicPath.ts`（纯 TS）**，config 与单测都 import 它 | config.ts 是**构建期**跑的 ⇒ 放 `src/` 里能被 **vitest** 直接测（vitest 只收 `src/**`）⇒ ⇒ 行为口径有**单测**钉着 | 写在 config.ts 里 ⇒ 只有源码断言、**没有行为测试** ⇒ 规范化写错了没人知道 |
| **`base` 与 `publicPath` 用**同一个变量** | 子路径下路由 basename 必须匹配 ⇒ 且**不许各写各的**（免得漂移） | 两个变量各写各的 ⇒ 改了一个忘了另一个 ⇒ 路由挂 |
| **`headScripts` 手动拼 `${PUBLIC_PATH}scripts/loading.js`** | `PUBLIC_PATH` **一定以 `/` 结尾** ⇒ 直接拼就行；⛔ `path.join` 在 Windows 上拼出 `\` ⇒ 产物 `index.html` 里实测是 `<script async src="\scripts\loading.js">` ⇒ **反斜杠路径浏览器按 URL 解析就是错的** | 继续用 `join` ⇒ Windows 构建的产物**永远**加载不到那个脚本 |
| **不传 `PUBLIC_PATH` 就是 `'/'`** ⇒ Docker / nginx 的 `location /` **一个字不用改** | issue 验收要求「不改默认行为」⇒ ⇒ 根路径部署零影响 | 改了默认值 ⇒ 现有部署全崩 |
| **`normalizePublicPath` 只做「字符串切分」**，不做路径语义 | 子路径就是**一段或多段前缀** ⇒ 不需要 `path.resolve` 之类 ⇒ 也就**不会**引入平台差异 | 引入 `path` 模块 ⇒ 又把 Windows 的 `\` 带回来 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/dev-589

# ① 单测（规范化）
cd frontend && npx vitest run src/utils

# ② 静态守卫（40 个，含新增那条）
cd .. && npm run e2e:static

# ③ ⭐ 真构建冒烟（子路径）
cd frontend
cmd //c "set PUBLIC_PATH=/web2/ && npm run build"
grep -o 'src="[^"]*"' dist/index.html | head -3      # ⇒ /web2/...
grep -o 'href="[^"]*"' dist/index.html | head -2     # ⇒ /web2/...css
grep -o 'src="[^"]*loading.js"' dist/index.html     # ⇒ /web2/scripts/loading.js（**没有反斜杠**）

# ④ 默认行为不变（不传变量）
npm run build && grep -o 'src="[^"]*"' dist/index.html | head -3   # ⇒ /scripts/loading.js …
```

## 坑与提醒

- ⚠️ **Windows 的 Git Bash / MSYS 会把 `PUBLIC_PATH=/web2/` 变成 `C:/Program Files/Git/web2/`**（MSYS 把以 `/` 开头的值当路径转换）⇒ ⇒ **Git Bash 里要 `MSYS_NO_PATHCONV=1 PUBLIC_PATH=/web2/ npm run build`** 或用 `cmd //c "set PUBLIC_PATH=/web2/ && npm run build"`（README 里已写）。
- ⚠️ **工作区里 `npm run build` 会失败**（1063 个 `Module not found`）：工作区的 `frontend/node_modules` 是**指向主 checkout 的 junction** ⇒ **utoopack 解析不过** ⇒ ⇒ 构建冒烟要在**主 checkout** 里做（签出本分支的文件 → build → 拷 `dist` 回工作区 → 跑 e2e）。
- ⚠️ **构建完要把主 checkout 恢复干净**：用 `git checkout <分支> -- <路径>` 签出的文件是**暂存**状态 ⇒ 收尾要 `git restore --staged <路径>`，**新增**的文件还得**手动删**（`git checkout main -- …` **不会**删未跟踪的新文件）。
- ⚠️ **守卫做过了「反向验证」**：把 `PUBLIC_PATH` 改回写死 `'/'` ⇒ 守卫**红 3 项** ⇒ 改回来 ⇒ 又绿（13 项）。
- 📌 **范围外的发现**：`frontend/dist2/` 与 `autom.tmp.json` 是**主 checkout 里早就有的未跟踪文件**（不是本单产生的）⇒ 别提交它们。
