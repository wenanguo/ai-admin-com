# 修「AI 对话页（/ai）」的既有 flaky（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #518 · PR（本次）
- **一句话**：修一条**既有 flaky**（`frontend/src/pages/ai/index.test.tsx` 随机红，
  形态是 `locator.click` 挂死 ⇒ `testTimeout(15s)` 被打满）
  ⇒ 根因是 **「等待条件写错」**（等的是「Playwright 的 actionability 全绿」这个
  **由浏览器出帧时钟（rAF）决定**的状态，而不是「这一下点击已经发生」）
  ⇒ 改成 **点击不等那道「元素稳定」的闸**（`force: true` ⇒ 仍是真·鼠标点击）
  + **把跳过的语义显式补回来**（按钮在 DOM 里 + 没被禁用），
  ⛔ **组件与业务行为一字未改**。

## 状态

**已合并**（2026-12-23 合并进 `main`，squash 提交 `ed06984`；PR #530 · issue #518 已随之关闭）。

> 合并前：根因**已自己定位**（**与 #509 / #517 都不完全同源**，见下）
> · 确定性复现**已入库成回归用例**（修前必红 / 修后必绿，实测 5/5）
> · 连跑 **20 次**（无负载）+ **10 次**（带整仓负载）全绿
> · 既有断言期望值一字未动 · 无 skip / retry / 单纯加长超时 · 组件一字未改。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| 本次 PR | `frontend/src/pages/ai/index.test.tsx` —— ⭐ **只改测试的点击/等待逻辑**：① 新增本地助手 `clickSend()`（先断言「按钮在 DOM 里 + 没被禁用」⇒ **这两件事不依赖出帧**；再 `userEvent.click(locator, { force: true })` ⇒ **跳过 Playwright 的 actionability**）；② 9 处「点发送」全部改用它；③ **新增一条回归用例**（见下）⇒ ⛔ **既有断言的期望值一个字没动** · ⛔ **没有 skip / retry** · ⛔ **组件（`index.tsx`）一字未改** |

**下一步（收尾）**：PR 的 CI 全绿 + 无未解决 review thread ⇒ 由协调者合并
（**开发 agent 不合并、不关 issue**）。

## 根因（★ 最值钱的部分）

**属于哪一类：等待条件写错**（**触发条件是「测试环境时序」：浏览器长时间不出帧**）。

⛔ **不许假设根因相同**：本单的失败管线与 #509（「远程候选 label 到达时间不固定」）
和 #517（「rc-motion 动效类 + Playwright click」）**都不完全一样** ——
本文件**没有** `ProFormSelect`、**没有** rc-motion 动效（没有弹窗），
失败发生在**一处**：`locator.click()` 的 actionability。

### ① 现场：红在哪条用例、失败原文长什么样

- **单文件连跑 25 次（在整仓并行负载下）⇒ 第 11 / 19 / 23 次红**（3/25），
  红的用例**每次都是同一条**：
  **`发一句话 ⇒ 显示模型的回复（并带上模型元信息）`**（= 本文件第一条用例）。
- **失败断言原文**（抄自实测日志）：

  ```
  FAIL  |chromium| src/pages/ai/index.test.tsx > AI 聊天页 /ai（issue #484） > 发一句话 ⇒ 显示模型的回复（并带上模型元信息）
  TimeoutError: locator.click: Timeout 14697ms exceeded.
  Call log:
    - waiting for locator('[data-vitest="true"]').contentFrame().getByTestId('ai-chat-send')
      - locator resolved to <button type="button" data-testid="ai-chat-send" class="ant-btn css-dev-only-do-not-override-nsjaak css-var-root ant-btn-primary ant-btn-color-primary ant-btn-variant-solid">…</button>
    - attempting click action
      - waiting for element to be visible, enabled and stable
  ```

  ⇒ **不是断言不等期望值**，而是**那一下点击一直挂着**（`locator.click` 自己的超时
  ≈ vitest 的 `testTimeout(15s)`）⇒ call log 停在最后一行
  **「waiting for element to be visible, enabled and stable」** ⇒
  ⇒ **卡住的是「stable」那一关**（可见 / 可用都是好的：元素已解析出来，是个可点的按钮）。

### ② 机制：**「stable」这一关靠浏览器的出帧时钟**

`vitest/browser` 的 `userEvent.click(locator)` ⇒ 底层是 **Playwright 的 `locator.click()`**
⇒ 它在真点下去之前有一道 actionability 检查：「visible、enabled、**stable**、receives pointer events」。

`stable` 的实现（`playwright-core/lib/coreBundle.js` ⇒ injectedScript 的
`_checkElementIsStable`，实测抄出来的原文）：

