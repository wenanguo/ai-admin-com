import { describe, expect, it } from 'vitest';
import {
  extractMentionedUserIds,
  extractMentionedUserNames,
  toMentionsPayload,
} from './mentionShape';

/**
 * **mentions 形状工具**的单测（issue #470）。
 *
 * ⛔ **API 形状地雷**：后端 `pm_comment/schema.py` 里
 *   `mentions: dict[str, Any] | None = Field(default=None, description='@ 用户 ID 列表')`
 *   —— **声明类型是 dict**，字段描述却写「列表」⇒ ⇒ **前端发数组 `[1,2]` 会被 pydantic 拒（422）**
 *   ⇒ ⇒ 必须发对象，且通知服务 `_safe_extract_mentioned_user_ids` 的**首选形状**是
 *   `{"user_ids": [1,2,3]}`。
 *
 * 这份工具是**唯一**把「@ 用户 ID 数组」翻译成「后端要的对象形状」的地方
 * （评论面板用它；将来的会议记录单 `attendees` 也复用它）⇒ 别写两遍。
 */
describe('mentions 形状工具', () => {
  it('发出去的是**对象**而不是数组（数组会被后端 422）', () => {
    const payload = toMentionsPayload([1, 2]);

    expect(Array.isArray(payload)).toBe(false);
    expect(payload.user_ids).toEqual([1, 2]);
  });

  it('user_ids 是**通知服务的首选形状**（第一个 key 就是它）', () => {
    const payload = toMentionsPayload([7]);

    expect(Object.keys(payload)[0]).toBe('user_ids');
  });

  it('带名字时多一个 user_names（id → 名字），user_ids 不受影响', () => {
    const payload = toMentionsPayload([1, 2], { 1: '张三', 2: '李四' });

    expect(payload.user_ids).toEqual([1, 2]);
    expect(payload.user_names).toEqual({ '1': '张三', '2': '李四' });
  });

  it('没有名字时**不带** user_names 这个 key（不留空壳）', () => {
    const payload = toMentionsPayload([1]);

    expect('user_names' in payload).toBe(false);
  });

  it('空的 @ 列表 ⇒ user_ids 是空数组（仍然发对象）', () => {
    const payload = toMentionsPayload([]);

    expect(Array.isArray(payload)).toBe(false);
    expect(payload.user_ids).toEqual([]);
  });

  it('从后端返回的 mentions 里解出 user_ids', () => {
    expect(extractMentionedUserIds({ user_ids: [3, 4] })).toEqual([3, 4]);
  });

  it('从后端返回的 mentions 里解出名字', () => {
    expect(
      extractMentionedUserNames({ user_ids: [3], user_names: { '3': '王五' } }),
    ).toEqual(['王五']);
  });

  it('后端给了老形状（key 是 id）⇒ 也能解出 user_ids（降级不炸）', () => {
    expect(extractMentionedUserIds({ '5': '@赵六' })).toEqual([5]);
  });

  it('mentions 是 null / undefined / 数组 ⇒ 解出空数组（不抛异常）', () => {
    expect(extractMentionedUserIds(null)).toEqual([]);
    expect(extractMentionedUserIds(undefined)).toEqual([]);
    expect(extractMentionedUserIds([1, 2])).toEqual([]);
    expect(extractMentionedUserNames(null)).toEqual([]);
  });
});
