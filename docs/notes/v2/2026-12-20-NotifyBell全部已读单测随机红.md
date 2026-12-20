# NotifyBell「全部已读」单测随机红（issue #462）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue **#462** · PR **#467**（已合并 · squash · 合并提交 `e67432f`）· milestone **v2.32 · 测试可靠性**
- **一句话**：`frontend/src/components/notify/NotifyBell.test.tsx` 里「**全部已读**」那条用例**随机红**
  （同一份 SHA：CI 的 `push` 事件红、`pull_request` 事件绿）⇒ 根因 = **等错了状态**
  （只等「条目文字可见」，不等「未读数徽标已更新」）⇒ 而「全部已读」按钮是
  `disabled={unreadCount === 0}` ⇒ 未读数还没落到 DOM 上时点它 ⇒ **点击不触发**
  ⇒ `readAllNotify` 永不被调用 ⇒ 断言拿到 0 ⇒ 本单**只改测试的等待口径**，
  **功能代码一行不动**。

## 状态

**已合并** ✅ —— 前置等待补齐 + 同类竞态一并修 + 20 次连跑全绿 + 反向控制证明断言未被放宽
⇒ PR **#467** 已合并（squash · 合并提交 `e67432f`）· issue **#462** 已关闭。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `e67432f`（已合进 main） | 只改 `frontend/src/components/notify/NotifyBell.test.tsx` 一个文件（+18 / −1） |

**逐条改动**（精确到行）：

| # | 位置 | 改了什么 |
| - | ---- | -------- |
| ① | `NotifyBell.test.tsx:156-166`（「全部已读」那条） | **开面板之前**加「等未读数徽标已是 `2`」：`await expect.poll(() => badgeCount()?.textContent ?? null).toBe('2')`（抄同文件 `:96-98` 的正确写法）⇒ 之后按钮才不是 disabled |
| ② | 同上，点按钮之前 | 再加一条**可观察口径**：`await expect.element(page.getByTestId('notify-read-all')).toBeEnabled()` |
| ③ | `NotifyBell.test.tsx:103-118`（「没有未读时不显示数字」那条 · 同类「等错状态」） | 原来只等「请求发出」就断言「没有徽标」⇒ 会在数据还没到时**空过**（徽标本来就没渲染）⇒ 改成等「面板出空态」= feed 已落到 state 上 |

⇒ **既有断言一条没删、没放宽**；**功能代码（`NotifyBell.tsx` / `NotifyPanel.tsx`）一行没动**。

**下一步**：无（本单已合并进 `main`）。

## 根因（★ 定位到源码级）

`frontend/src/components/notify/NotifyPanel.tsx:54-63`：

```tsx
<Button type="link" size="small" disabled={unreadCount === 0} onClick={onReadAll} data-testid="notify-read-all">
  全部已读
</Button>
```

⇒ `unreadCount === 0` 时按钮 **disabled** ⇒ 点它 `onClick` **不触发** ⇒
`readAllNotify` 永不被调用 ⇒ 失败原文就是 `AssertionError: expected +0 to be 1`。

失败用例原来的前置（`:146-156`）只等「条目文字可见」：

```ts
await userEvent.click(screen.getByTestId('notify-bell'));
await expect.element(page.getByText('任务 #12 需求分析')).toBeVisible();  // ← 只等这个
await userEvent.click(page.getByTestId('notify-read-all'));              // ← 这时 unreadCount 可能还是 0
await expect.poll(() => mocks.readAllNotify.mock.calls.length).toBe(1);  // ⇒ 拿到 0 ⇒ 红
```