```js
const check = () => {
  const time = performance.now();
  if (this._stableRafCount > 1 && time - lastTime < 15) return continuePolling;  // 两次采样至少隔 15ms
  lastTime = time;
  const clientRect = element.getBoundingClientRect();
  const rect = { x: clientRect.top, y: clientRect.left, width: clientRect.width, height: clientRect.height };
  if (lastRect) {
    const samePosition = rect.x === lastRect.x && rect.y === lastRect.y && rect.width === lastRect.width && rect.height === lastRect.height;
    if (!samePosition) return false;                       // 盒子变了 ⇒ 不稳定 ⇒ 重新开始
    if (++stableRafCounter >= this._stableRafCount) return true;
  }
  lastRect = rect;
  return continuePolling;
};
const raf = () => { … this.utils.builtins.requestAnimationFrame(raf); };   // ⭐ 采样靠 rAF
```

⇒ **采样完全靠 `requestAnimationFrame`** ⇒ **浏览器不出帧 ⇒ 这一关永远做不完**
⇒ `locator.click()` 一直挂着 ⇒ 直到 `testTimeout(15s)` 把它打死。

### ③ 证据（**实测**，不是推断）

- **帧计数探针**（用 `setInterval(50ms)` 采样 `document.timeline.currentTime`，
  **不自己跑 rAF 循环**，免得「把帧续上」掩盖问题）：
  **一次挂死的点击里，14 秒只出了 2 帧**（采样 286 次 ⇒ 定时器正常，只有帧没了）。
- **空闲时的帧是「按需」的**：另一次探针里，页面挂着的 Web Animations 动画
  `animation.currentTime` **一直停在 0** ⇒ 文档时间线没走 ⇒ **确实没出帧**。
- **对照**：不挂负载时，同一文件连跑 5 次全绿、点击耗时 ~160ms（帧正常 ⇒ 闸门很快通过）。
- **同族现场**（同一台机器、整仓并行）：`TaskViewSwitcher` / `NotifyBell` /
  `ProjectTransitionModal` / `PermissionModal` 也出现**一模一样**的失败形态
  （`Test timed out in 15000ms while waiting for click.`）⇒
  ⇒ **这不是本文件独有**，是**整仓凡是 `locator.click()` 的地方**都有的雷。

### ④ 为什么「浏览器会不出帧」不是测试能控制的

- 整仓并行跑（CI 的 `flaky-frontend.yml` 跑整仓 10 轮）⇒ 同一个浏览器里有几十个测试页
  ⇒ 机器被抢 ⇒ 渲染进程被饿着 ⇒ **帧变得极稀**（实测 14 秒 2 帧）；
- 本地也会发生（本单单文件连跑就红了 3 次）⇒ 机器忙 / 窗口被遮 / 兄弟 worker 抢 CPU 时同样会停帧。

## ⭐ 确定性复现（**已入库成回归用例** · PM 的验收要求）

**「浏览器不出帧」没法在测试里直接制造** ⇒ 回归用例改用**等价物**：
**每一帧都改一次按钮的盒子**（`requestAnimationFrame` 循环里改宽度）
⇒ Playwright 的两次采样（至少隔 15ms）拿到的盒子**必然不同**
⇒ **「stable」这一关同样永远过不去** ⇒ **老写法必挂**。

用例在 `frontend/src/pages/ai/index.test.tsx`：

```
describe('AI 聊天页 /ai · Playwright 的「元素稳定」判定过不去时（issue #518 · 回归）')
  it('按钮的盒子每帧都在变 ⇒ 这一下点击仍然打得准（老写法必挂）')
```

| 版本 | 结果（实测） |
| ---- | ------------ |
| **修前**（`userEvent.click(locator)`，不带 `force`） | ❌ **必红**：`TimeoutError: locator.click: Timeout 4000ms exceeded.`（实测 **5/5**；把修好的版本改回老写法后，本用例与第一条用例**一起红**，2/2） |
| **修后**（`clickSend()` ⇒ `force: true`） | ✅ **必绿**（实测：点击 **35~149ms** 完成，回复照常出现，`/ai-api/chat` 照常发出） |

⇒ 这就是「**改的是根因不是运气**」的证明：把修法退回去 ⇒ 立刻红。

