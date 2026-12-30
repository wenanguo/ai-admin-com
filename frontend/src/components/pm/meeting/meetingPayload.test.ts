import { describe, expect, it } from 'vitest';
import { extractNames, toMeetingPayload } from './meetingPayload';

/**
 * **会议记录表单 → 后端载荷**的转换（issue #471 · **#675 改参会人形状**）。
 *
 * 钉死四件事：
 * 1. ⛔ `attendees` 发出去的是**对象** `{"names": [...]}`（发数组后端 422）
 *    —— issue #675：参会人改成**自由文本标签**（不绑系统成员）；
 * 2. ⭐ **老数据兼容**：库里已有的 `{"user_ids": [...], "user_names": {...}}`
 *    ⇒ `extractNames` **仍能解出名字**（列表 / 详情照旧显示名字，编辑也能回填）；
 * 3. 载荷里**没有** `audio_url` / `transcript_url` / `ai_summary` / `ai_action_items`
 *    —— 本仓没有上传通道、AI 线已删 ⇒ 显示空位只会让人以为坏了；
 * 4. `project_id` 恒来自**上下文**（页签是项目级的）⇒ 表单改不了它。
 */
describe('toMeetingPayload', () => {
  it('⛔ attendees 发出去的是**对象** `{"names": [...]}`（数组会被后端 422）', () => {
    const payload = toMeetingPayload(
      { title: '需求评审会', attendee_names: ['张三', '李四'], status_code: 'draft' },
      { projectId: 7 },
    );

    expect(Array.isArray(payload.attendees)).toBe(false);
    expect(payload.attendees).toEqual({ names: ['张三', '李四'] });
  });

  it('⭐ 名字会 **trim + 去重 + 去空**（与 #607 的标签字段同一口径）', () => {
    const payload = toMeetingPayload(
      {
        title: '需求评审会',
        attendee_names: [' 张三 ', '张三', '', '   ', '李四'],
        status_code: 'draft',
      },
      { projectId: 7 },
    );

    expect(payload.attendees).toEqual({ names: ['张三', '李四'] });
  });

  it('⚠️ 载荷里**没有** audio_url / transcript_url / ai_summary / ai_action_items', () => {
    const payload = toMeetingPayload(
      { title: '需求评审会', attendee_names: [], status_code: 'draft' },
      { projectId: 7 },
    );

    const keys = Object.keys(payload);
    expect(keys).not.toContain('audio_url');
    expect(keys).not.toContain('transcript_url');
    expect(keys).not.toContain('ai_summary');
    expect(keys).not.toContain('ai_action_items');
  });

  it('project_id 恒来自上下文（表单改不了它）', () => {
    const payload = toMeetingPayload(
      { title: '需求评审会', attendee_names: [], status_code: 'draft' },
      { projectId: 7 },
    );

    expect(payload.project_id).toBe(7);
  });

  it('空字符串的会议纪要 ⇒ null（不存空串）', () => {
    const payload = toMeetingPayload(
      { title: '需求评审会', content: '   ', attendee_names: [], status_code: 'draft' },
      { projectId: 7 },
    );

    expect(payload.content).toBeNull();
  });
});

/**
 * **老数据兼容**（issue #675 的硬要求）——
 * 库里已有的是 `{"user_ids": [...], "user_names": {...}}` 形状。
 */
describe('extractNames（老数据兼容）', () => {
  it('新形状 `{"names": [...]}` ⇒ 直接拿名字', () => {
    expect(extractNames({ names: ['张三', '李四'] })).toEqual(['张三', '李四']);
  });

  it('⭐ 老形状 `{"user_ids": [...], "user_names": {...}}` ⇒ 仍能解出名字', () => {
    expect(
      extractNames({
        user_ids: [1, 2],
        user_names: { '1': '张三', '2': '李四' },
      }),
    ).toEqual(['张三', '李四']);
  });

  it('老形状里没有名字 ⇒ 解不出（调用方退回显示 id）', () => {
    expect(extractNames({ user_ids: [1, 2] })).toEqual([]);
  });

  it('空 / 乱七八糟的形状 ⇒ 不炸（返回空数组）', () => {
    expect(extractNames(null)).toEqual([]);
    expect(extractNames(undefined)).toEqual([]);
    expect(extractNames(['张三'] as unknown as Record<string, unknown>)).toEqual(
      [],
    );
  });
});
