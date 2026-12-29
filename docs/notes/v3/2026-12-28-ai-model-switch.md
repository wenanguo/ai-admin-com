# ai/ 服务：模型清单多模型声明 + `AI_MODEL` 自由切（启动即校验）（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #635 · PR #636
- **一句话**：`ai/` 的 provider 路由**只声明了一个模型**（`deepseek-v4-flash`）⇒ 换模型必须改补丁 YAML ⇒ 而网关侧该模型当前 **408 超时** ⇒ **默认模型调不通** ⇒ ⇒ 本单把**模型清单**改成**多模型声明** ⇒ `AI_MODEL` **自由切** ⇒ 选了清单外的模型**启动即拒**（可读错误 + 列出清单）。

## 状态

**已合并**（2026-12-29 合并进 `main`，squash 提交 `ecdef109`；PR #636 · issue #635 已随之关闭）。

⚠️ 合并时踩的两个坑（**下一棒提 PR 前先看**）：

1. **PR 正文缺两栏 ⇒ `body-check` 红了** ⇒ CI 门禁不过 ⇒ PR 卡住。
   ⇒ `.github/PULL_REQUEST_TEMPLATE.md` 的四栏（做了什么 / 怎么验 / 影响面 / **高风险**）**都要有**；
   ⇒ `body-check` 要求**行首独立成行**的 `高风险：…`（写「高风险：无」也算）与正文里的 `Closes #<号>`；
   ⇒ 补正文后 workflow 会自动重跑（`pull_request` 的 `edited` 事件）⇒ 不用重新推代码。
2. **macOS job 被取消（cancelled）⇒ 合并脚本误判「CI 失败」** ⇒
   `scripts/agent/merge-pr.cjs` 按**同名 check 里 `completed_at` 最新的一条**判成败
   ⇒ 同一个 SHA 上「push 事件那次 success」+「PR 事件那次 cancelled」撞名 ⇒ 取到 cancelled。
   ⇒ 修法：`gh run rerun <run-id> --failed`（macOS runner 排队慢，**可能要重试两三次**）。
   ⇒ ⚠️ **别把 cancelled 当真失败去改代码** —— 那不是代码问题。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| （本单） | `ai/profiles/provider.patch.yml` + `ai/profiles/provider.insert.patch.yml`：**声明 7 个模型**（网关目录全量）⇒ 清单仍是**声明式 YAML**（唯一出处） |
| （本单） | `ai/src/models.mjs`（新）：**解析**补丁里的 `models:` 段（`id` / `contextWindow` / `maxTokens`）+ **校验** `AI_MODEL` 在清单里 ⇒ 不在 ⇒ **启动即失败** |
| （本单） | `ai/src/config.mjs`：**缺省模型** `deepseek-v4-flash` → `deepseek-v4.1-flash`（实测 200 的那个） |
| （本单） | `ai/src/start.mjs`：选完补丁 ⇒ **校验模型 + 打印清单与当前模型** ⇒ 不在清单 ⇒ 拒启动 |
| （本单） | `ai/scripts/dev-route.mjs`：选模型 = **网关目录 ∩ provider 清单** ⇒ 优先缺省 ⇒ 再退到交集第一个 ⇒ 启动日志打出「清单 / 网关目录 / 选用」 |
| （本单） | `ai/src/chat.mjs`：模型没回话时的报错加上「网关超时 ⇒ 换个模型」的提示 |
| （本单） | `ai/README.md`：环境变量表 + 新增 **§4.1「模型清单与切换」** + **§7.1「换模型验一把」** + §9「不做」栏口径更新 |
| （本单） | `ai/test/models.test.mjs`（新 · 9 条）+ `ai/test/config.test.mjs`（缺省模型 + `AI_MODEL` 可配） |

**下一步（具体到文件与命令）**：

```
① 网关上新模型 ⇒ 在**两份**补丁的 models: 里各加一条 `- id: <id>`（单测钉住两份一致 ⇒ 只加一份会红）
② 想要「运行期」切模型（接口 / UI 里改）⇒ 仍是 #499 的 B25 / B26（排 v3.4）
③ 想让清单能被网关目录自动带出来 ⇒ 需要「生成补丁」（会让 YAML 不再是唯一出处）⇒ 未做，别顺手改
```

---

## 一、起因（⭐ 实测，不是推测）

网关（provider `ppu`）目录里有 **7 个**模型；**逐个直连测**（2026-12-28）：

| 模型 | 直连网关 |
| ---- | -------- |
| `deepseek-v4-flash` | **408**（`request timeout` / `request context timeout`，3/3） |
| `deepseek-v4.1-flash` | 200 ✅ |
| `DeepSeek-V4.1-Flash-1017` | 200 ✅ |
| `deepseek-v4.1-flash-170hx` | 200 ✅ |
| `glm-5.2` | 200 ✅ |
| `glm-5.3` | 200 ✅ |
| `qwen3.5-397b` | 200 ✅ |

