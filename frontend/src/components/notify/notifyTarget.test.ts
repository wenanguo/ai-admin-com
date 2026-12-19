import { describe, expect, it } from 'vitest';
import type { NotifyItem } from '@/services/api/pm/notify';
import { NOTIFY_TYPE_LABELS, notifyTargetPath } from './notifyTarget';

/**
 * 通知跳转的落点映射（issue #435）。
 *
 * 钉的是「`target_type` + `target_id` 决定跳哪」——
 * 后端只给这两个字段 ⇒ 前端必须**逐个类型**都有明确的落点，
 * 不能都落到同一个地方（那样「点得进去」就是假的）。
 */
function item(patch: Partial<NotifyItem>): NotifyItem {
  return {
    id: 'x-1',
    type: 'status',
    title: '标题',
    desc: '',
    target_id: 7,
    target_type: 'task',
    created_by: 1,
    time: '2026-12-20T08:00:00',
    unread: true,
    ...patch,
  };
}

describe('通知的跳转落点', () => {
  it('task ⇒ 任务页并带上 task_id', () => {
    expect(notifyTargetPath(item({ target_type: 'task', target_id: 12 }))).toBe(
      '/pm/task?task_id=12',
    );
  });

  it('project ⇒ 项目详情页', () => {
    expect(
      notifyTargetPath(item({ target_type: 'project', target_id: 3 })),
    ).toBe('/pm/project/3');
  });

  it('milestone ⇒ 里程碑列表页', () => {
    expect(
      notifyTargetPath(item({ target_type: 'milestone', target_id: 2 })),
    ).toBe('/pm/milestone');
  });

  it('risk ⇒ 风险登记册页', () => {
    expect(notifyTargetPath(item({ target_type: 'risk', target_id: 5 }))).toBe(
      '/pm/risk',
    );
  });

  it('五类通知都有中文标签', () => {
    expect(Object.keys(NOTIFY_TYPE_LABELS).sort()).toEqual([
      'assignment',
      'mention',
      'milestone',
      'risk',
      'status',
    ]);
  });
});
