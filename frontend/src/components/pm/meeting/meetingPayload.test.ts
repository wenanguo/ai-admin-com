import { describe, expect, it } from 'vitest';
import { toMeetingPayload } from './meetingPayload';

/**
 * **会议记录表单 → 后端载荷**的转换（issue #471）。
 *
 * 钉死三件事：
 * 1. ⛔ `attendees` 发出去的是**对象** `{"user_ids": [...]}`（发数组后端 422）
 *    —— 与 #470 的 `mentions` 同一个坑 ⇒ 复用 `mentionShape.toMentionsPayload`；
 * 2. 载荷里**没有** `audio_url` / `transcript_url` / `ai_summary` / `ai_action_items`
 *    —— 本仓没有上传通道、AI 线已删 ⇒ 显示空位只会让人以为坏了；
 * 3. `project_id` 恒来自**上下文**（页签是项目级的）⇒ 表单改不了它。
 */
describe('toMeetingPayload', () => {
  it('⛔ attendees 发出去的是**对象**（数组会被后端 422）', () => {
    const payload = toMeetingPayload(
      { title: '需求评审会', attendee_ids: [1, 2], status_code: 'planned' },
      { projectId: 7 },
    );

    expect(Array.isArray(payload.attendees)).toBe(false);
    expect(payload.attendees).toEqual({ user_ids: [1, 2] });
  });

  it('参会人名字一起带上（`user_names`）⇒ 列表里能显示名字而不是 id', () => {
    const payload = toMeetingPayload(
      { title: '需求评审会', attendee_ids: [1, 2], status_code: 'planned' },
      { projectId: 7, attendeeNames: { 1: '张三', 2: '李四' } },
    );

    expect(payload.attendees).toEqual({
      user_ids: [1, 2],
      user_names: { '1': '张三', '2': '李四' },
    });
  });

  it('⚠️ 载荷里**没有** audio_url / transcript_url / ai_summary / ai_action_items', () => {
    const payload = toMeetingPayload(
      { title: '需求评审会', attendee_ids: [], status_code: 'planned' },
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
      { title: '需求评审会', attendee_ids: [], status_code: 'planned' },
      { projectId: 7 },
    );

    expect(payload.project_id).toBe(7);
  });

  it('空字符串的会议纪要 ⇒ null（不存空串）', () => {
    const payload = toMeetingPayload(
      { title: '需求评审会', content: '   ', attendee_ids: [], status_code: 'planned' },
      { projectId: 7 },
    );

    expect(payload.content).toBeNull();
  });
});
