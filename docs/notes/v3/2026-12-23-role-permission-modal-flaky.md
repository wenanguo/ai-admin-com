# 修 `PermissionModal`（角色权限弹窗）的既有 flaky（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #517 · PR #517（本次 PR）
- **一句话**：修一条**既有 flaky**（`PermissionModal.test.tsx` 随机红，形态是
  `testTimeout(15s)` 被打满）⇒ 根因是 **「等待条件写错」**（等的是
  「**入场动画跑完了**」/「**元素稳定了**」这两个**由浏览器出不出帧决定**的状态，
  而不是「按钮已经不在动」）⇒ 改成 **等「按钮不动了」+ 点击不再等浏览器出帧**，
  ⛔ **组件与业务行为一字未改**。

## 状态

**已合并**（2026-12-23 合并进 `main`，squash 提交 `44de7c8`；PR #528 · issue #517 已随之关闭）。

> 合并前：根因已自己定位（**与 #509 不同根因**：等待条件写错 · 触发条件是测试环境时序）· 确定性复现（掐掉 `requestAnimationFrame` ⇒ 修前必红、修后必绿，并已入库成回归用例）· 连跑 22 次全绿 · 既有断言期望值一字未动 · 无 skip / retry / 加长超时 · 组件与业务行为一字未改 · CI 全绿、无未解决 review thread，由协调者合并。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| 本次 PR | `frontend/src/pages/module_system/role/PermissionModal.test.tsx` —— ⭐ **只改测试的等待/点击逻辑**：① 新增本地等待 `waitForConfirmClickable()`（等「在 footer 里 + 没禁用 + **盒子不再变**」，**不等动效类被摘掉**）；② 新增 `clickConfirm()`（`click({ force: true })` ⇒ 不再等 Playwright 用 rAF 判「元素稳定」）；③ 6 处「点确定」全部改用这两个助手；④ **新增两条负例**：动画在跑时本地等待**不放行** + 「浏览器不出帧」时仍然点得准、提交仍然发生 ⇒ ⛔ **既有断言的期望值一个字没动** · ⛔ **没有 skip / retry** · ⛔ **组件（`PermissionModal.tsx`）一字未改** |

**下一步（收尾）**：PR 的 CI 全绿 + 无未解决 review thread ⇒ 由协调者合并
（**开发 agent 不合并、不关 issue**）。

## 根因（★ 最值钱的部分）

**属于哪一类：等待条件写错**（触发条件是**测试环境时序**：浏览器**不出帧**）。

### ① 现场：红在哪条用例、失败原文长什么样

- **单文件连跑 15 次 ⇒ 第 2 次红**（`frontend/scripts/repeat-vitest.mjs`），
  红的用例是 **`同一个角色、但记录里的菜单变了 ⇒ 表单跟着重建(不提交旧菜单)`**
  （**不是** #509 那条 issue 里猜的「什么都不动直接提交」⇒ ⇒ **不许假设根因相同**这条
  在本单再次被验证：症状像，根因得自己定位）。
- **失败断言原文**（抄自 `D:/tmp-517/run-2.log`）：

  ```
  FAIL  |chromium| src/pages/module_system/role/PermissionModal.test.tsx
         > 角色授权弹窗的预填 > 同一个角色、但记录里的菜单变了 ⇒ 表单跟着重建(不提交旧菜单)
  Error: Test timed out in 15000ms while waiting for click.
  If this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout".
  ```

  ⇒ **「Test timed out in 15000ms **while waiting for click**」** ⇒
  **不是**断言不等期望值，而是**那一下点击一直挂着**，直到 vitest 的
  `testTimeout(15s)` 把它打死（⇒ 与 #509 那条 note 记的「13~20s」对得上）。

### ② 机制：**这两处等待/点击都押在「浏览器会出帧」上**

1. **共享助手 `@root/tests/modal-submit` 的 `waitForSubmitButtonReady()`**
   判「还在动」用的是 **rc-motion 的动效类**（`.ant-modal` 上有没有
   `appear/enter/leave`）⇒ ⚠️ **那个类要等动画跑完才被摘掉**
   ⇒ ⇒ 它实际上在等「**浏览器出帧把 CSS 动画跑完**」。
   而 antd 的入场动效是 **CSS animation**、rc-motion 把 `-prepare` 换成 `-active`
   （动画真正开始）也是靠 **`requestAnimationFrame`** ⇒
   ⇒ **浏览器一旦不出帧，动效永远停在半路，动效类永远不摘**
   ⇒ `submitButtonState()` 永远报 `'animating'`
   ⇒ `waitForSubmitButtonReady()` **10 秒后抛错**。