⇒ 但 `ai/profiles/provider.patch.yml` 的 `models:` **只声明了 `deepseek-v4-flash`** ⇒

- 即便 `AI_MODEL=deepseek-v4.1-flash`，pi-ai 也会抛
  `pi-ai provider "ppu" has no configured model "deepseek-v4.1-flash"`（**实测**）
  ⇒ 因为 **pi-ai 只认 provider 配置里声明过的模型**；
- ⇒ **换模型 = 改文件** ⇒ 不可用；
- ⇒ **缺省模型当前 100% 调不通**（`deepseek-v4-flash` 408）⇒ `ai/` 的 `/chat` 等于瘫着。

## 二、HTTP 契约（**一个字没改**）

`GET /health` · `POST /chat` · `POST /chat/structured` ⇒ 契约、错误码、前端用法全部不变
⇒ ⛔ 前端零改动 · ⛔ `scripts/e2e/ai-*.static.cjs` 全绿。

## 三、模型清单怎么工作（issue #635）

| 想做什么 | 怎么做 |
| -------- | ------ |
| **切模型** | `AI_MODEL=<清单里的 id>`（例：`AI_MODEL=glm-5.2`）⇒ 不用改代码、不用改文件 |
| **加一个网关上刚出现的模型** | 在**两份**补丁的 `models:` 里各加一条 `- id: <id>` |
| **用清单外的模型** | ⛔ **启动即失败**（列出清单 + 告诉人去哪儿加） |

⭐ **清单的唯一出处仍是 YAML**（`ai/profiles/provider.patch.yml`）⇒ 保持「声明式 ⇒ 可评审」
⇒ `ai/src/models.mjs` **只读它**（不写、不生成）⇒ **不会**出现第二份事实源。

### 3.1 校验为什么放在**启动时**

原来选到清单外的模型 ⇒ 错误出在**模型调用时**（要等几秒、长得像「模型不回答」）⇒ 难定位。
⇒ 现在 `start.mjs` 在**起服务之前**解析清单并校验 ⇒ 不在 ⇒ **直接拒启动**：

```
✗ 启动失败：AI_MODEL="no-such-model" 不在 provider 路由的模型清单里（清单：deepseek-v4.1-flash / deepseek-v4-flash / …）
修法：① 换 AI_MODEL=<清单里的某一个>；② 在 …\ai\profiles\provider.patch.yml 的 models: 里加一条（id: no-such-model）
```

### 3.2 `dev-route.mjs` 的选模型口径

开发期脚本从 pi 的 `models.json` 拿网关目录 ⇒ ⇒ 选模型 = **网关目录 ∩ provider 清单**
（两边都有 ⇒ 才真能调通）⇒ 优先**缺省模型** ⇒ 再退到「交集里的第一个」⇒ 一个都没有 ⇒ **不设**
⇒ 让 `start.mjs` 抛可读错误（**不在这儿猜**）⇒ 启动日志打出三行：

```
▶ 模型清单：deepseek-v4.1-flash / deepseek-v4-flash / …
▶ 网关目录：deepseek-v4-flash / deepseek-v4.1-flash / …
▶ 选用：deepseek-v4.1-flash
```

## 四、决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **清单留在补丁 YAML**（不搬到 JS 常量、不生成补丁） | 清单要**声明式、可评审、可 diff** ⇒ 这是 provider 路由的既定口径 | 清单搬到代码里 ⇒ YAML 不再是唯一出处 ⇒ 两份事实源 ⇒ 漂 |
| **`ai/src/models.mjs` 只读不写** | 解析器是**读者**，不是**作者** ⇒ 单一事实源不被动摇 | 解析器顺手生成补丁 ⇒ 仓里的 YAML 变成摆设 ⇒ 评审看不到真实路由 |
| **两份补丁（modify / insert）都要有清单** | profile 里有没有 `llm-pi-ai` 条目 ⇒ 自举时自动选 ⇒ 两种模式都得能用 | 只改一份 ⇒ 走了另一条分支的机器上模型清单为空 ⇒ 启动即拒（而且很难想到是另一份文件） |
| **用单测钉住两份清单逐条一致**（不是靠人眼） | 本仓一贯做法（守卫要有牙）⇒ 只加一份 ⇒ 单测红 | 漂了没人知道 ⇒ 换机器就炸 |
| **校验放在**启动时**（不是调用时） | 错误要**早**、要**可读**、要**带清单** ⇒ 启动日志里就能看见 | 启动不校验 ⇒ 用户等几秒拿到一句「模型没有回答」⇒ 排查成本极高 |
| **缺省模型改成 `deepseek-v4.1-flash`** | 缺省模型必须**当前能用**（实测 408 ⇒ 100% 失败） | 缺省指向一个挂掉的模型 ⇒ `ai/` 看起来整个瘫了 ⇒ 但代码没错 |
| **`contextWindow` / `maxTokens` 统一 131072 / 8192** | 那是**我们声明的预算上限**（用于 token 预算）⇒ 不是厂商标称值 ⇒ 没有权威来源就别假装有 | 照抄厂商标称值 ⇒ 猜错 ⇒ 静默截断 ⇒ 症状难查 |
| **没做「运行期」切模型** | 那是后端活（#499 的 B25 / B26 ⇒ v3.4）⇒ 本仓这一条只做**启动期**切 | 顺手做了 ⇒ 要改 HTTP 契约 ⇒ 前端跟着改 ⇒ 范围外 |
| **没做「清单自动从网关目录生成」** | 那会让 YAML 不再是唯一出处 ⇒ 要么改口径，要么动大结构 ⇒ 本单只填缺口 | 网关上新模型还要改文件 ⇒ 但改一行、可评审 ⇒ 可接受 |

