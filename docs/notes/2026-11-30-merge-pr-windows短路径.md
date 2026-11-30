# 治 merge-pr 的 Windows 专属失败（2026-11-30）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue **#207** · PR **#213**（`feat/207-windows-worktree-path` ⇒ base `main`）
- **一句话**：治 `scripts/agent/merge-pr.test.cjs` 的用例「被工作区签出的分支 ⇒ true」
  —— 它**在一台机器上从此一直红、在 Linux CI 上一直是绿的** ⇒ 这条测试**在 CI 上等于没在保护 Windows 上的开发者**。
- **范围**：只改**测试文件**（`scripts/agent/merge-pr.test.cjs`）⇒ **产品代码 0 改动**。

## 状态

**已完成**（PR #213 已开，**CI 全绿**（含「agent 脚本测试」），**按要求不合并** ⇒ 等人拍板）

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `574e926` | 骨架：修 merge-pr 测试的自我延续失败（分支名唯一 + 清理不盖真因 + 失败也清残骸 + 长路径/问 git 兜底）+ 本交接文档 |
| （本次） | 按**实测真因**订正文案与用例名（第一版把真因写成「8.3 短路径」⇒ 实测不是） |

### ⚠️ 真因（实测定位，**不是** issue 正文写的那条）

issue 正文说「8.3 短路径让 git 认不出」。**实测下来，那不是直接原因**：

- **实测 1**：`git worktree add <8.3 短路径>` ⇒ git 记的是**长路径**
  （`C:/Users/Administrator/AppData/Local/Temp/…`）；
- **实测 2**：`git worktree remove --force <8.3 短路径>` ⇒ **成功**（git 自己**能**解析 8.3 短名）
  ⇒ 「短路径 ⇒ git 认不出」**不成立**；
- **实测 3**：把历史残骸分支 `tmp/agent-worktree-probe` 删掉 ⇒ **原版测试（origin/main）全绿**（10/10）；
- **实测 4**：把残骸分支造回来 ⇒ **原版测试复现出一模一样的报错**
  （`git worktree remove --force C:\Users\ADMINI~1\… 失败：fatal: '…' is not a working tree`）。

⇒ **真因是「残骸 + 报错被盖」**（一个**自我延续**的失败）：

1. 旧写法用**固定**分支名 `tmp/agent-worktree-probe`；
2. 某一跑失败 ⇒ 清理写在 `finally` 里、且**清理自己先炸** ⇒ **残骸分支留在共享仓里**；
3. 下一跑 `git worktree add -b tmp/agent-worktree-probe …` ⇒ 真因是「**同名分支已存在**」；
4. 那个真因又被 `finally` 里的 `git worktree remove`（报「not a working tree」）**盖掉**
   ⇒ 报出来的错指向**临时目录路径**（本机 TEMP 恰好是 8.3 短路径 `C:\Users\ADMINI~1\…`）
   ⇒ **看着像 8.3 的锅，其实是残骸 + 报错被盖**；
5. ⇒ 从此**每跑都红**；Linux CI 每次都是**全新 clone**（没残骸）⇒ **CI 一直是绿的** ⇒ 没人发现。

⇒ 这也解释了 issue 里的「**既有失败**」「Windows 专属」：**第一次**失败的原因已经无从考证
（残骸分支的 reflog 停在 11 月 20 日那次提交），但**让它一直红**的机制现在钉死了。

### 修法（四道，全在测试文件里）

| # | 做法 | 治的是 |
| - | ---- | ------ |
| ① | **临时分支名每次唯一**（`tmp/<前缀>-<pid>-<时间36进制>-<随机>`） | **真因那条**：残骸挡不住下一跑 |
| ② | **清理不许盖掉 body 的错**（先收集、body 的错优先抛） | 报错被盖 ⇒ 查错地方 |
| ③ | **失败也把残骸清干净**（`git worktree prune` + 删分支） | 失败**自我延续**的根 |
| ④ | **长路径**（`fs.realpathSync.native`）+ **问 git 要它记的路径** | 路径归一化的**保险**（实测 git 能解析 8.3 ⇒ 这条不是真因） |

