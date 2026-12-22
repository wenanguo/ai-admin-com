# dsh 对话服务：`ai/` 独立包（2026-12-22）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #483 · PR #487
- **一句话**：新目录 `ai/` 能**独立**装依赖、独立启动 ⇒ 起一个**真的 dsh 运行时** ⇒ 用 HTTP **真调模型**完成一次对话（最小契约：`POST /chat` + `GET /health`）。

## 状态

**已完成**（实现 + 41 条单测 + 端到端真调模型全绿；**PR 只开不合并** ⇒ 等 PM 合并）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `（本单）` | `ai/` 独立包：`package.json`（精确版本）· `package-lock.json` · `dsh-versions.lock.json`（版本锁唯一出处）· `README.md`（跑法 / 契约 / 纪律） |
| `（本单）` | `ai/profiles/provider.patch.yml`（**改**已有条目 `llm-pi-ai`）· `provider.insert.patch.yml`（**加**新条目的 `insert:` 兜底） |
| `（本单）` | `ai/src/`：`config.mjs`（端口 / `DSH_HOME` 纪律 · 违反就抛错）· `credentials.mjs`（只从环境变量读）· `dsh-bin.mjs`（定位 dsh 二进制）· `bootstrap.mjs`（**profile 自举 · 幂等 · 失败可读**）· `chat.mjs`（真调模型）· `home-guard.mjs`（「没碰主人 dsh home」的快照守门人）· `server.mjs`（HTTP 契约）· `start.mjs`（启动入口） |
| `（本单）` | `ai/scripts/dev-route.mjs`（开发期：**运行时**从 pi 的 models.json 取 provider 路由 ⇒ 只进环境变量） |
| `（本单）` | `ai/test/`（41 条单测）· `scripts/e2e/ai-chat-service.cjs`（端到端：真调模型 + **快照零变化**断言）· `scripts/e2e/ai-versions-lock.static.cjs` · `scripts/e2e/ai-no-secrets.static.cjs` |

**下一步**：等 PM 合并（**本 PR 不由开发 agent 合并**）⇒ 下一条是 **#484**（前端经 `/ai-api/` 代理打这个服务）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **`DSH_HOME` 显式指向 `D:/dsh-ai-home`，并且**拒绝** `~/.dsh` 与派活链路的 home** | 主人的 `~/.dsh` 里有**真凭据**（`openai-gateway/api-key`）⇒ **只读也算碰**；dsh 默认 home 就是它 ⇒ 不显式设就会污染 | 把主人 dsh home 的 profile / 会话 / 缓存搅乱 ⇒ 难查 |
| **自举分三步（建 profile ⇒ `pnpm add` ⇒ **校验可解析**）** | profile 是**独立 pnpm 工程** ⇒ 插件没进 profile ⇒ loader 解析不到 ⇒ **静默不加载**（不报错！）⇒ 只「装」不「验」等于没装 | 模型路由悄悄不生效 ⇒ 表现为「模型不回答」，极难定位 |
| **幂等看 profile 的 `package.json` 依赖**（包名 + 精确版本对上就跳过） | 第二次启动**不重复** `pnpm add`、**不重复**建 profile ⇒ 启动快、离线也能起 | 每次启动都重装 ⇒ 慢、还可能撞 pnpm 的供应链策略 |
| **patch 语法**：`--dump-config` **探测**后自动选 `- id:` 还是 `- insert:` | 写成 `- id: 新名字` 会被 loader 拒（`patch: entry "xxx" not found`）⇒ 探测把「坑」变成「自动选对」 | 起不来 ⇒ `patch: entry "llm-pi-ai" not found` |
| **本版**不做鉴权**（有意为之） | 与归档里 AI 服务的旧口径一致 ⇒ 唯一的门是「只绑回环 + 前端代理」⇒ `FORBIDDEN_HOSTS` 拒 `0.0.0.0` / `::` | 一旦绑到全网卡 ⇒ 本机任何进程都能调 ⇒ **等于把模型花费暴露出去** ⇒ 守卫已钉死 |
| **凭据只走环境变量**；开发期用 `dev-route.mjs` **运行时**读 pi 的 models.json | ⛔ 仓里不能有任何 key 字面量 ⇒ 连注释 / 示例 / fixture 都不行 | 凭据入库 ⇒ 安全事故 |
| **`ai/` 用 npm（仓的规矩）**，profile 里的插件用 **pnpm** | 仓的规矩是 npm + `package-lock.json`；但 dsh 的 profile 机制**本身就是 pnpm** ⇒ 两边各按各的来 | 混用会让 profile 装不上插件（静默不加载） |

