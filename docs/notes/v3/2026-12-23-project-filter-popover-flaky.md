# 修 `ProjectFilterPopover`（项目筛选面板）的既有 flaky（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #519 · PR （本单）
- **一句话**：修一条**既有 flaky**（`ProjectFilterPopover.test.tsx` 随机红 ⇒ 形态是
  `testTimeout(15s)` 被打满 / 断言「`onApply` 没被调用」）⇒ 根因是
  **「等待条件写错」**（触发条件是**测试环境时序**：浏览器不出帧 / 机器忙）
  ⇒ 修法是**在测试环境里关掉 antd 的弹层动效 + 点击不再押在「元素稳定」这条 rAF 管线上**
  ⇒ ⛔ **组件与业务行为一字未改**。

## 状态

**已合并**（2026-12-23 合并进 `main`，squash 提交 `9197859`；PR #533 · issue #519 已随之关闭）。

> 合并前：根因已自己定位（**与 #509 / #517 都不同**）· 确定性复现**已入库成回归用例**
> （修前必红 / 修后必绿）· 连跑 **45 次全绿**（上一轮 25 次 + 本轮 rebase 后 20 次，
> 其中 15 次带 CPU 负载）·
> 既有断言期望值一字未动 · 无 skip / retry / 单纯加长超时 · 组件一字未改 ·
> `tsc` exit 0 · `lint` exit 0 · `e2e:static` **35/35** 通过。

### 本轮（rebase 到最新 `main` 之后）补的验收

- **rebase**：`main` 前进了两条合并（#518 的 PR #530 + 补注）⇒ 本分支与之**冲突**
  ⇒ `git rebase origin/main` ⇒ 冲突只在 `docs/notes/INDEX.md`
  ⇒ **双方各行都留**（#518 / #519 / #521 三条登记行都在）⇒
  篇数按磁盘实数**自数**：`v0 23 + v1 26 + v2 56 + v3 12 + v6 3 + _未归档 3 = 123 篇`
  （`notes-links.static.cjs` 过：138 个相对链接全部可达、INDEX 与实际 note 一一对应）。
- ⭐ **确定性复现**（rebase 后**再验一遍**，证明回归用例是 load-bearing 的）：
  把渲染助手里的 `ConfigProvider theme={{ token: { motion: false } }}` 改回 `<ConfigProvider>`
  （= **退回修法前的写法**，**只改这一处**）⇒ **必红**：

  ```
  FAIL  ProjectFilterPopover > 点「确定」会调 onApply 并收起面板
  Error: locator.click: Element is outside of the viewport

  FAIL  面板不动 ⇒ 按钮点得准（issue #519 · 回归） > 面板一打开就不再变形（没有入场缩放）⇒ 里面的按钮点得准
  AssertionError: 筛选面板在打开后还在变形 ⇒ 点击可能落空: expected 8 to be 1
       Tests  2 failed | 6 passed (8)      ← 另一轮跑：3 failed | 5 passed (8)
  ```

  ⇒ **改回去 ⇒ 立刻红** ⇒ 改回来 ⇒ `Tests 8 passed (8)`。
- **连跑 20 次全绿**（10 次无负载 + 10 次在 4 个忙循环抢 CPU 的情况下跑）⇒ 每次 `Tests 8 passed (8)`。
- **静态守卫**：`e2e:static` **35/35**（`main` 新增了一条 ⇒ 由 34 变 35）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| 本次 PR | `frontend/src/components/pm/project/ProjectFilterPopover.test.tsx` —— ⭐ **只改测试的等待/点击逻辑**：① 新增 `renderFilterPopover()`，用 `ConfigProvider theme={{ token: { motion: false } }}` **关掉 antd 动效**（面板不再从 `0×0` 长到 `304×320`）；② 新增 `waitForPanelReady()`（等面板已挂载且**盒子不再是 `0×0`**，预算 `{ timeout: 10_000 }`）；③ 新增 `clickIt()`（`click({ force: true })` ⇒ 不再押在「元素稳定」这条 **rAF** 管线）；④ **新增一条回归用例**「面板一打开就不再变形 ⇒ 里面的按钮点得准」⇒ ⛔ **既有断言的期望值一个字没动** · ⛔ **没有 skip / retry** · ⛔ **组件（`ProjectFilterPopover.tsx`）一字未改** |

