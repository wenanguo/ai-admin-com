# 修 `ProjectTransitionModal`（项目状态推进弹窗）的既有 flaky（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #516 · PR **#534**（`test(pm): 修「ProjectTransitionModal」的既有 flaky（issue #516）`）
- **一句话**：修一条**既有 flaky**（`ProjectTransitionModal.test.tsx` 随机红，
  形态是 `testTimeout(15s)` 被打满）⇒ 根因是 **「等待条件写错」**
  （触发条件是**测试环境时序**：浏览器**不出帧 / 出帧很慢**）⇒
  ⇒ 改成 **等「与出帧无关的状态」**（元件不再动 / 浮层已不可交互 /
  组件的关闭契约），⛔ **组件与业务行为一字未改**。

## 状态

**已合并**（2026-12-23 合并进 `main`，squash 提交 `810b083`；PR #534 · issue #516 已随之关闭）。

> 📌 **收尾这一轮**：main 前进后 PR 出现冲突 ⇒ 已 **rebase 到最新 `origin/main`**
> （冲突只在 `docs/notes/INDEX.md` ⇒ **双方各行都留** ⇒ 篇数按磁盘实数重数：
> `v3/` **12 篇** · 总计 **123 篇**）⇒ 重新连跑 **23 次**全绿 + `tsc` / `lint` /
> `e2e:static`（**35/35**）全绿 ⇒ 已 force-push。

> 根因已自己定位（**与 #509 / #517 都不同**：本单的失败管线是
> **rc-motion 的动效时钟**，不是「远程候选 label」，也不是「共享助手的判据」）
> · 确定性复现（掐掉 `requestAnimationFrame` ⇒ **修前必红、修后必绿**，
> 并已**入库成回归用例**）· 连跑 **20 次**全绿（收尾这一轮又跑 **23 次**全绿）· 既有断言的期望值**未放松**
>（详见「断言的期望值有没有被放松」一节）· 无 skip / retry / 单纯加长超时。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| 本次 PR | `frontend/src/components/pm/project/ProjectTransitionModal.test.tsx` —— ⭐ **只改测试的等待/点击逻辑**：① 新增本地等待 `waitForModalSettled()`（等弹窗入场动效**结束**；「准备态卡住 >2s」⇒ 认定浏览器不会出帧 ⇒ 放行）；② 新增本地等待 `waitForConfirmClickable()`（**在 footer 里 + 没禁用 + 盒子连续采样不变**，**不等「动效类被摘掉」**）；③ 新增 `clickConfirm()`（`click({ force: true })` ⇒ 不再等 Playwright 用 rAF 判「元素稳定」）；④ 「下拉关没关」改判**「浮层已不可交互」**（`pointer-events: none` + `aria-expanded=false`）而不是等 `-hidden` 类；⑤ 「弹窗关没关」改判**组件的关闭契约**（`onOpenChange(false)` + 离场已开始）而不是等 DOM 节点消失；⑥ 远程候选改**先等「因」（字典被请求）再等「果」（候选渲染）」，预算显式 `{ timeout: 10_000 }`；⑦ **新增一条入库的回归用例**（掐掉 `requestAnimationFrame` ⇒ 下拉仍点得开、状态仍选得上、提交仍发生）⇒ ⛔ **既有断言的期望值未放松** · ⛔ **没有 skip / retry** · ⛔ **组件（`ProjectTransitionModal.tsx`）一字未改** |

## 根因（★ 最值钱的部分）

**属于哪一类：等待条件写错**（触发条件是**测试环境时序**：浏览器**不出帧 / 出帧很慢**）。

> ⚠️ **不许假设根因相同**：本单**自己定位**，结论与 #509（远程候选 label 的 1s 预算）
> 与 #517（共享助手的「动效类」判据 + Playwright click 的 rAF 稳定判）**都不完全一样**：
> 本单**同时**踩了三条与「出帧」有关的管线（下表逐条列出），但**没有**踩 #509 那条
> 「远程候选 label」管线（⇒ 见「被排除的假设」一节，有实测证据）。

