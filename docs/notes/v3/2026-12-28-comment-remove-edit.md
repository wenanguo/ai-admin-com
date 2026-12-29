# 评论区：删掉评论卡片的「编辑」按钮（2026-12-28）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #654 · PR #656
- **一句话**：评论卡片底部操作行里的**「编辑」按钮删掉**（人 2026-12-28 口径「**留言不能编辑**」）⇒ 卡片底部只剩「回复 · 删除」；⭐ **只断入口，编辑链路（代码）全部留着**。

## 状态

**已合并**（PR #656 · issue #654 随之关闭）。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `feat(frontend): 评论区删掉评论卡片的「编辑」按钮` | `frontend/src/components/pm/comment/CommentCard.tsx`：`CommentCardActions` 里**删掉中间那块「编辑」按钮**（原来是 `isOwn && actions.canUpdate && !editing` ⇒ testid `${tp}comment-edit`）⇒ 底部只剩「回复 · 删除」，顺序不变；**编辑链路一行没动**（`comment-editing-hint` 提示 · `CommentEditor` 的「取消 / 保存」（`comment-save`）· `useCommentPanel` 的 `editingComment` / `handleStartEdit` / `handleSaveEdit` / `handleCancelEdit` · `services/api/pm/comment.ts` 的 `updateComment` —— **全部保留**） |
| 同上 | `scripts/e2e/comments-panel-card.static.cjs`：① 「既有 testid 必留」清单里**去掉 `comment-edit`**（它不再存在 ⇒ 留着会让守卫恒红）② **保留** `comment-editor` / `comment-save` / `comment-editing-hint`（编辑链路还在 ⇒ testid 还在）③ **新增第 ③ 之三 组 3 条**（`comment-edit` 不许出现 · 「编辑」按钮文案不许出现 · 编辑链路的 code 还得在） |
| 同上 | `frontend/src/components/pm/comment/CommentsPanel.test.tsx`：断言**反转**（自己的评论**没有**编辑按钮 · 别人的没有 · 无 update 权限时没有 · 自己的回复**没有**）· 两条用例标题同步改成新口径 |

**下一步（具体到文件与命令）**：

```
本单已完结。若以后要**真的**支持编辑留言（而不是只删按钮）：
  1. 把「编辑」按钮加回 CommentCardActions（守卫的第 ③ 之三 组会红 ⇒ 记得同步改守卫）
  2. 编辑链路（useCommentPanel / CommentEditor / updateComment）**还在** ⇒ 不用重写
```

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| **只删按钮，不清理编辑链路** | 人 2026-12-28 明确口径「**只删除按钮，编辑链路留着**」⇒ 编辑链路（`editingComment` / 三个 handler / `updateComment` / `comment-save`）**一行都不许动** | 顺手清理 ⇒ 一大片无谓改动 ⇒ 将来想支持编辑还得重写 |
| **props（`onStartEdit` / `canUpdate`）也留着** | 它们是 `CommentCardActions` 这个**类型**的字段，`useCommentPanel` 还在传 ⇒ 删了会牵连一大片 | 同上 |
| **「没有编辑按钮」用**「testid 不许出现」+「按钮文案不许出现」**两条断言** | 只查 testid：万一有人用别的 testid 加回按钮 ⇒ 钉不住；只查文案：万一 testid 改了 ⇒ 也钉不住 ⇒ 两条都查 | 以后又被加回来，没人察觉 |
| **扫之前先剥掉注释**（`stripComments`） | 注释里会写「没有「编辑」按钮」这类说明 ⇒ 不剥注释就自己把自己判红 | 守卫恒红 ⇒ 没人敢动 |
| **`comment-edit` 用负向断言匹配**（`comment-edit(?!ing)`） | `comment-editing-hint` 里也含这四个字母 ⇒ 正向 `includes('comment-edit')` 会误伤 | 守卫恒红 |
| **测试断言**反转**而不是删掉** | 「自己的评论**没有**编辑按钮」这条**正面**钉住新口径；删掉断言 ⇒ 以后加回来也没人知道 | 需求回退无人察觉 |

## 怎么验

```bash
cd frontend
npx vitest run src/components/pm/comment                        # 37 passed
npx playwright test e2e/pm-task-comments.spec.ts               # 3 passed（先 npm run build）
npm run lint                                                     # biome + tsc
cd .. && npm run e2e:static                                      # 44 个脚本全绿
```

人眼可验：打开任意评论面板 ⇒ 卡片底部只有「回复 · 删除」；自己的评论与别人的评论**一样**没有「编辑」。

**守卫的反向验证**（按仓库惯例：造触发条件 ⇒ 守卫必须变红并点名文件 ⇒ 删掉 ⇒ 回绿）：

```bash
# 把「编辑」按钮加回去 ⇒ 守卫变红
node -e "const fs=require('fs');const p='frontend/src/components/pm/comment/CommentCard.tsx';let s=fs.readFileSync(p,'utf8');
s=s.replace('      {isOwn && actions.canDelete && !editing ? (', '      {isOwn && actions.canUpdate && !editing ? (\n        <Button type=\"link\" size=\"small\" data-testid={\`\${tp}comment-edit\`} onClick={() => actions.onStartEdit(comment)}>\n          编辑\n        </Button>\n      ) : null}\n      {isOwn && actions.canDelete && !editing ? (');fs.writeFileSync(p,s);"
node scripts/e2e/comments-panel-card.static.cjs
#   ✗ 评论卡片里**没有**「编辑」按钮（testid `comment-edit` 不许出现）
#   ✗ 评论卡片里**没有**「编辑」这个按钮文案
#   ❌ 2 项失败（通过 55 项）· exit 1
git checkout -- frontend/src/components/pm/comment/CommentCard.tsx   # 撤掉 ⇒ 回绿（57 项）
```

## 坑与提醒

- ⚠️ **antd v6 给「两个汉字」的按钮插空格** ⇒ 按钮 `textContent` 是 `'删 除'`（#472 记过）⇒ 断言按钮文案要用正则 `/删\s*除/`。
- ⚠️ **worktree 里 `node_modules` 若是 junction ⇒ `npm run build`（utoopack）会报 1065 个 `Module not found`**（vitest 却正常）⇒ **在 worktree 里跑 e2e 前先删掉 junction、真装一份**（`cmd /c rmdir node_modules` + `npm ci`）。
- ⚠️ `frontend/src/pages/.../TaskDetailDrawer.test.tsx` 里断言的是 `task-comment-editor`（**输入区**，不是编辑按钮）⇒ **不受影响**，别一起改。
- 📌 **范围外的发现**：`useCommentPanel` 里 `canUpdate` / `onStartEdit` 现在**没有消费方**了（编辑链路留着但没有入口）⇒ 它们现在是「为将来准备的」⇒ biome 不报（类型字段不是未使用变量）⇒ 本单按口径不动它们。