**下一步（收尾）**：PR 的 CI 全绿 + 无未解决 review thread ⇒ 由协调者合并
（**开发 agent 不合并、不关 issue**）。

## 根因（★ 最值钱的部分）

**属于哪一类：等待条件写错**（触发条件是**测试环境时序**：浏览器**不出帧** / 机器忙）。

⇒ ⚠️ **与 #509、#517 都不同**（症状像，根因各不相同 —— 本单自己定位出来的）：

| 单 | 根因 | 等的东西 |
| -- | ---- | -------- |
| #509（`MeetingModalForm`） | 等待条件写错 | 远程候选渲染出来的 label（SWR 缓存命中与否 ⇒ 双峰） |
| #517（`PermissionModal`） | 等待条件写错（测试环境时序） | rc-motion 的**动效类被摘掉**（靠 rAF 换 `-prepare`→`-active`） |
| **#519（本单）** | **等待条件写错（测试环境时序）** | **① 弹层「不再变形」② Playwright 的「元素稳定」（两帧 rAF）** |

### ① 现场：红的形态有**两种**（都实测到了）

**形态 A —— 断言失败：「点了，但处理函数没跑」**（CI 真实失败，**同族文件** `MilestoneFilterPopover`）：

```
FAIL  src/components/pm/milestone/MilestoneFilterPopover.test.tsx > MilestoneFilterPopover > 点「确定」会调 onApply 并收起面板
AssertionError: expected "vi.fn()" to be called 1 times, but got 0 times
 ❯ src/components/pm/milestone/MilestoneFilterPopover.test.tsx:80:21
    78|     await getByTestId('milestone-filter-apply').click();
    79|
    80|     expect(onApply).toHaveBeenCalledTimes(1);
```

⇒ **点击「成功」了（没超时、没报错）⇒ 但按钮的 `onClick` 根本没被触发**
⇒ ⇒ **点击落在了旧坐标上**（弹层还在动）。

> 📌 这条是**在 CI 的真实日志里翻到的**（`flaky-frontend` workflow，run `51140981868`），
> 不是猜的 ⇒ 本单与它是**同一份代码形状**（`MilestoneFilterPopover` 是本组件的复制品）。

**形态 B —— `testTimeout(15s)` 被打满**（本单自己复现到的）：

```
TimeoutError: locator.click: Timeout 14799ms exceeded.
Call log:
  - waiting for locator('[data-vitest="true"]').contentFrame().getByTestId('__vitest_0__').getByTestId('project-filter-button')
    - locator resolved to <button type="button" data-testid="project-filter-button" ...>
  - attempting click action
    - waiting for element to be visible, enabled and stable
```

⇒ **卡在 Playwright 的 actionability「元素要稳定」** ⇒ 那一跑**文件耗时 26.7s**（平常 ~9s）
⇒ 机器/browser 被抢 ⇒ **rAF 被节流** ⇒ 「稳定」判不出来 ⇒ 点击挂死 15s。

### ② 机制：**弹层在动 ⇒ 点击落在旧坐标上**

面板是 antd 的 `Popover` ⇒ 弹层带 **`zoom-big` 入场动效**（CSS animation）。
**实测**（同一份代码，每帧采样弹层的盒子）：

```
  1ms:12,38,0x0     43ms:2,43,243x256    141ms:0,44,298x313    234ms:0,44,304x320
```