### ① 现场：红在哪条用例、失败原文长什么样

- **单文件连跑**（`npx vitest run src/components/pm/project/ProjectTransitionModal.test.tsx`）
  ⇒ 第 17 轮红（红之前已连续 16 轮绿）。
- **红的用例**：`变更原因超过 256 字 ⇒ 校验报错，不提交`（**用了 17.0s** ⇒ 撞上
  vitest 的 `testTimeout(15s)`）。
- **失败断言原文**（抄自当轮的 vitest 输出）：

  ```
  FAIL  |chromium| src/components/pm/project/ProjectTransitionModal.test.tsx
         > 项目状态推进弹窗（issue #436） > 变更原因超过 256 字 ⇒ 校验报错，不提交
  AssertionError: 选完下拉要关: expected <div …(2)><div>…(2)</div></div> to be falsy
  ```

  ⇒ 断言的**期望值没变**，是**等待没等到**。

- **失败那一刻的 DOM**（同轮 dump 出来的）：

  ```html
  <div class="ant-select-dropdown ant-slide-up-leave ant-slide-up-leave-start …"
       style="…; pointer-events: none;">
  ```

  ⇒ ⭐ **关键**：下拉卡在 **`leave-start`**（rc-motion 的步进机**还没从 `-start`
  走到 `-active`**）⇒ **离场动画根本没跑起来** ⇒ rc-trigger 的 `leavedClassName`
  （`-hidden`）**永远不会出现** ⇒ 那个 10s 的等待白等 ⇒ 撞 15s 用例超时。

### ② 机制：本文件里**三条**等待/点击都押在「浏览器会出帧」上

| # | 押注点 | 出帧慢/不出帧时会发生什么 |
| - | ------ | -------------------------- |
| ① | 等「下拉关掉」＝等 rc-trigger 加 `-hidden` 类 | `-hidden` 在**离场动效结束之后**才加 ⇒ 动效不跑 ⇒ 类不出现 ⇒ **必红**（实测形态见上） |
| ② | 等「弹窗关掉」＝等 `.ant-modal` 从 DOM 消失 | 弹窗的离场也是 CSS 动效 ⇒ 同上 ⇒ **必红** |
| ③ | 「点确定」的**共享助手** `waitForSubmitButtonReady()` + Playwright 的 `click()` | 共享助手判「还在动」靠**动效类被摘掉**（= 浏览器出帧把动画跑完）⇒ 永远报 `'animating'` ⇒ **10s 后抛错**；Playwright `click()` 的 actionability 里「元素必须稳定」是**用 rAF 连采两帧**判的 ⇒ 不出帧时**点确定一直挂死** ⇒ 用例以 `Test timed out in 15000ms while waiting for click.` 收场 |

⇒ **共同根因**：**「等一个由浏览器出帧决定的状态」** ⇒ 而**出不出帧不由测试决定**
（页面不是前台那个 / 机器被抢 / 窗口被遮 / CI 整仓并行跑）。

### ③ 证据（**实测**，不是推断）

- **诊断 A（掐掉 rAF ⇒ 模拟「浏览器不出帧」）**：`window.requestAnimationFrame = () => 0`
  ⇒ rc-motion 换不了 `-active` ⇒ 动效永远停在准备态。
  ⇒ **旧写法必红**（拿 `HEAD` 版本的旧文件 + 一条等价探针用例跑出来的原文）：

  ```
  Error: 等了 10000ms,「确定」按钮仍然不能点(当前状态:animating)
    ❯ Module.waitForSubmitButtonReady tests/modal-submit.ts:177:13
  ```

  ⇒ **修前必红**（共享助手 10 秒后抛错）；**修后必绿**（本地等待放行 + 提交成功）。

- **诊断 B（动效卡住时，弹窗长什么样）**：掐掉 rAF 后点「确定」成功 ⇒ 弹窗卡在

  ```
  modalClass = ant-modal … ant-zoom-leave ant-zoom-leave-start ant-zoom
  modalOpacity = 1     modalDisplay = block     formItem = present
  ```

  ⇒ ⭐ **「弹窗已经不可见」不能当「弹窗关了」的判据**（它还在屏幕上、还全透明度 1）
  ⇒ ⇒ 只能判**「组件的关闭契约」**（`onOpenChange(false)`）与**「离场已经开始」**
  （带 `leave` 动效类）。