## 决策记录

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只改测试的点击逻辑，不动组件** | 组件行为是对的（按钮该怎样还怎样）；改组件去「去掉动效 / 固定盒子」是**改业务行为** ⇒ 越界 | 越界改组件 ⇒ 业务行为变了 ⇒ review 打回 |
| **点击用 `force: true`** | Playwright 的「stable」闸**靠 rAF** ⇒ 不出帧时**永远过不去** ⇒ 这是唯一能既保留「真·鼠标点击」又不依赖出帧的写法（`force` 只跳过 actionability，**事件派发与命中坐标照旧**） | 不用 force ⇒ 这条路径仍然依赖出帧 ⇒ flaky 还在 |
| **⛔ 不改成 `element.click()`（DOM 派发）** | 那会丢掉「这一下真的点到了那个按钮」的真实性（hit-test / 事件派发全绕过）⇒ 削弱既有断言 | 用 DOM click ⇒ 测试变弱 ⇒ review 打回 |
| **把 `force` 跳过的语义显式补回来**（断言「按钮在 DOM 里 + 没被禁用」） | `force` 跳过的正是「visible / enabled」这两关 ⇒ 不补回来就等于**悄悄放松了既有断言的强度** ⇒ ⛔ 违反 issue 的「不许放松既有断言」 | 不补 ⇒ 等于把断言弄弱了 ⇒ 违禁 |
| **不改成 `waitForTimeout` / 不加 retry / 不加长超时** | issue 的硬要求；而且「加长超时」对「闸门永远过不去」这种形态**根本没用**（它不是慢，是过不去） | 糊过去 ⇒ 下次换台慢机器还会红 |
| **回归用例用「每帧改盒子」而不是「掐 rAF」** | Playwright 的采样在 **utility world**（`utils.builtins.requestAnimationFrame`）⇒ 在页面里 stub `window.requestAnimationFrame` **影响不到它**（实测：掐掉主世界的 rAF 后点击照样 698ms 通过）⇒ 只能改「盒子每帧都在变」这条等价路径 | 用「掐主世界 rAF」⇒ 回归用例**没有牙**（老写法照样绿） |
| **不动 `index.tsx` / 不动别的测试的期望值 / 不删既有测试** | issue 的边界 | 越界 ⇒ review 打回 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/feat-518/frontend

# ① 连跑 ≥ 20 次（仓库自带的抗 flaky 脚本；任一次失败立刻停）
node scripts/repeat-vitest.mjs src/pages/ai/index.test.tsx 20
#   → ✅ 连跑 20 次全绿（每次 10 passed (10)）

# ② 带负载再连跑 10 次（flaky 只在机器忙时现形 ⇒ 同时跑一份整仓）
node node_modules/vitest/vitest.mjs run &            # 整仓并行，抢浏览器
for i in $(seq 1 5); do node node_modules/vitest/vitest.mjs run src/pages/ai/index.test.tsx; done
#   → ✅ 5/5 全绿（两批共 10/10 全绿）

# ③ 类型 / lint / 静态守卫
npx tsc --noEmit     # → 无输出，exit 0
npm run lint         # → Checked 494 files … Found 9 warnings（既有告警）… exit 0
npm run e2e:static   # → ✓ 全部 34 个 static 脚本通过
```

**实测结果**：

- ① 无负载 **20/20 全绿**；② 带整仓负载 **10/10 全绿**；
- ③ `tsc` exit 0 · `lint` exit 0（9 条既有告警）· `e2e:static` **34/34 通过**；
- **修前对照**：同一台机器、同一份代码，只把 `clickSend()` 改回老写法
  ⇒ 本文件的**第一条用例 + 回归用例一起红**（2/2）⇒ 回归用例是 load-bearing 的。

## 坑与提醒

- ⚠ **`vitest/browser` 的 `userEvent.click(locator)` = Playwright 的 `locator.click()`**
  ⇒ 它有一道**靠 rAF 采样**的「元素稳定」闸 ⇒ **浏览器不出帧 ⇒ 点不动**。
- ⚠ **失败形态长这样**：`TimeoutError: locator.click: Timeout 14xxxms exceeded.`
  + call log 停在 `waiting for element to be visible, enabled and stable`
  ⇒ **一眼可辨**（不是断言失败、不是找不到元素）。
- ⚠ **别用「掐 `window.requestAnimationFrame`」来复现这条** ⇒ Playwright 的采样在
  **utility world** ⇒ 页面里 stub 主世界的 rAF **对它无效**（实测：照样点得动）。
- ⚠ **别用「加长超时」当修法**：这条不是「慢」，是**闸门过不去** ⇒ 超时再大也没用。
- ⚠ **`vitest-browser-react` 的 `render()` 是异步的** ⇒ 一律 `await render(...)`（#493 的坑）。
- ⚠ **本工作区的 `frontend/node_modules` 是真实目录拷贝** ⇒ ⛔ 别换成 junction/symlink。
- ⚠ **`npx tsc --noEmit` 报 `'@umijs/max' has no exported member 'request'`**
  ⇒ 是缺 `frontend/src/.umi`（gitignore）⇒ 跑 `npx max setup`（**不是代码改动**）。
- 📌 **范围外的发现**：这条根因（**Playwright 的 actionability 依赖浏览器出帧**）
  **不是本文件独有** ⇒ 整仓凡是 `locator.click()` / `userEvent.click(locator)` 的地方
  都有同一个雷（实测同批红的 `TaskViewSwitcher` / `NotifyBell` /
  `ProjectTransitionModal` / `PermissionModal` 都是这个形态）
  ⇒ **建议另开单**统一收（本单只碰 `/ai` 这一个文件）。