## 怎么验

> ⚠️ **先装依赖**：`ai/` 是**独立包**（有自己的 `package-lock.json`）⇒ **不在仓根 `npm ci` 的覆盖范围内** ⇒ ⇒ 从**干净 main** 直接跑下面任何一条都会 **`ERR_MODULE_NOT_FOUND`**（找不到 `ai/node_modules` 里的包）⇒ ⇒ **必须先 `cd ai && npm ci`**。

```bash
# ⭐ 先装 ai/ 自己的依赖（独立包 ⇒ 仓根的 npm ci 管不到它）
cd ai && npm ci && cd ..

# 单测（41 条）
# ⚠️ **给文件 glob，不要给目录** ⇒ Node 24 **不认** `node --test ai/test/`
#    （它把目录当成 glob 命中了目录自己 ⇒ `Cannot find module '.../ai/test'`
#    ⇒ **一条测试都没跑就红**）⇒ 目录搜索是 Node 26 才有的行为（nodejs/node#64637）。
#    ⇒ 仓根的 `npm run test:ai` 已按这个口径改成 `node --test ai/test/*.test.mjs`。
node --test ai/test/*.test.mjs

# 端到端（⭐ 真调模型 · 要凭据 · 会先快照 ~/.dsh 与 dispatch home ⇒ 跑完必须零变化）
node scripts/e2e/ai-chat-service.cjs

# 守卫（版本锁 / 凭据不入库）
node scripts/e2e/ai-versions-lock.static.cjs
node scripts/e2e/ai-no-secrets.static.cjs

# 全部 static 守卫
npm run e2e:static
```

⚠️ **`ERR_MODULE_NOT_FOUND` 不是 bug** —— 是「忘了 `cd ai && npm ci`」⇒
   仓根的 `npm ci` 只装**前端**的依赖（`frontend/` 自己一套）⇒ `ai/` 是**另一个包**。

## 坑与提醒

- ⛔ **端口**：实际用的是 **`127.0.0.1:3100`**（`AI_PORT` 可配）⇒ 禁占 `8010 / 8011 / 8001 / 3000 / 3200 / 3400 / 3800 / 3514`（配置里直接抛错）。
- ⛔ **Windows 上 node 不能经 shell 起**（`C:\Program Files\...` 会被 cmd 的空格拆开 ⇒ `'C:\Program' 不是内部或外部命令`）⇒ `bootstrap.mjs` 的执行器**只给 `pnpm` 开 shell**（`.cmd` 只能经 shell）。
- ⚠️ **pnpm 11 的 `ERR_PNPM_IGNORED_BUILDS` 会让 `pnpm add` 非零退出** ⇒ profile 的 `pnpm-workspace.yaml` 里显式 `allowBuilds: … false` + `minimumReleaseAge: 0`（rc 包刚发布 ⇒ 默认会被拦）。
- ⚠️ **dsh 子进程要 `env`** ⇒ sdk-client 的 `env` 选项会**整体替换**父进程环境 ⇒ 必须把 `process.env` 一起带上。
- ⚠️ **`ai/node_modules` 有 817M**（dsh-sdk-client 的传递依赖带进一大套）⇒ ⛔ 别在工作区里复制它 ⇒ **实体目录，不做 junction**。
- ⚠️ **磁盘**：npm cache `D:/npm-cache` · pnpm store `D:/pnpm-store`（C 盘只剩 13G）。
- ⚠️ **前端测试跑不了**（本工作区与主 checkout 都没有 `frontend/node_modules`）⇒ 本单**没动前端一个字节** ⇒ 不是回归。