**产品代码 0 改动**（`merge-pr.cjs` / `lib/exec.cjs` 一个字没动）⇒ issue 的验收条款成立。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **先复现、再动手**（把 origin/main 的原版跑一遍） | 我第一版**照着 issue 的说法**把真因写成「8.3 短路径」并据此写了注释 ⇒ **复现时发现原版在清掉残骸后是绿的** ⇒ 说明我的诊断是错的 ⇒ 停下来重查 | 把错误诊断写进代码注释 ⇒ 下一个 agent 照着错误的注释去「修」别的地方 ⇒ 坑越修越深 |
| **issue 的现象描述当线索，不当结论** | issue 写的是**现象 + 一个猜测**（它自己也说「先定位真因」）⇒ 真因得自己测 | 直接照抄结论 ⇒ 修的是保险不是病根 ⇒ 现象照旧 |
| **改测试，不改 `merge-pr.cjs`** | issue 的验收写明「产品代码 0 改动」；而且 `merge-pr.cjs` 只比较**分支名**、不比路径 ⇒ 它**没有**这个 bug | 改产品代码去迎合测试 ⇒ 越权且掩盖真因 |
| **唯一分支名**（而不是「跑之前先删旧分支」） | 先删旧分支要判断「这个分支是不是别人的」⇒ 有误删风险；唯一名**零判断**、零风险 | 跑前删分支 ⇒ 可能删掉别的 agent 正在用的同名分支 |
| **清理错误不掩盖 body 的错误** | 旧代码的 `finally` 就是这么把真因盖掉的 ⇒ 同一个坑不许再踩第二次 | 再一次查错地方 ⇒ 排查成本翻倍 |
| **清理失败要真的炸**（不吞） | 吞掉就等于「把测试改成怎么都绿」⇒ issue 明令禁止 | 自我延续的失败悄悄回来 ⇒ CI 照样绿 ⇒ 又没人发现 |
| **helper 留在测试文件里**，不提到 `lib/exec.cjs` | `lib/exec.cjs` 是**产品脚本的公共库** ⇒ 往里塞测试专用逻辑 ⇒ 越权 | 公共库被测试专用代码污染 ⇒ 别的脚本也背上了它 |
| **长路径 + 问 git 两条保险都留**（明知不是真因） | 它们**便宜**（各一行）且把「路径归一化」这件事**从隐患变成显式约定**；将来 git 换了行为也不会突然炸 | 少了它们 ⇒ 哪天 git 改了 8.3 的解析 ⇒ 又一次自我延续的失败 |

## 怎么验

```bash
# ① 本机（Windows）跑这一份 ⇒ 修之前红、修之后绿
node --test scripts/agent/merge-pr.test.cjs          # ⇒ 14 通过 / 0 失败

# ② agent 脚本全套（CI 跑的就是这个：两个 glob）
node --test "scripts/agent/*.test.cjs" "scripts/agent/lib/*.test.cjs"   # ⇒ 46 通过 / 0 失败

# ③ 负例 A（issue 的验收条款）：把 merge-pr.cjs 里「先问有没有被工作区签出」那段去掉
#    ⇒ 用例**必须红**（不许把测试改成「怎么都绿」）
#    实测：红的正是那条静态断言
#      ✖ merge-pr.cjs：删本地分支**前**先问「有没有被工作区签出」
#        AssertionError: 没找到分支删除的代码
#
# ④ 负例 B（证明修法真的在起作用）：把分支名退回固定的
#    ⇒ 「分支名每次唯一」那条**必须红**
#      ✖ 临时工作区：**分支名每次唯一**（残骸不许挡住下一跑 · #207）
#        AssertionError: 两次跑的临时分支名必须不同（1 !== 2）
#      ⇒ 而且**真因终于露脸了**（旧代码把它盖掉了）：
#        fatal: a branch named 'tmp/agent-worktree-probe' already exists
```

**复现「自我延续」那条（原样可跑）**：

```bash
git branch tmp/agent-worktree-probe HEAD          # 造一个残骸分支
git checkout origin/main -- scripts/agent/merge-pr.test.cjs
node --test scripts/agent/merge-pr.test.cjs        # ⇒ 红：not a working tree
git branch -D tmp/agent-worktree-probe            # 把残骸删掉
node --test scripts/agent/merge-pr.test.cjs        # ⇒ 绿：10/10
```

## 坑与提醒

- ⚠️ **issue 正文里的「真因」只是猜测** ⇒ 复现一遍再动手（这次就差点把错误诊断写进注释）。
- ⚠️ **`finally` 里做清理 ⇒ 清理的错会盖掉真因** ⇒ 本次那个「not a working tree」就是这么来的。
- ⚠️ **失败的测试会污染共享仓**（残骸分支 + `.git/worktrees/` 注册信息）
  ⇒ 本次顺手治了（唯一分支名 + prune + 删分支），并清掉了历史残骸 `tmp/agent-worktree-probe`。
  （另有 `tmp/158` 是 #158 那棒留下的，**不是本单的残骸** ⇒ 没动。）
- ⚠️ **`fs.realpathSync` 治不了 8.3**（它给的还是短路径）⇒ 要用 **`fs.realpathSync.native`**
  （Windows 上走 `GetFinalPathNameByHandle`）—— 顺带一提，**实测 git 自己能解析 8.3 短名**
  ⇒ 这条是保险不是病根。
- ⚠️ **`docs/pm/log.md` 没动**（PM 的账本 ⇒ 本单不写 log）。
- ⚠️ **范围外的发现**：`scripts/agent/worktree.cjs` 的 `remove` 也是自己拼路径
  （`path.join(worktreeRoot, name)`）⇒ 哪天 `AI_WORKTREE_ROOT` 指到 8.3 短路径，
  会撞**同一个坑**（本仓默认值 `D:/project/ai-admin-com-worktrees` 不是短路径 ⇒ 今天没事）。
  **本单没动它**（超范围）⇒ 已写进 PR 的 Minor。
- ⚠️ **本 PR 只开不合并**（本次明确要求 ⇒ 停下等 PM 拍板）。
