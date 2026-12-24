# 评论回复改线程式嵌套（issue #574）（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #574 · PR #576 · 上一棒 #564（PR #569 · `0087fe9`，卡片式 + 嵌套回复）
- **一句话**：把评论区里**回复的展示结构**从「子回复也是一张带边框的独立卡片、回复框另起一块」改成
  **线程式嵌套** —— 子回复**嵌在父评论卡片里面**，缩进 + 左侧 **2px 浅灰竖线**串起来；
  点「回复」展开的输入框也放进**同一条竖线区域**（缩进对齐子回复）。
- **人 2026-12-24 原话**：「现在点击某一条评论进行回复，是另外单独启动了一行，我觉得这种看起来不好，
  我希望是包含在原评论下面，见参考图」⇒ 并确认「按你的推荐来」⇒ **不加「回复 @某人」前缀**。

## 状态

**已合并前**（本单）：改动集中在 `CommentCard.tsx` **一个渲染文件** + 单测 / e2e / 静态守卫的断言同步。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| （本单） | `frontend/src/components/pm/comment/CommentCard.tsx` —— ⭐ **线程式嵌套**（核心）：<br>① **结构**：`comment-replies`（回复区）从**卡片外面**挪进**父卡片内部** —— 现在 子回复 / 回复框 都在这张卡片里；<br>② **子回复不套卡片框**：新增 `isReply` ⇒ 子回复走 `REPLY_STYLE`（只有 `padding: 4px 0`，⛔ **无 border / borderRadius / background**）；父卡片仍走 `CARD_STYLE`（边框 / 圆角 / 内边距**照旧**）；<br>③ **左侧 2px 浅灰竖线**：`THREAD_RAIL_STYLE`（`width: 2` · `rgba(5, 5, 5, 0.08)` · `alignSelf: stretch`）—— 做成**内层 flex 项**而不是父容器的 `borderLeft` ⇒ 线能**从头贯穿到脚**（卡片顶部头像 / 姓名那一行也从线右边开始）；<br>④ **缩进每层 24px**：`[marginLeft 8px][2px 竖线][paddingLeft 14px]` = **24px**/层，**封顶 3 层**（`INDENT_STEP` / `INDENT_MAX_LEVEL` 沿用 #564）；<br>⑤ **子回复头像 24px**（`SUB_AVATAR_STYLE`，主评论 28px）· 操作行更紧凑（`SUB_ACTIONS_STYLE`）；<br>⑥ **回复输入框挪进竖线区域**（`REPLY_EDITOR_STYLE`：`marginLeft: 24px`）⇒ 点某条评论的「回复」⇒ 框就在**它的子回复位置**上；<br>⑦ **不写死一层**：`children.map` 递归渲染，第 2 / 3 层各有自己的竖线 + 缩进（`THREAD_RECURSE_STYLE` 只管 3 层以上）；<br>⑧ 卡片根节点加 `data-reply="true"`（子回复标记，e2e 可断言） |
| （本单） | 单测 `CommentsPanel.test.tsx` —— **改 1 条 + 新增 3 条**（⛔ **既有一个 `describe` 都没删**）：<br>· ⑤ 改写：缩进断言从 `container.style.marginLeft === '24px'` 改成「`marginLeft 8` + 竖线 `2` + `paddingLeft 14` = **24px**」+ 断言「子回复在**父卡片**的 DOM 里」；<br>· **新增**「子回复嵌进父卡片：无边框 / 无圆角 / 无背景块 + 左侧 2px 竖线 + 头像 24px vs 28px」；<br>· **新增**「点『回复』⇒ 输入框出现在**同一片竖线区域**里」；<br>· **新增**「回复的回复继续按层缩进（3 层，不写死只支持一层）」 |
| （本单） | e2e `frontend/e2e/pm-task-comments.spec.ts` —— 既有那条「回复 ⇒ 出现嵌套回复且缩进」**加强**（不是删）：<br>· 展开时断言输入框**在 `comment-replies` 里**且**比父评论靠右**；<br>· 发出后断言 `data-reply="true"` · **子回复在父卡片的 DOM 内** · 子回复 `borderTopStyle === 'none'` · `borderTopLeftRadius === '0px'` |
| （本单） | 静态守卫 `scripts/e2e/comments-panel-card.static.cjs` —— **新增第五节**（线程式嵌套，8 条）：子回复走另一套样式（`isReply`/`REPLY_STYLE`）· `REPLY_STYLE` 里**没有** `border`/`borderRadius`/`background` · `comment-replies` 在 `comment-card` 的 JSX 里 · **2px** + `rgba(5,5,5,0.08)` 的竖线 · `INDENT_STEP === 24` · 子回复头像 24 / 主评论 28 · ⛔ **没有「回复 @某人」前缀** · **递归渲染 `children`**（不写死一层） |

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| ⭐ **子回复「不套卡片」而不是「套一张更淡的卡片」** | 人原话是「另外单独启动了一行，看起来不好」⇒ 病根是**子回复自带框** ⇒ ⇒ 只把边框调淡仍是「一张张卡片」⇒ ⇒ **彻底不画框**，层次只靠 **父卡片的框 + 竖线 + 缩进** | 子回复还有自己的框 ⇒ 视觉上仍是「一排独立卡片」⇒ 人还会再说一次 |
| ⭐ **竖线做成内层 flex 项（`span`），不用父容器的 `borderLeft`** | `borderLeft` 只覆盖**回复区那块**（从父卡片操作行下面才出现）⇒ ⇒ 而参考图里线是**从卡头顶（头像 / 姓名）一路串下来**的 ⇒ ⇒ `alignSelf: stretch` 的 flex 项才能**贯穿整块**；顺带子回复正好落在**姓名那一列**（缩进对齐） | 用 `borderLeft` ⇒ 线只在回复区那一小段 ⇒ 「孤零零一截」，反而更像另起一行 |
| ⭐ **缩进仍是 24px/层，但拆成 `8 + 2 + 14`** | #564 定的 `INDENT_STEP = 24` 要保住（静态守卫钉了）；但中间多了一条 2px 的竖线 ⇒ ⇒ `marginLeft 8 + 竖线 2 + paddingLeft 14 = 24` ⇒ **一级回复相对父卡片共缩 24px**，**层与层之间也是 24px**（实测 0 / 41 / 65 ⇒ 差 24 / 24） | 直接把 `paddingLeft: 16` 加上去 ⇒ 变成 26px/层 ⇒ 与 #564 的排版漂开 |
| ⭐ **回复输入框放进同一条竖线区域，并且缩进跟子回复对齐** | issue 正文：「点某条评论的『回复』⇒ 输入框出现在该条评论下方、**那条竖线区域里**（缩进对齐它的子回复）」⇒ ⇒ 回复框 = 「这条评论的第一个子回复」，写完发出来正好落在那儿 | 放父卡片底部 / 不缩进 ⇒ 还是人说的「另起一行」 |
| ⭐ **缩进封顶 3 层，但 DOM 仍是真的递归** | 树是递归的（`children.map`）⇒ ⇒ 深度 0/1/2 各缩 24px，第 3 层起不再加缩进（`THREAD_RECURSE_STYLE`）⇒ ⇒ 深了不会挤成一条；⛔ **不写死只支持一层** | 写死一层 ⇒ 回复的回复**平铺**在父层 ⇒ 层级丢了 |
| ⭐ **父卡片的边框 / 圆角 / 内边距一个字没动** | issue 正文「父评论卡片的边框/圆角/内边距保留」· 卡片视觉是 #564 已定的口径 | 顺手「优化一下」⇒ 超范围 + 与 #564 的验收打架 |
| ⛔ **不加「回复 @某人」前缀** | 人已明确「按你的推荐来」⇒ ⇒ 只显示回复自己的头像 + 姓名 + 时间 + 内容 | 加了 ⇒ 与 #564 的「@ 是蓝色行内、不当前缀」口径冲突，且是**人没要的东西** |
| ⛔ **不动提交逻辑 / 权限 / 组树纯函数 / 后端** | issue「不做」栏点名 ⇒ `parent_id` 逻辑 · `commentThread.ts` · 编辑保留原 `parent_id` · 孤儿当根 **口径全不变** | 越界 ⇒ 评审打回 + 把 #564 的验收搞红 |
| ⭐ **既有 `data-testid` 一个都没改，只加 `data-reply`** | 既有单测 / e2e 靠这些 id 定位 ⇒ ⇒ 本单**只改被新结构影响的断言**（⑤ 的缩进写法），其余全绿 | 改 id ⇒ 既有 e2e 全红 ⇒ 评审要多问一句「你怎么把验收脚本也改了」 |