⇒ 弹层**从 `0×0` 长到 `304×320`，约 230ms 才停**
⇒ ⇒ **面板里那两个按钮（「重置」/「确定」）在这 230ms 里一直在动**
⇒ ⇒ Playwright 的 `click()` 是「**先算坐标 → 再发鼠标事件**」，两者隔了几毫秒
   ⇒ **弹层还在长大 ⇒ 事件落在旧坐标上 ⇒ 点空** ⇒ `onApply` 没被调用（形态 A）。

⇒ **形态 B 是同一条管线的另一头**：Playwright 的 actionability 里
   「**元素必须稳定**」是**拿两帧（rAF）比盒子**判的 ⇒ 浏览器不出帧时**这一关永远过不去**
   ⇒ 点击挂死 ⇒ `testTimeout(15s)` 被打满。
   （与 #517 的机制**同一类**：Playwright 的 actionability 依赖 rAF ⇒ 不出帧就挂死。）

### ③ 证据（**实测**，不是推断）

- **弹层的入场轨迹**（上面那串采样）⇒ 面板确实「先 0×0、后长大」。
- **按钮本身是稳的**（排除「按钮自己在动」）：空载采样 3.7 秒 ⇒
  `btnBoxes=1[0.0,0.0,82.0x32.0]`、`frameBoxes=1`、`viewport=414x896/0,0` ⇒
  **页面/iframe/按钮都没动** ⇒ 形态 B 的卡点只能来自 **rAF 被节流**（Playwright 的采样拿不到帧）。
- **CI 的真实失败原文**（形态 A）见上 ⇒ 出自 `flaky-frontend` workflow 的 run `51140981868`。
- ⭐ **反证（为什么不能用 `force: true` 单独解决形态 A）**：
  在「弹层停在视口外」的实验里，`click({ force: true })` 直接报
  `Error: locator.click: Element is outside of the viewport` ⇒
  **force 只跳过 actionability，不解决「坐标是旧的」** ⇒ 两个形态要**分别**处理。

### ④ 为什么「浏览器会不出帧」不是测试能控制的

- 整仓并行跑（CI 的 `flaky-frontend.yml` 就是**整仓 10 轮**）⇒ 同一个浏览器里有几十个测试页
  ⇒ **只有前台那个页出帧** ⇒ 别的页的 rAF 可能长期不跑；
- 本地也会发生（本次单文件连跑就红过一次，失败那跑文件耗时 26.7s）⇒ 机器被抢 / 窗口被遮时同样会停帧。

## ⭐ 确定性复现（已**入库成回归用例**）

**用例**：`ProjectFilterPopover.test.tsx` ⇒ `describe('面板不动 ⇒ 按钮点得准（issue #519 · 回归）')`
⇒ 「面板一打开就不再变形（没有入场缩放）⇒ 里面的按钮点得准」。

**它怎么做到「修前必红 / 修后必绿」**：

- 打开面板后**先等面板就位**（免得把「还没布局」当成「在变形」）⇒ **再连续采样 400ms**（每 20ms 一次）弹层的盒子；
- **修前**（旧写法：antd 动效开着）：弹层还在长大 ⇒ 采样到**好几个不同的盒子**
  ⇒ `expect(boxes.size).toBe(1)` ⇒ ❌ **必红**：
  ```
  AssertionError: 筛选面板在打开后还在变形 ⇒ 点击可能落空: expected 7 to be 1
  ```
- **修后**（本单：测试环境关掉动效）：弹层一挂载就是最终盒子 ⇒ 采样期间**一直不变**
  ⇒ `boxes.size === 1` ⇒ ✅ **必绿**；**并且**它还顺手点了「确定」⇒ 断言 `onApply` 被调用 1 次
  ⇒ 即「**面板不动 ⇒ 按钮点得准**」这件事被钉住。

