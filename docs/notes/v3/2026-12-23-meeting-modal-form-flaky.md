# 修 `MeetingModalForm`「编辑时回填已有记录」的既有 flaky（2026-12-23）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #509 · PR #514
- **一句话**：修一条**既有 flaky**（`MeetingModalForm.test.tsx` 的「编辑时回填已有记录」随机红）⇒ 根因是**等待条件写错**（等的是「远程候选渲染出的名字」这个派生状态，而它的到达时间不由测试决定）⇒ 改成**先等「因」（远程候选真的被请求）再等「果」（名字真的渲染出来）**，⛔ **组件与业务行为一字未改**。

## 状态

**已合并**（2026-12-23 合并进 `main`，squash 提交 `1789ef8`；PR #514 · issue #509 已随之关闭）。

> 合并前：根因已定位并**确定性复现**（慢 mock ⇒ 修前必红、修后必绿）· 连跑 25 次（无负载）+ 20 次（有负载）全绿 · 既有断言期望值一字未动 · 无 skip / retry · 组件与业务行为一字未改 · CI 全绿、无未解决 review thread，由协调者合并。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `45340d1` | `frontend/src/components/pm/meeting/MeetingModalForm.test.tsx` —— ⭐ **只改「参会人回填成张三」那一条的等待逻辑**：先 `await vi.waitFor(() => expect(mocks.listUsers).toHaveBeenCalled(), { timeout: 10_000 })`（等**因**：远程候选真的被请求），再 `await vi.waitFor(() => expect(...textContent).toContain('张三'), { timeout: 10_000 })`（等**果**：名字真的渲染出来）⇒ ⛔ **既有断言的期望值一个字没动**（`toContain('张三')` 原样）· ⛔ **没有 skip / retry** · ⛔ **组件（`MeetingModalForm.tsx`）一字未改** |

**下一步（收尾）**：无 —— PR #514 已合并、issue #509 已关闭。⚠️ **范围外的发现**：整仓另有 4 个**同族** flaky（`ProjectTransitionModal` / 角色权限弹窗 / AI 对话页 / 项目筛选面板 ⇒ 都是 `testTimeout(15s)` 被打满）⇒ 建议**另开单**（同属 v3.2 · 测试可靠性线）。

## 根因（★ 最值钱的部分）

**属于哪一类：等待条件写错**（表现上带**测试环境时序**：机器越忙越慢）。

1. 「张三」**不是表单自己算出来的** —— 它是 `ProFormSelect` 把 `listUsers` 的**远程候选**渲染成 label 的结果
   ⇒ pro-components 3.1.15+ **要等 `request` 回来才把下拉（连同 label）渲染出来**。
2. ⇒ **「候选什么时候回来」不固定**（实测，同一份代码两种形态）：
   - **命中缓存**（同一个文件里前一个用例已经把**同一个 key** 拉过 ⇒ SWR 模块级缓存命中）⇒ label **0ms** 就出现；
   - **没命中** ⇒ 要等 `debounceTime`(300ms) 的防抖 + 一次往返 ⇒ 实测 **233~279ms**（机器越忙越久）。
3. ⇒ 原写法把 **`vi.waitFor` 的 1s 默认预算**押在这条管线上 ⇒ CI / 并行跑 / 机器忙时被突破 ⇒ **随机红**。
4. **失败形态（实测）**：`AssertionError: expected '编辑会议记录会议名称会议时间会议时长参会人1状态待召开会议纪要取 消确 认' to contain '张三'`
   ⇒ 注意 **`参会人1`**：候选没回来时，下拉显示的是**原始 id**，不是名字 ⇒ **一眼就能看出是「远程候选没到」而不是「回填错了」**。

### ⭐ 确定性复现（证明改的是根因，不是运气）

把 mock 改成**慢 1500ms** 的服务（**同一份代码**，只改 mock 的延迟）：

| 版本 | 结果 |
| ---- | ---- |
| 修前（1s 默认预算） | ❌ **必红**：`expected '…参会人1状态…' to contain '张三'`（`Tests 1 failed \| 3 passed`） |
| 修后（等因 → 等果） | ✅ **必绿**（`Tests 4 passed (4)`） |

⇒ 这就是「**不是靠加 await / 加重试糊过去**」的证据：修的是**等待的对象**，不是运气。