## 怎么验

```bash
cd frontend

# 单测（评论面板 + 组树纯函数）
npx vitest run src/components/pm/comment

# 类型 + lint
npx tsc --noEmit
npx biome check src/components/pm/comment

# e2e（playwright 跑的是**生产构建产物** ⇒ 先 build）
npm run build && npx playwright test e2e/pm-task-comments.spec.ts

# 静态守卫（仓根）
npm run e2e:static
```

**本机真实输出（2026-12-24）**：

```
① npx vitest run src/components/pm/comment
   Test Files  2 passed (2)
        Tests  35 passed (35)        （#564 收工时是 32 ⇒ 本单 +3）

② npx tsc --noEmit                     → 无输出（exit 0）
   npx biome check（本单碰过的文件）    → Checked 2 files · 无 error

③ npm run e2e:static                   → ✓ 全部 39 个 static 脚本通过
   node scripts/e2e/comments-panel-card.static.cjs
                                        → ✅ 全部通过（49 项；#564 收工时 41 ⇒ 本单 +8）

④ 几何实测（浏览器里量 getBoundingClientRect）
   父评论 x=0（28px 头像 · 1px 边框 · 8px 圆角）
   一级回复 x=41（24px 头像 · border:none · 圆角 0）
   二级回复 x=65（每层 +24px）
   竖线 width=2px · background=rgba(5, 5, 5, 0.08)
   回复输入框 x=113 ⇒ 正好落在「二级回复的子回复」位置上
```