⇒ 这条用例把「**面板不许在点击前还在变形**」钉死 ⇒ 下次谁把动效打开（或换回会动的弹层），它立刻红。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只改测试文件的等待/点击逻辑，不动组件** | 弹层有入场动效是**产品行为**；改组件去「去掉动效」= 改业务行为 ⇒ 越界 | 越界改组件 ⇒ 业务行为变了 ⇒ review 打回 |
| **在测试环境里关掉 antd 动效**（`ConfigProvider theme={{ token: { motion: false } }}`） | 弹层**一挂载就是最终盒子** ⇒ 「点击落在旧坐标上」这个窗口**根本不存在** ⇒ 比「等它别动」更**确定**（等 = 猜它什么时候停；关 = 它压根不动） | 不断言「别动」而只是「等它不动」⇒ 时序上仍有窗口（弹层可能在点击的当口才动）⇒ 还会随机红 |
| **点击用 `click({ force: true })`** | Playwright 的「元素必须稳定」**靠 rAF** ⇒ 不出帧时永远过不去 ⇒ 点击挂死 15s（形态 B）。`force` 只**跳过 actionability**，点击**仍是真·鼠标点击**（照样按坐标派发事件）⇒ 处理函数照样跑 ⇒ 既有断言照样钉得住 | 不用 force ⇒ 形态 B 还在 ⇒ 还是随机红 |
| **点之前先 `waitForPanelReady()`（面板已挂载 + 盒子非 `0×0`）** | 弹层刚挂载时是 `0×0` ⇒ 里面的按钮**没有盒子** ⇒ 连 `force` 都点不了 | 不等 ⇒ `force` 也会报「outside of the viewport」⇒ 变成另一种红 |
| **新增回归用例，而不是改既有断言** | 既有断言的**期望值一个字没动**（`toHaveBeenCalledTimes(1)` / `not.toBeVisible()` 原样）；回归用例**另外**钉住「面板不许在动」 | 改既有断言的期望值来「适配」⇒ 违反 issue 硬要求 ⇒ review 打回 |
| **不动 `scripts/agent/`、不动 PM 四域业务逻辑、不动 `docs/pm/log.md`** | 本单只碰**一个测试文件** + 一篇 note | 越界 ⇒ scope creep |
| **不修整仓里别的同族 flaky** | issue #519 只点了项目筛选面板 ⇒ 越界 ⇒ 已列进 PR 正文「范围外的发现」 | 越界 ⇒ scope creep |

## 怎么验

```bash
cd frontend

# ① 连跑 ≥ 20 次（仓库自带的抗 flaky 脚本；任一次失败立刻停）
node scripts/repeat-vitest.mjs src/components/pm/project/ProjectFilterPopover.test.tsx 5   # ×5 批
#   → ✅ 连跑 25 次全绿（5 批 × 5 次；其中一批在 CPU 满载下跑）

# ①' 本轮 rebase 后补跑 20 次（10 次无负载 + 10 次抢 CPU）
cd D:/project/ai-admin-com-worktrees/feat-519/frontend
for i in $(seq 1 10); do echo -n "run $i: "; npx vitest run src/components/pm/project/ProjectFilterPopover.test.tsx 2>&1 | grep -E "^ +Tests +"; done
# → 10/10 全绿
for j in 1 2 3 4; do (while :; do :; done) & done            # 抢 CPU
for i in $(seq 11 20); do echo -n "run $i: "; npx vitest run src/components/pm/project/ProjectFilterPopover.test.tsx 2>&1 | grep -E "^ +Tests +"; done
# → 10/10 全绿（带负载）

# ①'' ⭐ 确定性复现（只改「关掉动效」这一处 ⇒ 修回旧写法就立刻红）
#   把 renderFilterPopover 里的 <ConfigProvider theme={{ token: { motion: false } }}>
#   改回 <ConfigProvider>，再跑：
npx vitest run src/components/pm/project/ProjectFilterPopover.test.tsx
# → Tests  2 failed | 6 passed (8)
#    FAIL 面板不动 ⇒ 按钮点得准（issue #519 · 回归） > 面板一打开就不再变形（没有入场缩放）⇒ 里面的按钮点得准
#    AssertionError: 筛选面板在打开后还在变形 ⇒ 点击可能落空: expected 8 to be 1
#    FAIL ProjectFilterPopover > 点「确定」会调 onApply 并收起面板
#    Error: locator.click: Element is outside of the viewport

# ② 单文件跑（Vitest 自带）
npx vitest run src/components/pm/project/ProjectFilterPopover.test.tsx
#   → ✅ Tests 8 passed (8)（5 条既有 + 2 条 searchOwnerOptions + 1 条回归）

# ③ 类型 / lint / 静态守卫
npx max setup        # 只为生成 src/.umi（gitignore），不是代码改动
npx tsc --noEmit     # → 无输出，exit 0
npm run lint         # → Checked 494 files … Found 9 warnings（既有告警，本文件无告警）… exit 0
npm run e2e:static   # → ✓ 全部 34 个 static 脚本通过
```