2. **Playwright 的 `click()`** 的 actionability 检查里有一条「**元素必须稳定**」，
   而「稳定」是**用 rAF 连采两帧**判定的 ⇒
   ⇒ 浏览器不出帧时这一关**永远过不去** ⇒ `click()` 一直挂着
   ⇒ 用例被 `testTimeout(15s)` 打死（**上面那条现场日志就是这个形态**）。

### ③ 证据（**实测**，不是推断）

- **诊断用例**（临时文件，已删）：在弹窗挂载后**掐掉 `window.requestAnimationFrame`**
  （= 模拟「浏览器不出帧」）⇒ 采样 3 秒 ⇒ **`requestAnimationFrame` 次数 = 0**
  ⇒ 同时 `submitButtonState()` 恒为 `'animating'`、
  `.ant-modal` 的 class 停在 `ant-zoom-appear|ant-zoom-appear-prepare`。
  （同一台机器、同一份代码，**不掐 rAF 时 rAF 计数 185 次/3 秒** ⇒ 60fps 正常。）
- **antd 的 CSS**（`node_modules/antd/dist/antd.css`）解释了「为什么动效类不摘就点不动」：

  ```css
  .ant-zoom-appear { transform: none; opacity: 0; animation-play-state: paused; }
  .ant-zoom-appear.ant-zoom-appear-active { animation-name: antZoomIn; animation-play-state: running; }
  .ant-zoom-appear { transform: scale(0); opacity: 0; }
  .ant-zoom-appear-prepare { transform: none; }
  ```

  ⇒ 卡在「准备态」时：弹窗停在**最终位置**（`transform: none`）但**透明**
  ⇒ **按钮其实不在动**（可以点），只是**动效类永远不摘** ⇒ 共享助手永远说「还在动」。
- **「修前必红」的确定性复现**（同一份代码，**只掐 rAF**）：

  ```
  等待 → Error: 等了 4000ms,「确定」按钮仍然不能点(当前状态:animating)
  ```

  ⇒ **修前必红**（共享助手 10 秒后抛错）；**修后必绿**（本地等待放行 + 提交成功）。

### ④ 为什么「浏览器会不出帧」不是测试能控制的

- 整仓并行跑（CI 的 `flaky-frontend.yml` 就是**整仓 10 轮**）⇒ 同一个浏览器里
  有几十个测试页 ⇒ **只有前台那个页出帧** ⇒ 别的页的 rAF 可能长期不跑
  ⇒ 这与 #193 那次 note 记的「**单文件连跑 45/45 全绿，整仓连跑才有红**」完全吻合。
