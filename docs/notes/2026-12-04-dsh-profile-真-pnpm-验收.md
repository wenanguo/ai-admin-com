# dsh profile 的真 pnpm 端到端验收（2026-12-04）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue **#261** · PR **#263**（已合并 · squash · merge commit `af7d935`）
- **一句话**：#255 给 `ensureDispatchProfile()` 加的「插件路径搬家 ⇒ 自愈」**只靠单测里的假 pnpm**验证
  ⇒ ⇒ 把 PM 那次**一次性**的真 pnpm 手工验证变成**入库的、可重复的**验收脚本
  （首次安装 · 路径搬家自愈 · 幂等）⇒ **顺带逮到一个真 bug**（见「决策记录」第 1 条）。

## 状态

**已完成** —— PR #263 已合并（squash · merge commit `af7d935`）· issue #261 已自动关闭
· PR 的 CI 20 项全绿 · **合并当次 main 的 push 就把独立 workflow dispatch 出去了**（run 47227651598）
⇒ **那条真 pnpm 验收在 CI 上 25 项全过**（runner 上是 pnpm 11.22.0）。

## 已完成

| 提交（PR #263 内） | 做了什么 |
| ---- | -------- |
| `335e97f` | **修 bug**：`lib/dsh-dispatch.cjs` 的 `lockFileHasMissingDir()` ⇒ 抓到的 `file:` 目标**先去掉 peer 依赖后缀**再判存在性（`stripPeerSuffix()`）⇒ 补一条回归单测（**既有测试一条没删**） |
| `04c8185` | **新脚本** `scripts/e2e/dsh-profile-real-pnpm.cjs`（三个场景 + 负控制）⇒ 根 `package.json` 加 `e2e:dsh-profile` |
| `e7af49c` | **CI 落点**：独立 workflow `.github/workflows/dsh-profile-real-pnpm.yml` + `ci.yml` 里**新增** 1 个 job（只在 push→main 时 dispatch） |
| `261ed08` | **文档**：`scripts/e2e/README.md` 补这条脚本的说明 + 本交接文档 |
| `1b74066` | 场景 ② 崩了也要清掉临时目录 |

**下一步（具体到文件与命令）**：