## 决策记录

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只改测试的等待逻辑，不动组件** | 组件行为是对的（名字来自远程候选是产品行为）；改组件去「塞初始 options」会**改业务行为**（`ProFormSelect` 在 `request` 模式下**忽略** `fieldProps.options` ⇒ 要塞就得改用法 ⇒ 越界） | 越界改组件 ⇒ 业务行为变了 ⇒ review 打回 |
| **等「因」再等「果」，而不是只把超时调大** | 只调大超时 = 题目里明令禁止的「加长超时糊过去」；先等请求 ⇒ 失败时能直接看出是「候选没来」还是「名字没渲染」 | 只调超时 ⇒ 掩盖根因 ⇒ 下次换个慢服务还会红 |
| **预算用 `{ timeout: 10_000 }`** | **仓库既有惯例**（`TaskModalForm.test.tsx` / `ProjectModalForm.test.tsx` / `ProjectTransitionModal.test.tsx` 的同一族修法 · issue #453 —— 那边记的根因一字不差：「`ProFormSelect` 要等 `request` 回来才渲染 ⇒ 回来的时机不固定 ⇒ 随机红」）⇒ 同一族问题、同一族修法 | 另起一套写法 ⇒ 下一棒看不懂为什么不一致 |
| **不改任何既有断言的期望值** | issue 的硬要求 ⇒ diff 里 `toContain('张三')` 必须原样 | 放松断言 ⇒ 把 flaky 藏起来而不是修好 |
| **不修整仓里别的同族 flaky** | issue #509 只点了 `MeetingModalForm` ⇒ 越界 ⇒ 已在 PR 正文「范围外的发现」里记下 | 越界 ⇒ scope creep |

## 怎么验

```bash
cd frontend

# ① 连跑 ≥ 20 次（仓库自带的抗 flaky 脚本；任一次失败立刻停）
node scripts/repeat-vitest.mjs src/components/pm/meeting/MeetingModalForm.test.tsx 25
#   → ✅ 连跑 25 次全绿

# ② 机器有负载时再连跑 20 次（flaky 只在机器忙时现形）
npx vitest run &
node scripts/repeat-vitest.mjs src/components/pm/meeting/MeetingModalForm.test.tsx 20
#   → ✅ 连跑 20 次全绿（单次用时最长 35.2s ⇒ 负载确实在）

# ③ 类型 / lint / 静态守卫
npx tsc --noEmit     # → 无输出，exit 0
npm run lint         # → Checked 494 files … Found 9 warnings（既有告警）… exit 0
npm run e2e:static   # → ✓ 全部 34 个 static 脚本通过
```

**实测结果**：

- ① 无负载 **25/25 全绿**；② 有负载 **20/20 全绿**；
- ③ `tsc` exit 0 · `lint` exit 0（9 条既有告警）· `e2e:static` **34/34 通过**；
- **整仓** `npx vitest run` 连跑 9 轮 ⇒ **本文件 0 次红**。

## 坑与提醒

- ⚠ **`ProFormSelect` 的 label 来自远程候选** ⇒ 「等一个远程数据渲染出来的文案」时，**到达时间是双峰的**（缓存命中 0ms / 未命中 ~300ms）⇒ 别拿 1s 的默认预算去赌它 ⇒ 用仓库惯例的 10s + **先等请求再等 DOM**。
- ⚠ **失败信息里看 `参会人1`** ⇒ 「下拉显示原始 id」= **候选没到**（不是回填错）—— 这是这类 flaky 的一眼识别法。
- ⚠ **`vitest-browser-react` 的 `render()` 是异步的** ⇒ 一律 `await render(...)`（#493 的坑）。
- ⚠ **本工作区的 `frontend/node_modules` 是真实目录拷贝** ⇒ ⛔ 别换成 junction/symlink。
- ⚠ **别用「加长超时」当修法**：本题的正解是**等对的东西**（先等请求 ⇒ 再等 DOM），超时只是**安全网**。
- 📌 **范围外的发现**：整仓连跑 9 轮里偶发红的**别的**文件（同一族「等远程/异步数据」的写法）：`ProjectTransitionModal.test.tsx`（「提交调 transitionProject」）· 角色权限弹窗（「什么都不动直接提交…」）· AI 对话页（「发一句话 ⇒ 显示模型的回复」）· 项目筛选面板（「点「筛选」后弹出面板…」）—— 失败时长都在 13~20s ⇒ 是 `testTimeout(15s)` 被打满 ⇒ **机器负载型 flaky** ⇒ 建议**另开单**统一收（本单不动它们）。
