# 顶栏去掉「版本切换」与「中英文切换」两个按钮（2026-12-24）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #586 · PR #595
- **一句话**：顶部导航栏（ProLayout `actionsRender`）里的**版本切换**与**中英文切换**两个按钮**去掉** ⇒ 顶栏只剩**通知铃铛** + **头像下拉** ⇒ ⛔ **组件文件保留**。

## 状态

**已合并**（2026-12-24 · PR #595 · squash）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `5cb34bd3` | `frontend/src/app.tsx`：`actionsRender` 里不再渲染 `<VersionDropdown />` 与 `<LangDropdown />`；`@/components` 的 import 去掉这两个；`localeEnabled` 变量（只为语言下拉算的）一并删掉。 |
| `5cb34bd3` | `frontend/src/app.test.tsx`：`@/components` 的 mock 里去掉 `LangDropdown` / `VersionDropdown`。 |

⛔ **没动的**：`VersionDropdown.tsx` / `LangDropdown.tsx` **文件保留** · `components/index.ts` 与 `RightContent/index.tsx` 的**导出不动** · `NotifyBell` 与头像下拉**保留** · 布局 / 主题 / 其他。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只从 `actionsRender` 里拿掉渲染，组件与导出都留着** | issue 验收明确要求「组件文件**保留**（不删文件）」⇒ ⇒ 以后想放回来 ⇒ import 回来就行 | 删文件 / 删导出 ⇒ 想恢复要重新写组件 ⇒ 违反 issue |
| **顺手把 `localeEnabled` 变量删掉** | 它只为「语言下拉」算 ⇒ 下拉没了 ⇒ 变量是死代码 ⇒ 留着会被 lint 骂 | 留着 ⇒ 死代码 + 误导下一个人（「这变量还有用」） |
| **`app.test.tsx` 的 mock 顺手清理** | issue 允许（「可顺手清理」）⇒ mock 里两项已经没人用了 ⇒ 留着会让人以为顶栏还有它们 | 留着 ⇒ mock 与真实结构不一致 ⇒ 以后读代码会被误导 |

## 怎么验

```bash
cd frontend
npx vitest run src/app.test.tsx
cd .. && npm run lint && npm run e2e:static
```

## 坑与提醒

- ⚠️ **工作区里 `npm run build` 会失败**（1063 个 `Module not found`）：工作区的 `frontend/node_modules` 是**指向主 checkout 的 junction** ⇒ **utoopack（Rust 打包器）解析不过这个 junction**（Node 解析得过 ⇒ vitest / tsc 都正常 ⇒ **只有 build 会炸**）⇒ ⇒ 要跑 e2e 就在**主 checkout** 里 build，再把 `frontend/dist` 拷进工作区。
- ⚠️ **macOS 的 `build (24, macOS-latest)` 这条矩阵作业会随机「取消」**（跑满 15 分钟被 cancel）⇒ 它**不是** required check（required 只有 `body-check` / `tsc` / `lint` / `e2e` / `build`）⇒ ⇒ `gh run rerun <run> --failed` 重跑即可；重跑仍不行就直接 `gh pr merge --squash`。
- ⚠️ **react-doctor 的评论会挡住合并**（仓里开了 `required_conversation_resolution`）⇒ ⇒ 它提的每条都要么**改代码**、要么**手动 resolve**（GraphQL `resolveReviewThread`）。
