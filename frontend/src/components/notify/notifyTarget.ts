import type { NotifyItem } from '@/services/api/pm/notify';

/**
 * **一条通知点进去跳哪儿** —— issue #435。
 *
 * 后端只给了 `target_type`（task / project / milestone / risk）与 `target_id`
 * ⇒ 跳哪由这两个字段决定。
 *
 * | `target_type` | 落点 | 理由 |
 * | --- | --- | --- |
 * | `task` | `/pm/task?task_id=<id>` | 任务工作台；`task_id` 让它**自动打开**那条任务的详情抽屉 |
 * | `project` | `/pm/project/<id>` | 项目详情页（前端唯一有 `:id` 的页面） |
 * | `milestone` | `/pm/milestone` | 里程碑列表页（⚠️ 通知里**没有**项目 id ⇒ 落列表页） |
 * | `risk` | `/pm/risk` | 风险登记册页 |
 *
 * ⚠️ `mention` 类的 `target_type` 也是 `task`（评论挂在任务上）⇒ 走同一条路。
 *   （本仓还没有评论功能 ⇒ 这一类现在本来就是空的。）
 */
export function notifyTargetPath(item: NotifyItem): string {
  switch (item.target_type) {
    case 'task':
      return `/pm/task?task_id=${item.target_id}`;
    case 'project':
      return `/pm/project/${item.target_id}`;
    case 'milestone':
      return '/pm/milestone';
    case 'risk':
      return '/pm/risk';
    default:
      return '/pm/project';
  }
}

/** 通知类型的中文标签（面板里当分类小标签用） */
export const NOTIFY_TYPE_LABELS: Record<NotifyItem['type'], string> = {
  mention: '评论',
  assignment: '任务分配',
  status: '状态变更',
  milestone: '里程碑',
  risk: '风险',
};
