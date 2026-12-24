/**
 * **评论的权限码**（后端 `module_pm_comment` 的按钮权限，与 controller 里的逐字一致）。
 *
 * ## 为什么单独一个文件
 *
 * `CommentsPanel` 与 `useCommentPanel` **都要**它 ⇒ ⇒ 放一个独立的小模块
 * ⇒ ⇒ 两边都**单向**依赖它 ⇒ ⇒ 不会绕成**循环依赖**。
 */
export const PM_COMMENT_PERMS = {
  query: 'module_pm_comment:pm_comment:query',
  create: 'module_pm_comment:pm_comment:create',
  update: 'module_pm_comment:pm_comment:update',
  delete: 'module_pm_comment:pm_comment:delete',
} as const;
