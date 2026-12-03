# dsh profile 自愈（2026-12-03）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue **#255** · PR 见「状态」
- **一句话**：插件**搬过家**（`backend/ai/dsh-plugin/` → `scripts/agent/dsh-plugin/`）后，
  旧 profile 里残留的「指向已不存在目录」的依赖与 lockfile 会让 pnpm **ENOENT** ⇒ 派活卡死；
  ⇒ 现在**自愈**（清旧痕迹再装新路径），且**报错分两种**（pnpm 不可用 / pnpm 跑了但失败）。

## 状态

**代码已做完 · 测试全绿 · PR 待开**（本单**不碰** `docs/pm/log.md`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| （本提交） | **F1 自愈**：`lib/dsh-dispatch.cjs` 加 `inspectPluginTraces()` + `healStalePluginTraces()` ⇒ manifest 的旧依赖 ≠ 当前 `file:<pluginPath>`（或 lockfile 里指向已不存在目录）⇒ 清掉旧依赖 / 旧 lockfile / 旧拷贝 / 旧状态 ⇒ 再 `pnpm add` 新路径 |
| | **F2 报错分两种**：`probePnpm()` 先探 `pnpm --version` ⇒ ① 不可用 ⇒ 报「pnpm 不可用 + 怎么装」；② 跑了但失败 ⇒ 报 **stderr 首行 + 期望的 spec + profile 里已装的旧 spec + 「插件搬过家」**（旧实现只包一句「需要 pnpm」⇒ 真因被埋） |
| | **F3 回归测试**：`dsh-dispatch.test.cjs` 补三条（搬过家能自愈 / pnpm 不可用 / pnpm 跑了但失败）⇒ 假 pnpm 现在**模仿真 pnpm**：lockfile 或 manifest 里记着已不存在目录的 `file:` 依赖就 ENOENT |
| | **静态守卫**：`scripts/e2e/dispatch-dsh.static.cjs` 加第 ⑧ 条 ⇒ 钉住「不许再包成『需要 pnpm』」+「必须清旧 lockfile」 |

**下一步（具体到文件与命令）**：

```
1. 提 PR（base=main，head=agent/pm-dev-255）⇒ 正文带 Closes #255
2. CI 绿 ⇒ node scripts/agent/merge-pr.cjs <PR号> --yes
3. 合并后：issue 随 Closes 自动关闭；删分支（本地 + 远端）
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **自愈 = 清掉我们自己的痕迹**（manifest 的旧依赖 / `pnpm-lock.yaml` / `node_modules` 里那份拷贝 / 状态文件），**不重建整个 profile 目录** | profile 目录里还有 dsh 自己管的东西 ⇒ 整目录删掉等于改 dsh 的 profile 语义（issue 明说「不许改 dsh 自身的 profile 语义」） | 删整个目录 ⇒ 可能连带删掉 dsh 的配置 ⇒ 换一种方式坏 |
| **lockfile 直接删掉**（不改成 YAML 补丁） | ① pnpm 的 lockfile 里 `file:` 依赖的路径**可能是相对形式**（`file:../../..`）⇒ 字符串替换不可靠；② profile 的依赖**只有我们这一个插件** ⇒ lockfile 本来就是一次性的解析缓存 | 删了 lockfile ⇒ pnpm 要重新解析插件的依赖（要联网）⇒ 离线机器上自愈会失败（但报错会写清楚） |
| **先探 `pnpm --version`，探不到就报错、且不动旧痕迹** | 报错分类要**确定**（不能靠猜 pnpm 的报错文案）⇒ 「没装 pnpm」与「pnpm 跑了但失败」是两回事（issue · F2） | 不探 ⇒ pnpm 跑失败也被说成「需要 pnpm」⇒ **误导**（这正是 issue 要修的毛病） |
| **假 pnpm 升级成「会 ENOENT」** | 原来的假 pnpm 只会无脑拷贝 ⇒ **测不出**「lockfile 指着旧目录」这个真 bug ⇒ 回归测试必须能复现真 pnpm 的行为 | 假 pnpm 太乖 ⇒ 回归测试是假绿 ⇒ 搬家这个坑还会再踩一次 |
| **静态守卫只查两件事**（不许出现「失败（需要 pnpm）」那句话 + 必须提到 `pnpm-lock.yaml`） | 查源码文本 ⇒ 简单、零依赖、任何机器都能跑；查太多反而脆 | 守卫太脆 ⇒ 以后重构文案就红 ⇒ 大家会直接删守卫 |

## 怎么验

```bash
# ① 派活器的单测（含三条新回归用例）
node --test scripts/agent/dsh-dispatch.test.cjs

# ② agent 脚本全套
node --test scripts/agent/*.test.cjs scripts/agent/lib/*.test.cjs

# ③ 静态守卫（pi 拔干净 + provider 归位 + 开发资产 + 本单的自愈/报错）
node scripts/e2e/dispatch-dsh.static.cjs

# ④ 真机复现（把 profile 弄成「旧路径」的样子 ⇒ 再派活 ⇒ 不该再卡死）
#    造旧 profile：把 .scratch/dispatch/dsh-home/profiles/dispatch/package.json 的
#      dependencies['@ai-admin/dsh-plugin'] 改成 file:<一个不存在的目录>
#    然后：node scripts/agent/dispatch.cjs --issue <号> ⇒ 应当自愈成功
```

## 坑与提醒

- ⚠️ **`docs/pm/log.md` 没动**（PM 的账本 ⇒ 按规矩不许碰）⇒ **PM 自己补这次的账**。
- ⚠️ **本单只碰 3 个文件**：`scripts/agent/lib/dsh-dispatch.cjs` ·
  `scripts/agent/dsh-dispatch.test.cjs` · `scripts/e2e/dispatch-dsh.static.cjs`
  （+ 本交接文档）⇒ 没碰 `scripts/agent/dsh-plugin/`、没碰 `dsh/`、没碰前端。
- ⚠️ **窗口平台差异**：`spawnSync(..., {shell:true})` 在 Windows 上靠 `PATHEXT` 找 `pnpm.cmd`
  ⇒ 探测与安装都用 shell 起（跟原来的实现一致）。
- ⚠️ **`pnpm --version` 是新增的一次子进程调用**（每次「要装插件」时多一次，约 200ms）⇒
  换来的是「报错能分清两种失败」，值得。
- ⚠️ **别把 `probePnpm()` 挪到「upToDate 判定之后」** ⇒ 判定之前是故意的：
  探不到 pnpm 时**不动旧痕迹**（免得把还能用的现场也清了）。
