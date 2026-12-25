# 项目详情页：「概览」页签内容与页签栏留一点间隔（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #578 · PR （本单）
- **一句话**：项目详情页「概览」页签的内容（`Descriptions`）顶到了页签栏下面 ⇒ **只给 `pm-overview-tab` 加 `paddingTop: 16`** ⇒ 其余六个页签与 `Tabs` 的 `styles.header.marginBottom: 0`（#346 口径）**一字不动**。

## 状态

**已完成**（分支 `agent/dev-578` · 提交 `b434ca46`）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `b434ca46` | `frontend/src/pages/module_pm/project/detail.tsx`：`<div data-testid="pm-overview-tab">` ⇒ 加 `style={{ paddingTop: 16 }}`（**只有这一处**）；`Tabs` 的 `styles={{ header: { marginBottom: 0 } }}` **未动**；其余六个页签**未动**；概览内部顺序（基本信息 → 我的统计 → 进度）**未动**。 |
| `b434ca46` | `frontend/src/pages/module_pm/project/detail.test.tsx`：**新增**一个 `describe`（issue #578）三条用例 —— ① 概览容器 `paddingTop` 是 `16px`（`getComputedStyle`）；② ⛔ 页签栏 `marginBottom` 仍是 `0px`（#346 口径不许被带走）；③ 概览内部顺序与内容不变。**既有断言一条没删没改。** |

**下一步（具体到文件与命令）**：无（本单做完；合并与关 issue 由协调者做）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **间隔加在内容容器 `pm-overview-tab` 的 `paddingTop`**，而不是改 `Tabs` 的 `styles.header.marginBottom` | issue ⛔ 明确要求「⛔ 不改 `Tabs` 的 `styles={{ header: { marginBottom: 0 } }}`（#346 收掉页签栏下方 16px 空白带的口径不变）」⇒ 那是**全页签**的间距；人这次只要**概览**这一处 | 改 `styles.header` ⇒ 七个页签**一起**被顶开 ⇒ 违反 issue 且影响面超出需求 |
| **用内联 `style`**，不写 CSS / 不动全局类名 | 仓里的既定口径（#346 / #336 都用 antd 语义化样式 prop 或内联 style），且 PM 模块**不许**出现 `.ant-tabs-nav` 覆盖（守卫 `project-detail-tab-gap.static.cjs` ② 段会红） | 写全局 CSS ⇒ 影响全站所有 Tabs ⇒ 守卫红 |
| **断言用 `getComputedStyle(...).paddingTop === '16px'`**（vitest browser 模式，真实计算样式） | 断言的是**渲染后的实际间距**，不是「源码里写了 16」 ⇒ 内联 style 被人改掉会红 | 只断言源码文本 ⇒ 样式被覆盖/被删也不红 ⇒ 守卫失效 |
| **`project-detail-tab-gap.static.cjs` 一个字没动** | 它断言的是「页签栏 `marginBottom` 收成 0 · 不许负间距 · 不许全局 CSS · 五个页签都在」⇒ 本单**没碰**这些 ⇒ 天然仍绿 | 为了让改动过而改守卫 ⇒ 守卫失去意义 |
| **既有的 e2e 断言（`project-detail-tab-gap.spec.ts`）一字不动** | 它量的是**页签栏下沿 → 面板顶边**（`.ant-tabs-content-active` 的顶边）⇒ 间隔加在**面板内部**⇒ 量到的仍是 `空白带 0px · 文字→内容 12px`（实测已验） | 放宽阈值 ⇒ 把真回归掩盖掉 |

## 怎么验

```bash
cd D:/project/ai-admin-com-worktrees/dev-578/frontend

# ① 单测（详情页）
npx vitest run src/pages/module_pm/project/detail.test.tsx

# ② 类型 + lint（根目录）
cd .. && npm run lint

# ③ 静态守卫（39 个）
npm run e2e:static

# ④ e2e（先 build：playwright 跑生产构建产物）
cd frontend && npm run build && npx playwright test e2e/project-detail-tab-gap.spec.ts e2e/pm-project.spec.ts
```

## 坑与提醒

- ⚠️ **工作区里 `npm run build` 会失败（1063 个 `Module not found`）**：工作区的 `frontend/node_modules` 是**指向主 checkout 的 junction** ⇒ **utoopack（Rust 打包器）解析不过这个 junction**（Node 解析得过 ⇒ vitest / tsc 都正常 ⇒ **只有 build 会炸**）。
  ⇒ **本单的 e2e 是在主 checkout 里 build 的**：主 checkout 签出本分支的两个文件 → `npm run build` → 把 `frontend/dist` 拷进工作区 → 工作区里跑 playwright（`webServer` 用工作区的 `dist`）。
  ⇒ **别把这个报错误判成代码坏了**（它跟本单改动无关，干净工作区也一样炸）。
- ⚠️ **vitest（browser 模式）里 `getComputedStyle` 可用** ⇒ 量内联间距直接用它（本单用它断言 `paddingTop`）。
- ⚠️ **`npx biome lint` 会报 `lint/style/noNonNullAssertion`** —— 但那是**既有代码**（`detail.test.tsx:234`）⇒ 本单新写的代码**没有**这个告警（别顺手改既有行）。
- 📌 **范围外的发现**：给概览加了 16px 上间距 ⇒ 概览内容整体下移 16px ⇒ **详情页概览页签的内容高度多 16px**；实测 `#447` 的溢出读数仍是 **0px**（任务页签），`#346` 的空白带读数不变 ⇒ **暂时不需要另开单**，但如果日后有人抱怨「概览一屏更短」，先知道这里多了一档。