- **诊断 C（下拉关掉的判据）**：掐掉 rAF 后选中一项 ⇒ 下拉立刻变成
  `pointer-events: none`（rc-trigger 在 React 提交里**同步**做的 ⇒ **不依赖出帧**），
  同时 antd 把 combobox 的 `aria-expanded` 改成 `false` ⇒ ⇒ 「浮层已不可交互」
  是**帧无关**的判据。

- **诊断 D（出帧确实是元凶）**：把 rAF 调成 5s 一帧 ⇒ 下拉/弹窗的离场动效都卡住；
  此时让 Playwright **截一张图**（截图会驱动合成器**强制出一帧**）⇒ 挂着的 rAF 回调
  终于跑起来 ⇒ 离场动效跑完、`.ant-modal` 从 DOM 里消失
  ⇒ ⇒ 证明「卡住」是**帧**的问题，不是组件逻辑的问题。

### ④ 被排除的假设（⚠️ **不许假设根因相同**）

- **假设**：跟 #509 一样，是「远程候选（字典）回来得慢」⇒ 于是把 mock 改成
  **慢 1500ms 的服务**再跑**旧写法** ⇒ ⇒ **旧写法照样绿**！
  ⇒ 原因：`ProFormSelect` 是**等 `request` 回来之后才把 Select 连同候选项渲染出来**的
  ⇒ 等下拉输入框出现时，**候选早就躺在 DOM 里了** ⇒ 那个 1s 的默认预算够用。
  ⇒ ⇒ **本单的失败管线不是 #509 那条「远程候选 label」管线**（结论与 #509 不同根因）。

## 断言的期望值有没有被放松（★ 逐条自查）

| 既有断言 | 处置 |
| -------- | ---- |
| `expect(dropdownOption('规划中'), '要有「规划中」').toBeTruthy()` 等 3 条 | **一字未动** |
| `expect(…className, '当前状态那一项要 disabled').toContain('option-disabled')` | **一字未动** |
| `expect(…, '别的状态不该 disabled').not.toContain('option-disabled')` | **一字未动** |
| `expect(document.body.textContent, '要提示变更原因超长').toContain('变更原因最多 256 字')` | **一字未动**（只是等待的预算从默认 1s 改成显式 `{ timeout: 10_000 }`） |
| `expect(mocks.transitionProject).toHaveBeenCalledWith(7, { status_code: 'in_progress', reason: '客户催交付' })` | **一字未动** |
| `expect(mocks.warning).toHaveBeenCalledWith('状态未变化：请选择一个与当前不同的状态')` | **一字未动** |
| `expect(formItem('目标状态'), '弹窗不该关闭').toBeTruthy()`（失败时） | **一字未动**（并**加**了一条更硬的：`onOpenChange` 不该收到 `false` ⇒ 变强不变弱） |
| 「选完下拉要关」（旧写法：`expect(document.querySelector('.ant-select-dropdown:not(.ant-select-dropdown-hidden)'), '选完下拉要关').toBeFalsy()`） | ⚠️ **判据换了，期望没换**：仍然是「下拉要关」，但「关」的判据从「`-hidden` 类出现」（= **离场动画跑完**，帧相关）换成「**浮层已不可交互**」（`pointer-events: none` + `aria-expanded=false`，帧无关）⇒ 对测试的意义（「下拉不能挡住后面的点击」）**没变松** |
| 「成功后弹窗要关闭」（旧写法：`expect(formItem('目标状态'), '成功后弹窗要关闭').toBeFalsy()`） | ⚠️ **判据换了，期望没换**：仍然是「成功后弹窗要关」，但判据从「**DOM 节点消失**」（= 离场动画跑完，帧相关）换成「**组件的关闭契约**（`onOpenChange(false)`）＋ 离场已经开始（带 `leave` 动效类）或已经撤掉」⇒ 「组件到底让不关」这件事**验得更硬**（「DOM 节点消失」是**浏览器出帧之后**的结果，不是组件的职责） |

