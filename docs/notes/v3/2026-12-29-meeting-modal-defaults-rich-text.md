# 会议记录弹窗：默认值 + 参会人标签化 + 纪要富文本（2026-12-29）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #675 · PR #680
- **一句话**：会议记录弹窗（新增 / 编辑）改三块 —— **默认值**（会议时间=当前 · 时长=30 · 状态=草稿）· **参会人**改成**标签式自由输入**（不再绑系统成员）· **会议纪要**改成**富文本编辑器**并把编辑区放大。

## 状态

**已合并**（PR #680 · issue #675 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `feat(meeting): 会议弹窗默认值 + 参会人标签化 + 纪要富文本` | `frontend/src/components/pm/meeting/MeetingModalForm.tsx`：① 三个默认值（`dayjs()` / `30` / `draft` ⇒ **编辑时保留记录原值**）② 时长 `step: 30`（点 ▲/▼ 每次 ±30，仍可手输）③ 参会人改成 `ProFormSelect mode="tags"`（`tokenSeparators` 含中英文逗号）⇒ **不再调 `listUsers`** ④ 纪要换成 `<ProForm.Item name="content">` + **富文本编辑器**（**独占整行**：⚠️ `ProForm.Item` 不参与栅格 ⇒ 外面手写 `<Col span={24}>`）⑤ 弹窗**加宽到 1100**（920 太窄）⑥ 提交前**拦住超长纪要**（后端 `content` ≤ 8000 字 · **HTML 标签也占字** ⇒ 明确提示 + 不提交，不静默被截断） |
| 同上 | **新增** `frontend/src/components/pm/meeting/RichTextEditor.tsx` —— ⭐ **B1 路线**的 Quill 薄壳（见下）：`useRef` + `useEffect` 里 `new Quill(el, { theme: 'snow', modules: { toolbar: [...] } })` + 卸载时 `quill.off(...)` + 清空容器；外部值变化用 `quill.clipboard.dangerouslyPasteHTML(html, 'silent')` 同步（**不跳光标**） |
| 同上 | **新增** `frontend/src/components/pm/meeting/SanitizedHtml.tsx` —— **净化后的 HTML 渲染**（`dompurify` + 标签/属性白名单）⇒ 详情抽屉的纪要走它 ⇒ ⛔ 全仓只有这一处允许 `dangerouslySetInnerHTML`（biome 的 `noDangerouslySetInnerHtml` 用 `biome-ignore` **带理由**放行） |
| 同上 | `frontend/src/components/pm/meeting/meetingPayload.ts`：表单字段 `attendee_ids` → **`attendee_names`**（字符串数组）⇒ 载荷 `attendees = { names }`（**trim + 去重 + 去空**）⇒ ⭐ **老数据兼容**：`extractNames` **两种形状都认**（新 `{"names": [...]}` 优先，老 `{"user_ids": [...], "user_names": {...}}` 退回 `extractMentionedUserNames`） |
| 同上 | `frontend/src/components/pm/meeting/MeetingDetailDrawer.tsx`：纪要改成 `<SanitizedHtml html={record.content} />`（⛔ 不再 `pre-wrap` 当纯文本） |
| 同上 | `frontend/src/services/api/pm/meeting.ts`：新增类型 `MeetingAttendeesPayload = { names: string[] } \| MentionsPayload`（**仍兼容老形状**） |
| 同上 | `frontend/package.json`：**新增 `quill@^2.0.3` + `dompurify@^3.5.2`**（lock 同步更新） |
| 同上 | **新守卫** `scripts/e2e/meeting-rich-text.static.cjs`（**18 项**）：净化组件存在且真的调 `DOMPurify.sanitize` · 会议目录里**没有第二处** `dangerouslySetInnerHTML` · `package.json` 有 `quill`/`dompurify` 且 ⛔ **没有 `react-quill`** · 编辑器是 `new Quill(...)` 薄壳且有工具栏 · 弹窗里 ⛔ 没有 `ProFormTextArea` · 参会人是 `mode="tags"` 且 ⛔ 没有远程搜索 · 载荷是 `{"names": [...]}` 且兼容老形状 |
| 同上 | 既有守卫 `scripts/e2e/meeting-tab.static.cjs` 的 **② 组按新口径改**（改断言，**一条没删**）：「复用 `toMentionsPayload`」⇒ 改成「attendees 是**对象** `{"names": [...]}`」+「⛔ 没把数组塞进 attendees」+「**兼容老形状**」+ 类型改成 `MeetingAttendeesPayload` |
| 同上 | 测试：`MeetingModalForm.test.tsx`（**新增 4 条**：三个默认值 · 时长步长 30 · 参会人是标签（**⛔ 不调 listUsers**）· 纪要是富文本编辑器且带工具栏；既有那条「编辑回填」改成**直接回填成 chip**，不再等远程候选）· `meetingPayload.test.ts`（改成新形状 + **新增 `extractNames` 老数据兼容 4 条**）· `MeetingDetailDrawer.test.tsx`（**新增 1 条**：`<script>` / `onerror=` 被净化掉）· `pm-meeting-tab.spec.ts`（参会人改成**手打 + 回车**；载荷断言改成 `{"names": ["张三"]}`） |