⇒ 「条目文字可见」**≠**「`unreadCount` 已更新」⇒ 中间有**竞态窗口** ⇒ 撞上就红
⇒ `push` 事件的机器负载/并发度不同 ⇒ 窗口更容易被撞上 ⇒ **同一个 SHA，push 红 / PR 绿**。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只改测试的等待，不改功能代码** | 按钮 `disabled={unreadCount === 0}` 的行为是**对的**（没未读就不该能点）⇒ 功能代码没 bug，bug 在**测试等错了状态** | 去改功能代码去掉 disabled ⇒ 用户能对「0 未读」发一次无意义的 read-all ⇒ 掩盖真问题 |
| **等「未读数徽标已是 2」而不是等「条目文字可见」** | 徽标上的数字**就是** `unread_count` ⇒ 等它就是等按钮解禁的那一刻 | 只等条目文字 ⇒ 竞态窗口仍在 ⇒ 随机红 |
| **额外加一条 `toBeEnabled()` 的可观察口径** | 把「按钮解禁」这件事本身钉成断言 ⇒ 将来 `NotifyPanel.tsx` 改了 disabled 逻辑，用例会**明确地**红在「按钮还是 disabled」而不是红在下游的「调用次数 0」 | 没有它 ⇒ 失败信息指向下游 ⇒ 排查成本高 |
| **反向控制用例在临时文件里做、跑完即删** | 目的是**证明断言没被放宽**，不是留一个永久的反向用例 ⇒ 不进仓 ⇒ 不扩大本单范围 | 把反向控制用例进仓 ⇒ 多一个长期维护点 |

## 怎么验

```bash
cd D:/project/ai-admin-com/frontend
export PLAYWRIGHT_BROWSERS_PATH=D:/pw-browsers

# ① 连跑 20 次（每次概率独立）
for i in $(seq 1 20); do npx vitest run src/components/notify/NotifyBell.test.tsx --reporter=dot 2>&1 | tail -2; done

# ② 整仓单测
npm test

# ③ lint / tsc
npm run lint
npx tsc --noEmit
```

**实测结果（本地 Windows）**：

- ① **20/20 全绿**（每轮 `Tests 7 passed (7)` · FAIL 计数 0）
- ② 整仓 **101 files / 875 tests** 绿
- ③ biome lint 干净 · `tsc --noEmit` **0 error**
- CI：`push` 与 `pull_request` **两个事件下 coverage 单测都 success**（这正是本单要修的「同 SHA 两事件结果不同」）

## 反向控制（证明断言没被删、没被放宽）

在**临时文件**（`__revctl.test.tsx` · 跑完即删 · **未进仓**）里造「feed 的 `unread_count = 0`」这个坏状态：

- **旧口径** ⇒ 红在与 CI 完全相同的那句：`AssertionError: expected +0 to be 1`
  ⇒ ⇒ 证明**那条断言还在、还咬得住**；
- **新口径** ⇒ 红在**新的前置**上：`expected null to be "2"`
  ⇒ ⇒ 即根本走不到点击那一步 ⇒ 竞态窗口被彻底关掉。

## 坑与提醒

- ⚠️ **`expect.element(...)`（vitest-browser）本身会轮询重试** ⇒ 问题**不在**「它不重试」
  ⇒ 而在**等错了状态**（等的是条目文字，不是未读数）⇒ **别把 `expect.element` 换成别的写法**；
- ⚠️ **antd 的 Badge：count 为 0 时整个徽标都不渲染** ⇒ `badgeCount()` 返回 `null`
  ⇒ 「没有未读时不显示数字」那条用例若只等「请求发出」就断言「没有徽标」⇒ 会**空过**；
- ⚠️ **vitest 是浏览器模式**（`@vitest/browser-playwright`）⇒ 本机要
  `PLAYWRIGHT_BROWSERS_PATH=D:/pw-browsers`，否则单测起不来浏览器；
- ⚠️ **`npx tsc --noEmit` 前要先 `npx max setup`** ⇒ 否则 `src/.umi` 没生成
  ⇒ 一堆 `@umijs/max` 的假报错；
- ⚠️ **本单是「push 事件红 / PR 事件绿」型 flaky 的典型样本** ⇒ 与 #453（uuid 随机红）
  **是两类问题**（那条是**定位依赖 DOM id**，这条是**等错状态**）⇒ 方向一致但根因不同。

## 范围外的发现

- 无（本单只修一条文件里的两处前置等待）。