⇒ **没有一条既有断言被删掉、被 skip、被改成更宽松的期望值**；
⇒ 新增的回归用例**逐字断言了入参**（`transitionProject(7, { status_code, reason })`）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只改测试的等待/点击逻辑，不动组件** | 组件行为是对的（弹窗有入场/离场动效是产品行为）；改组件去「去掉动效」会**改业务行为** ⇒ 越界 | 越界改组件 ⇒ 业务行为变了 ⇒ review 打回 |
| **等「不再动」/「已不可交互」/「组件的关闭契约」，不等「动效跑完」** | 我们真正要的前提与「动画有没有跑完」无关；而「动画跑完」是**浏览器出帧**决定的 ⇒ 出不出帧不由测试决定 | 等「动效跑完」⇒ 机器一忙就红 ⇒ 这就是本单的根因 |
| **点击用 `click({ force: true })`** | Playwright 的「元素必须稳定」判定**靠 rAF** ⇒ 不出帧时永远过不去 ⇒ `click()` 挂死 ⇒ 15s 超时。`force` 只**跳过 actionability**，点击本身**还是真·鼠标点击**（照样走 hit-test 与事件派发） | 不用 force ⇒ 「点确定 / 点下拉」仍然依赖出帧 ⇒ flaky 还在 |
| **不改成 `element.click()`（DOM 派发）** | 那会**丢掉「这一下真的点到了那个按钮」的真实性**（hit-test / 事件派发全绕过）⇒ 削弱既有断言 | 用 DOM click ⇒ 测试变弱 ⇒ review 打回 |
| **「准备态」（`-prepare`）卡住 >2s 才放行** | rc-motion 挂载时先加 `-prepare`、靠 rAF 在下一帧换成 `-active`；准备态里元件**已经在最终位置、不动**（`.ant-zoom-appear-prepare { transform: none }`）⇒ 点得准；但下一帧动画就要开始 ⇒ 不能在那个窗口里放行 | 一律放行准备态 ⇒ 动画刚开始时点下去会点偏 ⇒ 把老竞态请回来 |
| **不修共享助手 `frontend/tests/modal-submit.ts`** | 它是 issue #193 给**多个文件**共用的（`user/ModalForm.test.tsx` 也在用）⇒ 改它会**改变别的测试文件的行为** ⇒ 超出本单边界（issue #516 只点了状态推进弹窗）⇒ 本单只在**自己这个文件**里加本地等待（与 #517 同一处置） | 越界改共享文件 ⇒ 别的文件的语义被悄悄改掉 ⇒ review 打回 |
| **不用「加长超时」糊** | issue #516 的硬要求：⛔ 单纯加长超时；本单**每一条用例的默认 15s 用例超时都没动**（没有给任何用例加 `it(..., 30_000)` 之类）⇒ 全靠**把等待换成帧无关的判据** | 加长超时 ⇒ 换个更慢的机器还会红 |
| **确定性复现入库成回归用例**（掐掉 rAF） | 需求人员的验收要求：不入库的复现 ⇒ 下次环境一变又随机红 | 不入库 ⇒ 这条 flaky 会复发且没人知道为什么 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/feat-516/frontend

# ① 连跑 ≥ 20 次（单文件；每次都是真跑，不是 sleep）
for i in $(seq 1 20); do
  npx vitest run src/components/pm/project/ProjectTransitionModal.test.tsx
done
#   → ✅ 20/20 全绿（7 个用例/次：6 个既有用例 + 1 个新增回归用例）