**下一步（具体到文件与命令）**：

```
本单已完结。若要接着做会议记录的其它能力（issue #675 明确不做）：
  - 录音 / 转写 / AI 总结 / AI 行动项 —— 本仓没有那些能力（弹窗里连字段都没有）
  - 「参会人 @ 谁 ⇒ 通知」联动 —— 自由文本**没有用户 id** ⇒ 不可能
  - 「标签 + 绑定系统成员」的混合模式 —— 人明确不要
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| ⭐ **走 B1（自己写 `quill` 薄壳），不用 `react-quill`** | `react-quill@2.0.0` 的 `getEditingArea()` 里是 `ReactDOM.findDOMNode(this.editingArea)` ⇒ **React 19 移除了 `findDOMNode`** ⇒ 装上去直接抛 `ReactDOM.findDOMNode is not a function`；它的 peer 也是 `react ^16 \|\| ^17 \|\| ^18`（本仓 `react ^19.3.1`）⇒ npm 还会报 peer 冲突 ⇒ ⇒ **直接用 `quill@2.0.3`（无 React 绑定）**：`useRef` + `useEffect` 里 `new Quill(el, options)` + 卸载清理 | 装上「看着没事」⇒ 运行时一进编辑器就崩（而且只在真点开时崩 ⇒ 很难在 CI 里发现） |
| **Quill 2 没有 `destroy()`**（那是 Quill 1 的 API） | 类型里没有 ⇒ 卸载改成 `quill.off('text-change', …)` + `host.innerHTML = ''`（React 卸载时容器本身也会被移除） | 编译不过（`Property 'destroy' does not exist`） |
| **净化只写一份**（`SanitizedHtml.tsx`） | 纪要是**用户输入的 HTML** ⇒ 不净化就是 XSS ⇒ 而净化逻辑写两遍 ⇒ 早晚会漏一处 ⇒ ⇒ 详情抽屉与（将来的）列表侧**共用这一个组件** | 漏一处 ⇒ 未净化内容被渲染 ⇒ XSS |
| **白名单 + DOMPurify**（不只是默认配置） | DOMPurify 的默认配置已经能挡 `<script>` / `onerror=`；再显式收紧 `ALLOWED_TAGS` / `ALLOWED_ATTR` ⇒ 即便净化器被换掉，暴露面也小 | 只用默认配置 ⇒ 将来换净化器时暴露面突然变大 |
| **参会人用 `mode="tags"` + `tokenSeparators`**（照 #607 的标签字段） | 人要「参考人使用标签的方式」⇒ antd 的 tags 模式**手打任意名字**成 chip；`tokenSeparators` 让逗号也能分隔 | 要自己写 chip 逻辑 ⇒ 一堆边界情况 |
| **载荷是 `{"names": [...]}`，但**兼容老数据 | 人拍板「按 PM 建议」⇒ 新数据走自由文本；但库里已有 `{"user_ids": [...]}` ⇒ `extractNames` **两种形状都认** ⇒ 列表/详情照旧显示名字、编辑也能回填 | 老记录显示空白 / `[object Object]` |
| **超长纪要「拦住 + 提示」**而不是裁剪 | 裁剪 HTML 会**切坏标签**（半个标签）⇒ 不如**明确报错**让人自己删（后端 `content` 是 Text · 注释「≤ 8000 字」⇒ 超了大概率被拒/截断） | 静默截断 ⇒ 用户的纪要后半段没了却不知道 |
| **`ProForm.Item` 外面手写 `<Col span={24}>`** | `ProForm.Item` **不参与栅格**（本仓多处注释都写了：会被压成一条窄缝）⇒ 想让纪要独占整行 ⇒ 得自己包 `Col`（与里程碑弹窗里那个「规则状态」同款做法） | 纪要挤成半行窄缝 |
| **既有守卫 `meeting-tab.static.cjs` 的 ② 组按新口径改**（不是删） | 形状变了 ⇒ 旧断言（「复用 `toMentionsPayload`」）已经不成立 ⇒ 按 issue 的要求「改断言，不许删断言」 | 删断言 ⇒ 验收口径出现空洞 |

## 怎么验

```bash
cd frontend
npx vitest run src/components/pm/meeting          # 31 passed
npx playwright test e2e/pm-meeting-tab.spec.ts    # 4 passed（先 npm run build）
npm run lint                                        # biome + tsc
cd .. && npm run e2e:static                         # 45 个脚本全绿
```

**反向验证**（净化这条是 load-bearing 的）：

```bash
# 故意不净化 ⇒ 详情抽屉那条用例必红
node -e "const fs=require('fs');const p='frontend/src/components/pm/meeting/SanitizedHtml.tsx';let s=fs.readFileSync(p,'utf8');
s=s.replace('  return DOMPurify.sanitize(html, {','  return html;\n  return DOMPurify.sanitize(html, {');fs.writeFileSync(p,s);"
cd frontend && npx vitest run src/components/pm/meeting/MeetingDetailDrawer.test.tsx
#   FAIL ⭐ 纪要按 HTML 渲染，但**脚本与事件属性被净化掉**（issue #675）
#   Tests  1 failed | 3 passed
```

## 坑与提醒

- ⚠️ **biome 的 `lint/security/noDangerouslySetInnerHtml`** 会把净化组件也拦下 ⇒ 用 `// biome-ignore lint/security/noDangerouslySetInnerHtml: <理由>` **带理由**放行（不许裸 `-`）。
- ⚠️ **Quill 的 CSS 要自己引**（`import 'quill/dist/quill.snow.css'`）⇒ Quill 默认观感与 antd 不同（本单没做深度样式统一，只是编辑区够大）。
- ⚠️ **worktree 里没有 `.umi`** ⇒ `npx tsc --noEmit` 会报一堆「`@umijs/max` 没有导出 X」⇒ **先 `npx max setup`**（`worktree.cjs` 平时会自动做，手工建 worktree 时要自己补）。
- ⚠️ **手动 `git worktree add` 建的目录没有 `node_modules`** ⇒ 跑测试前要 `npm ci`；而 `npm i quill dompurify` 会**顺手把 lock 更新**（本单要的就是这个）。
- 📌 **范围外的发现**：会议列表**不展示纪要**（`meetingColumns.tsx` 没有 `content` 列）⇒ 纪要只在详情抽屉里显示 ⇒ **净化面就一处**（将来列表要展示纪要时 ⇒ 直接用 `SanitizedHtml`，别新写一份）。