## 坑与提醒

- ⚠️ **浏览器模式单测里样式是行内样式才算得到** ⇒ 竖线 / 缩进 / 头像尺寸全用**行内样式**（`style.width` /
  `style.marginLeft` / `style.background`）⇒ 单测能直接断言；**别改成 CSS 类**（CSS 在单测里不加载）。
- ⚠️ **`getComputedStyle` 里 `rgba(5,5,5,0.08)` 会被规整成 `rgba(5, 5, 5, 0.08)`（带空格）** ⇒
  断言用 `toContain('5, 5, 5')`，别写成精确相等。
- ⚠️ **缩进断言要连着那条 2px 竖线一起算** ⇒ 只看 `marginLeft` 会得 8px（不是 24px）⇒ 写成
  `marginLeft + 竖线宽度 + paddingLeft`。
- ⚠️ **e2e 的 preview 服务在 8010 端口** ⇒ 机器上别的 worktree 的 preview 可能占着它（`reuseExistingServer: true`
  会悄悄复用别人的旧构建）⇒ ⇒ 看到「明明改了却没生效」多半是这个，本单踩过一次（#564 也踩过）。
- ⚠️ **`page.evaluate` 的回调第一个参数才是元素** ⇒ 传参写成 `(element, { rootId }) => …`；
  只写 `({ rootId }) => …` 会把 **元素**解构成 `rootId`（`tsc` 会报 `Property 'rootId' does not exist`）。
- ⚠️ **react-doctor / biome 的 `noUnusedVariables`** ⇒ 常量定义了不用会报警（本单删掉过一个没用上的
  `REPLY_GAP_STYLE`）⇒ 加样式常量前先想清楚谁用。
