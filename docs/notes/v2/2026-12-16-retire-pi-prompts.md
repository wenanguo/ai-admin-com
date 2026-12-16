# 退役旧的 pi 流程提示词（issue #387）（2026-12-16）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #387 · PR #390 · 合并提交 `7237a24`（分支提交 `cee26ec` / `a238a50` / `5fda1cf`）
- **一句话**：把仓里旧的 pi 项目级流程提示词（`.pi/prompts/pm.md`、`.pi/prompts/dev.md`）退役掉，
  连带修掉所有指向它们的死引用 ⇒ **本仓不再有第二套研发流程**。
  新流程的唯一事实源是 [`docs/flow/研发循环.md`](../../flow/研发循环.md)（issue #386 产出，已在 main）。

## 状态

**已完成并已合并**（PR #390 已 squash 合并进 `main`，合并提交 `7237a24`；CI 全绿；issue #387 已关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `cee26ec` | 删 `.pi/prompts/{dev,pm}.md`（`.pi/prompts/` 目录一并删除；**`.pi/skills/` 保留**） |
| `cee26ec` | `scripts/agent/lib/dsh-dispatch.cjs` 的 `promptPath` ⇒ `docs/flow/研发循环.md`；文件头注释写清它现在是**人工手动派活的备用通道** |
| `cee26ec` | `scripts/agent/dsh-dispatch.test.cjs` 断言同步更新（并加了一条「指向的文件必须真的在」） |
| `cee26ec` | `scripts/e2e/dispatch-dsh.static.cjs` ⑥ 段改成：**断言旧的两个 prompt 文件已不存在** + **`docs/flow/研发循环.md` 存在** + **`.pi/skills/` 仍在** |
| `cee26ec` | `AGENTS.md` 的「PM 调度层」整节 ⇒ 改写为「研发循环：两个 Orca bot」 |
| `cee26ec` | `README.md` · `docs/directory-structure.md` · `docs/pm/README.md` §10 · `docs/process.md` §10.1 · `scripts/e2e/README.md` · `.github/workflows/{ci,pr-body-check}.yml`（**只改注释**）里的引用同步 |
| `cee26ec` | `scripts/agent/dispatch.cjs` · `scripts/agent/lib/task-message.cjs` 文件头注释写清服务哪条流程 |

**下一步（具体到文件与命令）**：无 —— 本条做完了。
⇒ 合并由**开发人员**执行（`node scripts/agent/merge-pr.cjs <PR号> --yes`，CI 全绿后）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **删 `.pi/prompts/` 整个目录**（`.pi/skills/` 留着） | 旧提示词就是「第二套研发流程」的载体 ⇒ 主人 2026-12-16 明确「这套逻辑不要了」 | 仓里又有两套流程 ⇒ 谁该听谁的说不清 ⇒ 每次开工都要人拍板 |
| **`promptPath` 改成 `docs/flow/研发循环.md`**（而不是删掉派活器） | 派活器仍是**人工手动派一条 issue 的备用通道**；删了它连测试一起删 ⇒ 违反「⛔ 不许删既有测试」 | 备用通道没法用 ⇒ 想手动盯一条单子时只能干瞪眼 |
| **旧派活链**（`dispatch.cjs` + `lib/dsh-dispatch.cjs` + `lib/task-message.cjs`）**保留**，只改文件头注释 | 硬规矩：不许删既有测试 ⇒ 连测试一起删属于违规 ⇒ 折中办法是**降级为备用通道**并在注释里写清 | 留着却没标注 ⇒ 下一个人还以为它是主链路 ⇒ 照着「PM 派活」的老口径走 |
| **`AGENTS.md` 的「PM 调度层」整节改写**成「研发循环：两个 Orca bot」 | `AGENTS.md` 是本仓**唯一**的 agent 指引 ⇒ 流程口径必须只有一份 | 指引与 `docs/flow/研发循环.md` 打架 ⇒ agent 按旧的走 |
| **保留原有那几条硬规矩**（不许动 `docs/pm/log.md` / 不许删既有测试 / 不许超范围 / 不直落 main） | 它们跟流程形态无关 ⇒ 换流程**不换纪律** | 纪律随旧流程一起被丢掉 ⇒ 血亏 |
| **历史文档里的旧文件名提及一律不改**（`docs/pm/log.md` · `docs/notes/` 旧文档 · `docs/superpowers/specs|plans/` 2026-11-13 的旧设计 · `docs/pm/drafts/`） | 那是**历史事实**，不是死引用 ⇒ 改它等于伪造历史 | 篡改历史记录 ⇒ 以后查「为什么这么定」查不到真相 |
| **合并时机：CI 全绿后由开发人员用 `node scripts/agent/merge-pr.cjs 390 --yes` 合** | 本条「高风险：无」⇒ 不属高风险四类 ⇒ 可以合 | 抢跑合并 ⇒ 抢在验证前落地，坏了要回滚 |
| **`docs/flow/研发循环.md` 只读不写** | 那是 issue #386 的产出（唯一事实源）⇒ 本条只对齐口径 | 两处各写一份流程 ⇒ 又变成两套流程 |

## 怎么验

```bash
cd <本仓工作区>

npm run test:agent                        # 派活器单测（52 条全绿）
node scripts/e2e/dispatch-dsh.static.cjs  # 静态守卫（退出码 0）
node scripts/pm/check-queue.cjs           # 开单纪律巡检（只读 ⇒ 不报错）

# 旧提示词不该再被「指示照它做」：
git grep -n "prompts/pm.md\|prompts/dev.md" -- . ':!docs/archive' ':!docs/legacy'
# ⇒ 只剩历史记录里的叙述性提及（docs/pm/log.md、docs/notes/、docs/pm/drafts/、docs/superpowers/、docs/flow/）

# 文件确实没了、技能还在：
ls .pi                    # ⇒ 只有 skills
ls docs/flow              # ⇒ 研发循环.md
```

## 坑与提醒

- ⚠️ **`docs/flow/研发循环.md` 是新流程的唯一事实源** ⇒ 以后要改流程口径，改**它**，不要改别处。
- ⚠️ **`scripts/agent/dispatch.cjs` 现在是备用通道** ⇒ 平时**别**用它派活（主链路是 Orca automation）。
  用它的时候记得 `--no-merge`（高风险四类只开 PR）。
- ⚠️ **`docs/pm/log.md` 是需求人员的账本**（只增不改）⇒ 本条**没动**它一个字。
- ⚠️ **`.pi/skills/` 是技能资产**（进模型上下文）⇒ 退役提示词**没有**动它。
- ⚠️ `docs/pm/README.md` §10 里那些「实测坑」表**仍然有用**（那是真踩过的）⇒ 只改了口径、没删内容。