## 五、怎么验

```bash
# ① 单测（ai/ 全量）
npm run test:ai
#   ⇒ tests 113 · pass 113 · fail 0（其中新增 9 条在 ai/test/models.test.mjs）

# ② 静态守卫
npm run e2e:static

# ③ 真跑（⭐ 要凭据）
node ai/scripts/dev-route.mjs
#   ⇒ 打印「模型清单 / 网关目录 / 选用」
curl -s http://127.0.0.1:3100/health
#   ⇒ {"ok":true,…,"model":"deepseek-v4.1-flash","provider":"ppu"}
curl -s -X POST http://127.0.0.1:3100/chat -H 'Content-Type: application/json' \
  -d '{"message":"用一句话回答：1+1 等于几？"}'
#   ⇒ {"ok":true,"reply":"1+1 等于 2。",…}

# ④ 切另一个模型（清单里的）
AI_MODEL=glm-5.2 node ai/scripts/dev-route.mjs
#   ⇒ /health 报 model=glm-5.2 ⇒ /chat 真调通（实测 15.7s）

# ⑤ 清单外的模型 ⇒ 启动即拒
AI_MODEL=no-such-model node ai/scripts/dev-route.mjs
#   ⇒ ✗ 启动失败：AI_MODEL="no-such-model" 不在 provider 路由的模型清单里（清单：…）
```

## 六、坑与提醒

- ⛔ **`ai/` 是独立包** ⇒ 跑任何一条前先 `cd ai && npm ci`；
- ⛔ **Node 24 不认 `node --test ai/test/`** ⇒ 给**文件 glob**（`ai/test/*.test.mjs`）⇒ 仓根 `npm run test:ai` 已按这个口径；
- ⚠️ **网关侧的 `deepseek-v4-flash` 当前 408** ⇒ 它**仍留在清单里**（网关目录里有 ⇒ 万一恢复就能直接用）⇒ 但**别把它当缺省**；
- ⚠️ **网关目录会变** ⇒ `dev-route.mjs` 用「交集」选模型 ⇒ 网关删了某个模型 ⇒ 交集自动少一个 ⇒ 不会选到调不通的；
- ⚠️ **`AI_MODEL` 是启动期生效** ⇒ 改了要**重启** `ai/`（前端不受影响 ⇒ 前端拿到的 `/health` 里的 `model` 会变）；
- ⛔ **本单没改 HTTP 契约** ⇒ 前端零改动 ⇒ 前端测试不用重跑；
- ⛔ **别 `git add .`** ⇒ 提交前逐条核 `git status --porcelain`。

## 七、范围外的发现

- 📌 **PRD §7.6 的错误码是大写**（`LLM_UNAVAILABLE`）⇒ 本仓是**小写**（`llm_unavailable`）⇒ **大小写口径不一致**
  ⇒ （沿用 #521 那条的记录 ⇒ **仍需需求人员拍板**）⇒ 本单不动它。
- 📌 **模型清单里有 7 个 id，其中 3 个（`DeepSeek-V4.1-Flash-1017` / `deepseek-v4.1-flash-170hx` / `glm-5.3`）本轮没逐一验过
  完整能力**（只验过 200 + 有回复）⇒ 若要正式用 ⇒ 建议各跑一次 `/chat` 与 `/chat/structured`。
- 📌 **`ai/` 仍无鉴权**（只绑回环 + 前端代理）⇒ 独立部署 / 上公网前必须补（沿用 #483 的口径 ⇒ 未变）。