```
1. ✅ PR #263 已合并（squash · merge commit af7d935）· issue #261 已自动关闭 · 远端分支已删
2. ✅ 合并当次 main 的 push ⇒ `ci.yml` 那个 job **成功 dispatch** 出独立 workflow
   （run 47227651598 ⇒ 真 pnpm 验收 25 项全过）
   ⇒ ⚠️ **注意**：issue 里担心的「首次合入 dispatch 会失败一次」**没有发生**
   ⇒ 原因：workflow 文件与这次合并**在同一个 push 里**进了 main ⇒ dispatch 时它已经存在
3. ⏭ 队列里若还有 ready 的活 ⇒ 按 `.pi/prompts/dev.md` §⑨ 领下一条
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **场景 ② 的旧现场用「真 pnpm 造」，不手搓 lockfile** | 手搓的 lockfile 与 pnpm 自己写的**格式不一样** ⇒ pnpm 可能直接「Ignoring broken lockfile」把它忽略掉 ⇒ 那样就**复现不出 #255** ⇒ 场景变成假的 ⇒ **不许**为了好跑而放松断言 | 场景是假的 ⇒ 脚本绿了但什么也没证明 ⇒ 比没有脚本更糟 |
| **场景 ② 加一条「负控制」**（真 pnpm 在旧现场里**真的 ENOENT**） | 断言「自愈成功」有个前提：**旧现场真的会卡死 pnpm** ⇒ 不证明这个前提，自愈那条断言就可能只是「pnpm 本来就能跑」 | 自愈那条断言可能是假绿 ⇒ 真出事时才发现 |
| **场景 ③ 断言「`installedAt` 没变」+「目录 mtime 没变」**（issue 只要求 fingerprint + 内容没变） | issue 给的两个判据**测不出重装**：重装后 fingerprint 与内容都一样 ⇒ **假绿** ⇒ 「不重装」这条要求形同虚设 | 脚本说「不重装」而其实每次都重装 ⇒ 派活每次都联网重装插件（慢；离线机器上直接失败） |
| **真 pnpm 的 lockfile 里 `file:` 路径带「peer 依赖后缀」⇒ 不算「旧痕迹」**（本单修的真 bug） | pnpm 的 `version:` 字段是 `file:<路径>(@peer@ver)(…)` ⇒ 括号里是**版本修饰**不是路径 ⇒ 整串当路径去 `existsSync` ⇒ 「不存在」⇒ **每次都误判成有旧痕迹** ⇒ 每次派活都清 lockfile + 重装 ⇒ 「内容没变就不重装」（issue #158）**对真 pnpm 永远是假的** | 不修 ⇒ 派活每次都重装插件（要联网、要时间）⇒ 离线机器上派活直接失败；且 issue #158 的优化形同虚设 |
| **这条验收**不做成必过检查**（只挂 main 兜底） | 插件依赖是 **rc 包** ⇒ 真 pnpm 要联网 ⇒ 网络波动 = flaky；rc 包还可能从 registry 消失 ⇒ 某天突然红 ⇒ 而那跟代码对错无关 ⇒ 必过 ⇒ 大家开始 skip 掉它 | 变成必过 ⇒ 一次网络抖动就卡住所有 PR ⇒ 大家把它 skip 掉 ⇒ 白做 |
| **不靠 `schedule`，靠 main 的 CI 去 dispatch**（照抄 `frontend-flaky-nightly`） | 本仓**实测**（2026-12-01）`schedule` **不发车**（探针每 5 分钟 ⇒ 等 16 分钟 ⇒ 0 个 run；cron 过了 61 分钟也没触发）⇒ `schedule` 保留但**不能指望它** | 只写 `schedule` ⇒ 那条验收**实际上从来没跑过** ⇒ 又是「靠记忆的验收」 |
| **「首次合入 dispatch 会失败一次」这个预期**没发生 | workflow 文件与这次合并**在同一个 push 里**进了 main ⇒ dispatch 时它已经存在 ⇒ **一次就发车成功** | 无（⇒ 说明「dispatch 失败」的真正条件是「workflow 还没进 main」，不是「刚合入」） |
| **脚本把 pnpm 版本打进输出** | pnpm 版本变化 ⇒ 行为变化 ⇒ 出问题时一眼看出是哪一版 | 不知道是哪版 pnpm ⇒ 复现不了 |
| **断言依赖个数时**从清单里读**（不写死 18） | issue 正文说「18 个 `@deepseek-ai/*` 依赖」，而 `dsh-plugin/package.json` 里实际是 **17 个** ⇒ 写死个数就会有一边永远对不上 | 写死 ⇒ 清单一改脚本就红 ⇒ 大家去改脚本 ⇒ 断言失去意义 |
| **改 `lib/dsh-dispatch.cjs`（issue 的文件清单之外）** | 场景 ③ 的验收标准就是「**不重装**」⇒ 不修这个 bug，**这条验收永远红** ⇒ 交付物本身不成立 ⇒ ⇒ 这不是「顺手改」，是**本单必须** ⇒ 已在 PR 正文里单列一节说明 | 不修 ⇒ 要么脚本红着交付，要么把断言放松成假绿 ⇒ 两个都不行 |

## 怎么验

```bash
# ① 真 pnpm 端到端验收（**要联网 + 要装 pnpm**；本机 pnpm 11.22.0 ⇒ 25 项全过）
npm run e2e:dsh-profile

# ② agent 脚本全套单测（含新加的「peer 后缀」回归用例）
node --test scripts/agent/*.test.cjs scripts/agent/lib/*.test.cjs

# ③ 静态守卫（pi 拔干净 / provider 归位 / 开发资产 / 自愈与报错）
node scripts/e2e/dispatch-dsh.static.cjs

# ④ workflow 结构守卫（新增的 workflow 也要过）
node scripts/e2e/workflow-schema.static.cjs

# ⑤ Node 版本基线（新增的 workflow 里的 setup-node 也要指向 24）
node scripts/e2e/node-version.static.cjs
```

## 坑与提醒

- ⚠️ **`docs/pm/log.md` 没动**（PM 的账本 ⇒ 按规矩不许碰）⇒ **PM 自己补这次的账**。
- ⚠️ **本单只碰 5 个文件 + 1 个交接文档**：`scripts/e2e/dsh-profile-real-pnpm.cjs`（新）·
  `.github/workflows/dsh-profile-real-pnpm.yml`（新）· `.github/workflows/ci.yml`（**只加** 1 个 job）·
  `package.json`（**只加** 1 条 script）· `scripts/e2e/README.md` ·
  ＋ `scripts/agent/lib/dsh-dispatch.cjs`（**修 bug**）· `scripts/agent/dsh-dispatch.test.cjs`（**加** 1 条单测）
  ⇒ 没碰 `scripts/agent/dsh-plugin/`（内容与依赖版本一字未改）· 没碰 `frontend/` · 没碰 `dsh/`。
- ⚠️ **`ci.yml` 里既有的必过 job 一个字没动**（`body-check` / `tsc` / `lint` / `e2e` / `build`）
  ⇒ 新 job 有 `if: github.event_name == 'push' && github.ref == 'refs/heads/main'` ⇒ **PR 路径零影响**。
- ⚠️ **新增的 job 不 checkout** ⇒ 必须覆盖 workflow 级的 `working-directory: frontend`
  （否则 bash 的工作目录不存在 ⇒ 报「No such file or directory」）⇒ 与 `frontend-flaky-nightly` 同一个坑。
- ⚠️ **`gh workflow run` 必须带 `-R`**（不 checkout ⇒ `gh` 判断不出是哪个仓 ⇒ exit 1）。
- ⚠️ **合并当次就 dispatch 成功了**（run 47227651598）⇒ 「刚合入时 dispatch 会失败一次」**没发生**
  ⇒ 真正的原因是「workflow 还不存在于 main」⇒ 而它与这次合并**在同一个 push 里**进了 main。
- ⚠️ **CI 上那条验收跑的是真 pnpm 11.22.0**（workflow 里 `npm i -g pnpm@11.22.0` 钉死）
  ⇒ 与本机验收同一版 ⇒ 出问题好复现。
- ⚠️ **pnpm 在 Windows 上只能经 shell 起**（`.cmd` + `PATHEXT`）⇒ 脚本与派活器的做法一致。
- ⚠️ **真 pnpm 的 lockfile 里 `file:` 路径有两处**：`specifier:`（绝对）与 `version:`（**带 peer 后缀**）
  ⇒ 解析时**必须**去后缀 ⇒ 否则「有旧痕迹」的判据永远是假的。
- ⚠️ **脚本每次用临时目录**（`os.tmpdir()`）⇒ 可重复跑、不污染真 profile；跑完会删。
- ⚠️ **场景 ② 要装两次**（旧路径一次 + 自愈一次）⇒ 真 pnpm 首次要下载 rc 包 ⇒ 慢（估 1~3 分钟）。