- 本地也会发生（本次单文件跑就红了一次）⇒ 机器被抢 / 窗口被遮时同样会停帧。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只改测试的等待/点击逻辑，不动组件** | 组件行为是对的（弹窗有入场动效是产品行为）；改组件去「去掉动效」会**改业务行为** ⇒ 越界 | 越界改组件 ⇒ 业务行为变了 ⇒ review 打回 |
| **等「按钮不动了」，不等「动效类被摘掉」** | 我们真正要的前提是「点得准」，而「点得准」= 在 footer 里 + 没禁用 + **盒子不再变**；「动效类被摘掉」只是它的**一个充分不必要条件**（浏览器不出帧时它永远达不成） | 等「动效类」⇒ 浏览器不出帧时**必红**（10s 超时）⇒ 这就是本次的根因 |
| **点击用 `click({ force: true })`** | Playwright 的「元素必须稳定」判定**靠 rAF** ⇒ 不出帧时永远过不去 ⇒ `click()` 挂死 ⇒ 15s 超时。`force` 只**跳过 actionability**，点击本身**还是真·鼠标点击**（照样走 hit-test 与事件派发） | 不用 force ⇒ 「点确定」这条路径仍然依赖出帧 ⇒ flaky 还在 |
| **不改成 `element.click()`（DOM 派发）** | 那会**丢掉「这一下真的点到了那个按钮」的真实性**（hit-test / 事件派发全绕过）⇒ 削弱既有断言 | 用 DOM click ⇒ 测试变弱 ⇒ review 打回 |
| **`-prepare`（准备态）先按住，卡住超过 2s 才放行** | rc-motion 的「准备态」里按钮**已经在最终位置、不动**（`transform: none`）⇒ 本来就点得准；但**下一帧动画就要开始、按钮要缩放** ⇒ 不能在那个窗口里放行（否则会重新打开 #193 那个竞态）。⇒ 用「卡住 2s」区分「准备态」与「动画永远不会开始」 | 一律放行准备态 ⇒ #193 的竞态窗口被重新打开 ⇒ 本单等于把老 bug 请回来 |
| **新增负例，而不是改既有负例** | 既有负例钉的是**共享助手**；本地等待是**另一道门** ⇒ 必须**自己**被钉住，否则「把等待换成 sleep」也没人会发现 ⇒ 负例必须是 **load-bearing** 的 | 不加负例 ⇒ 本地等待没有守卫 ⇒ 下次有人改坏没人拦 |
| **不修共享助手 `frontend/tests/modal-submit.ts`** | 它是 **issue #193** 给「两个文件」共用的（`user/ModalForm.test.tsx` 也在用）⇒ 改它会**改变别的测试文件的行为** ⇒ 超出本单边界（issue #517 只点了角色权限弹窗）⇒ 本单只在**自己这个文件**里加本地等待 | 越界改共享文件 ⇒ 别的文件的语义被悄悄改掉 ⇒ review 打回 |
| **不加长超时、不加重试、不放松断言** | issue #517 的硬要求 | 糊过去 ⇒ 下次换个慢机器还会红 |

## 怎么验

```bash
cd frontend

# ① 连跑 ≥ 20 次（仓库自带的抗 flaky 脚本；任一次失败立刻停）
node scripts/repeat-vitest.mjs src/pages/module_system/role/PermissionModal.test.tsx 22
#   → ✅ 连跑 22 次全绿（每次约 40~80s）

# ② 单文件跑（Vitest 自带）
npx vitest run src/pages/module_system/role/PermissionModal.test.tsx
#   → ✅ Tests 14 passed (14)

# ③ 类型 / lint / 静态守卫
npx tsc --noEmit     # → 无输出，exit 0
npm run lint         # → exit 0
npm run e2e:static   # → ✓ 全部 static 脚本通过
```

**实测结果**：

- ① **22/22 全绿**（命令与次数见上，PR 正文里也抄了一份）；
- ③ `tsc` exit 0 · `lint` exit 0 · `e2e:static` 全绿。

## 坑与提醒

- ⚠ **antd 的入场动效靠 CSS animation + rAF** ⇒ 「浏览器不出帧」时它**永远停在准备态**
  （弹窗透明、动效类不摘）⇒ **任何「等动效结束」的等待都会超时**。
- ⚠ **Playwright 的 `click()` 也依赖 rAF**（判「元素稳定」）⇒ 不出帧时它**挂死**
  ⇒ 用例以 `Test timed out in 15000ms while waiting for click.` 的形态收场。
- ⚠ **`vitest-browser-react` 的 `render()` 是异步的** ⇒ 一律 `await render(...)`（#493 的坑）。
- ⚠ **别用「加长超时」当修法**：本题的正解是**等对的东西**（等「按钮不动」而不是等「动画跑完」），
  超时只是**安全网**。
- ⚠ **本工作区的 `frontend/node_modules` 是真实目录拷贝** ⇒ ⛔ 别换成 junction/symlink。
- ⚠ **诊断时别 `taskkill /F /IM node.exe`** ⇒ 那是**全局**杀 node ⇒ 会把同一台机器上
  别的 worker 的 vitest/build 一起打死 ⇒ 只杀自己工作区里的 PID。
- 📌 **范围外的发现**：这条根因（**等「动效结束」/等 Playwright 的 actionability**）
  **不是本文件独有** ⇒ 整仓里凡是「等动效类消失再点确定」或「直接 `locator.click()`」
  的地方都有同样的雷（`user/ModalForm.test.tsx` 用的是共享助手 ⇒ 同一个坑）⇒
  **建议另开单**统一收（本单不动它们）。
