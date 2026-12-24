import { describe, expect, it } from 'vitest';
import type { CommentOut } from '@/services/api/pm/comment';
import {
  avatarColor,
  avatarInitial,
  buildCommentTree,
  sortCommentsByTime,
} from './commentThread';

/**
 * **评论树组装**（issue #564 · 评论区改版）的断言。
 *
 * 钉死四件事：
 * 1. **先排序**（按时间正序 ⇒ 先发的在上面）；
 * 2. **再组树**（`parent_id` 指向列表里存在的评论 ⇒ 挂成子节点）；
 * 3. ⭐ **孤儿**（父评论不在列表里 ⇒ 多半被软删）⇒ **当根显示**（**不丢数据**）；
 * 4. **头像**：首字 + **按姓名稳定**的颜色。
 */

/** 一条评论（最少字段） */
function makeComment(
  id: number,
  overrides: Partial<CommentOut> = {},
): CommentOut {
  return {
    id,
    target_type_code: 'task',
    target_id: 12,
    content: `评论 ${id}`,
    mentions: null,
    created_id: 1,
    created_by: { id: 1, name: '管理员' },
    created_time: '2026-12-20T08:00:00',
    ...overrides,
  };
}

describe('评论树组装（issue #564）', () => {
  it('① 按时间正序排（不改原数组）', () => {
    const later = makeComment(2, { created_time: '2026-12-20T09:00:00' });
    const earlier = makeComment(1, { created_time: '2026-12-20T08:00:00' });
    const input = [later, earlier];

    const sorted = sortCommentsByTime(input);

    expect(sorted.map((item) => item.id)).toEqual([1, 2]);
    // 原数组没被动过
    expect(input.map((item) => item.id)).toEqual([2, 1]);
  });

  it('② 组树：parent_id 指向列表里的评论 ⇒ 挂成子节点', () => {
    const parent = makeComment(1);
    const child = makeComment(2, { parent_id: 1 });

    const roots = buildCommentTree([parent, child]);

    expect(roots.length).toBe(1);
    expect(roots[0].comment.id).toBe(1);
    expect(roots[0].children.map((node) => node.comment.id)).toEqual([2]);
    expect(roots[0].children[0].depth).toBe(1);
    expect(roots[0].children[0].orphan).toBe(false);
  });

  it('⭐ ③ 孤儿（父评论不在列表里 ⇒ 被软删）⇒ 当根显示，不丢数据', () => {
    const orphan = makeComment(2, { parent_id: 999 });

    const roots = buildCommentTree([orphan]);

    expect(roots.length).toBe(1);
    expect(roots[0].comment.id).toBe(2);
    expect(roots[0].orphan).toBe(true);
    expect(roots[0].children.length).toBe(0);
  });

  it('④ 没有 id 的评论 ⇒ 当根显示（不丢数据）', () => {
    const roots = buildCommentTree([makeComment(0, { id: null })]);

    expect(roots.length).toBe(1);
    expect(roots[0].comment.id).toBeNull();
  });

  it('⑤ 父链成环 ⇒ 不死循环（当根显示）', () => {
    const a = makeComment(1, { parent_id: 2 });
    const b = makeComment(2, { parent_id: 1 });

    const roots = buildCommentTree([a, b]);

    expect(roots.length).toBeGreaterThan(0);
  });

  it('⑥ 头像：取姓名首字 + 颜色按姓名稳定', () => {
    expect(avatarInitial('张三')).toBe('张');
    expect(avatarInitial('  李四 ')).toBe('李');
    expect(avatarInitial('')).toBe('?');

    expect(avatarColor('张三')).toBe(avatarColor('张三'));
    expect(avatarColor('张三')).not.toBe('');
  });
});