**实测结果**：

- ① **25/25 全绿**（含 5 次带 CPU 负载）；
- ①' **本轮 rebase 后再跑 20/20 全绿**（10 次无负载 + 10 次抢 CPU）⇒ **累计 45 次全绿**；
- ①'' **确定性复现**：把「关掉动效」那一处改回旧写法 ⇒ **必红**（回归用例 `expected 8 to be 1`
  + 既有那条 `Element is outside of the viewport`）⇒ 改回来 ⇒ 必绿；
- ③ `tsc` exit 0 · `lint` exit 0（9 条既有告警，**本文件 0 条**）· `e2e:static` **35/35 通过**。

## 坑与提醒

- ⚠ **antd 的 `Popover` 入场动效会让弹层「从 0×0 长起来」（约 230ms）**
  ⇒ **弹层里的按钮在这段时间里一直在动** ⇒ 「先算坐标再派发事件」的点击**会落空**
  ⇒ ⇒ 症状是「点击成功但处理函数没跑」（`expected "vi.fn()" to be called 1 times, but got 0 times`），
  **不是**超时 ⇒ **看断言原文才能认出来**。
- ⚠ **Playwright 的 actionability「元素必须稳定」靠 rAF** ⇒ 不出帧时**点击挂死 15s**
  ⇒ 症状是 `TimeoutError: locator.click: Timeout 14799ms exceeded.` + 卡在
  `waiting for element to be visible, enabled and stable` ⇒ **这是环境时序，不是代码错**。
- ⚠ **`expect.element()` 没有自己的默认预算**：实测等一个**永远不存在**的元素要 **14.9s**
  ⇒ **它会吃光 `testTimeout(15s)`** ⇒ 任何 `expect.element` 失败都长成「15s 超时」，
  **看不出真实原因** ⇒ 看它上面那条 `Cannot find element with locator: ...`。
- ⚠ **`vitest-browser-react` 的 `render()` 是异步的** ⇒ 一律 `await render(...)`（#493 的坑）。
- ⚠ **本工作区的 `frontend/node_modules` 是真实目录拷贝** ⇒ ⛔ 别换成 junction/symlink。
- ⚠ **诊断时别 `taskkill /F /IM node.exe`** ⇒ 那是**全局**杀 node ⇒ 会把同一台机器上
  别的 worker 的 vitest/build 一起打死 ⇒ 只杀自己工作区里的 PID。
- 📌 **范围外的发现**：
  ① **本单这套修法（关动效 + `force: true` + 先等面板就位）应该也适用于别的「弹层里点按钮」的测试**
  ⇒ 已实测同族的 **`MilestoneFilterPopover.test.tsx`**（CI 真实失败就在它身上）、
  **`ProjectTransitionModal.test.tsx`**（整仓连跑时偶发红，失败形态是「选完下拉要关：expected … to be falsy」
  ⇒ 也是「点击落空」这一族）、`TaskFilterPopover` / `RiskFilterPopover` 等复制品
  ⇒ **建议另开单**统一收（本单不动它们）。
  ② **`expect.element()` 吃满 15s 预算**这件事本身值得另议（会把所有断言失败都伪装成「超时」）。