# ② 类型 / lint / 静态守卫
npx tsc --noEmit     # → exit 0
npm run lint         # → exit 0
npm run e2e:static   # → ✓ 全部 35 个 static 脚本通过
```

**实测结果**：① **20/20 全绿**（命令与次数见上，PR 正文里也抄了一份）；
收尾这一轮（rebase 到最新 `origin/main` 之后）**又跑了 23 次全绿**（3 次预跑 + 20 次正式连跑）；
② `tsc` exit 0 · `lint` exit 0 · `e2e:static` **35/35** 全绿（main 上多了一个 static 脚本）。

### ⭐ 收尾这一轮补的证据：「确定性复现」是**load-bearing** 的（不是嘴上说说）

⇒ 把**修法**退回成**旧口径**（`waitForConfirmClickable()` 改回「等动效类被摘掉」，
且 `click()` 去掉 `force: true`）⇒ 跑同一份文件 ⇒ **新增的回归用例立刻红**：

```
× 动效卡在准备态 ⇒ 下拉仍然点得开、状态仍然选得上、提交仍然发生 15385ms
FAIL  |chromium| src/components/pm/project/ProjectTransitionModal.test.tsx
      > 浏览器不出帧时（issue #516 · 回归） > 动效卡在准备态 ⇒ 下拉仍然点得开、状态仍然选得上、提交仍然发生
Error: Test timed out in 15000ms.
      Tests  1 failed | 6 passed (7)
```

⇒ 改回**修法**（同一份文件、只把上面两处改回来）⇒ **7/7 全绿**
⇒ ⇒ **修前必红、修后必绿**是**确定性**的（不靠概率、不靠机器忙）。
（探针改完立刻还原 ⇒ `git diff` 为空 ⇒ **没有把探针混进 PR**。）

## 坑与提醒

- ⚠ **antd 的入场/离场动效是 CSS animation** ⇒ **浏览器不出帧时它永远停在
  「准备态 / 离场开始态」** ⇒ **任何「等动效结束 / 等 DOM 节点消失」的等待都会超时**。
- ⚠ **Playwright 的 `click()` 也依赖 rAF**（判「元素稳定」）⇒ 不出帧时它**挂死**
  ⇒ 用例以 `Test timed out in 15000ms while waiting for click.` 的形态收场。
- ⚠ **rc-motion 的 `-hidden` 类（`leavedClassName`）是「离场动效结束之后」才加的**
  ⇒ 「等 `-hidden`」= 「等浏览器出帧」⇒ 本单把它换成了「浮层已不可交互」。
- ⚠ **弹窗的离场期间它还全屏可见**（实测 `opacity: 1`）⇒ **不能用「不可见」判「关了」**
  ⇒ 要判**组件的关闭契约**（`onOpenChange(false)`）。
- ⚠ **`vitest-browser-react` 的 `render()` 是异步的** ⇒ 一律 `await render(...)`（#493 的坑）。
- ⚠ **别用「加长超时」当修法**：本题的正解是**等对的东西**（等「不再动」而不是等「动画跑完」），
  超时只是**安全网**。
- ⚠ **本工作区的 `frontend/node_modules` 是真实目录拷贝** ⇒ ⛔ 别换成 junction/symlink。
- ⚠ **诊断时别 `taskkill /F /IM node.exe`** ⇒ 那是**全局**杀 node ⇒ 会把同一台机器上
  别的 worker 的 vitest/build 一起打死 ⇒ 只杀自己工作区里的 PID。
- 📌 **范围外的发现**：
  ① **本文件的「下拉关没关」判据（等 `-hidden`）与「弹窗关没关」判据（等 DOM 消失）
  在整仓里不唯一** ⇒ 凡是「等 antd 浮层/弹窗**消失**再继续」的测试都有同一个雷
  ⇒ 建议另开单统一收（本单不动它们）。
  ② **共享助手 `frontend/tests/modal-submit.ts` 的「还在动」判据仍然押在「动效类被摘掉」上**
  ⇒ 浏览器不出帧时它会抛错（#517 已在本文件旁边用本地等待绕开，但**别的文件**仍在用共享助手）
  ⇒ 建议另开单讨论「共享助手要不要也改成「等盒子不动」」。
  ③ **「慢服务 1500ms」这条复现对本文件**不成立**（ProFormSelect 等 `request` 回来才渲染 Select）
  ⇒ **别把它当成这条 flaky 的复现手段**（本单已入库的回归用例用的是「掐掉 rAF」）。
