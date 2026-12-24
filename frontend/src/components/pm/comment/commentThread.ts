import dayjs from 'dayjs';
import type { CommentOut } from '@/services/api/pm/comment';

/**
 * **评论树组装**（issue #564 · 评论区改版）。
 *
 * ## 为什么单独抽出来
 *
 * 「一次全取（`page_size: 100`）⇒ 前端自己组树」是**纯函数** ⇒ 不该埋在组件里
 * ⇒ ⇒ 抽到这里 ⇒ **能单测**（不用浏览器）。
 *
 * ## 组树的口径（**先过滤 / 排序，再组树**）
 *
 * 1. **排序**：按 `created_time` **正序**（先发的在上面）⇒ 根节点与子节点都按时间排；
 * 2. **组树**：`parent_id` 指向**列表里存在**的评论 ⇒ 挂成子节点；
 * 3. ⭐ **孤儿**（`parent_id` 指向的父评论**不在列表里** ⇒ 后端**软删**了父评论）
 *    ⇒ ⇒ **当根显示**（**不丢数据**、**前端不崩**）。
 *
 * ⚠️ **为什么父评论被软删后子回复还在列表里**：后端 `list` 按 `target_id` 过滤
 *    ⇒ 软删只把父评论自己标掉 ⇒ 子回复**照样返回**（只是 `parent_id` 指向了一个
 *    不存在的 id）⇒ ⇒ 前端**必须能处理**这种数据（否则整个面板炸掉）。
 */

/** 组好的树节点 */
export interface CommentNode {
  /** 评论本身 */
  comment: CommentOut;
  /** 子回复（按时间正序） */
  children: CommentNode[];
  /**
   * **孤儿**：父评论**不在列表里**（多半是被软删了）⇒ 当根显示。
   *
   * ⛔ 不是错误 ⇒ 只是提示一下「原评论已不在」。
   */
  orphan: boolean;
  /** 深度（0 = 根 · 1 = 一级回复 · …） */
  depth: number;
}

/**
 * **按时间正序**排（不改原数组）。
 *
 * ⚠️ 后端 `list` 的排序口径不在前端契约里 ⇒ 前端**自己排一遍**。
 *
 * @param comments 后端返回的评论
 */
export function sortCommentsByTime(comments: CommentOut[]): CommentOut[] {
  // ⚠️ 用 `toSorted`（不改原数组）—— react-doctor 的 `js-tosorted-immutable`
  return comments.toSorted((a, b) => {
    const left = a.created_time ? dayjs(a.created_time).valueOf() : 0;
    const right = b.created_time ? dayjs(b.created_time).valueOf() : 0;
    if (!Number.isFinite(left) || !Number.isFinite(right)) return 0;
    return left - right;
  });
}

/**
 * **组树**（先排序 ⇒ 再挂孩子 ⇒ 最后算深度）。
 *
 * @param comments 后端返回的评论（**一次全取**）
 * @returns 根节点列表（按时间正序）
 */
export function buildCommentTree(comments: CommentOut[]): CommentNode[] {
  const sorted = sortCommentsByTime(comments);

  /** id ⇒ 节点（先建索引，后面挂孩子 O(1)） */
  const byId = new Map<number, CommentNode>();
  for (const comment of sorted) {
    if (comment.id == null) continue;
    byId.set(comment.id, {
      comment,
      children: [],
      orphan: false,
      depth: 0,
    });
  }

  /** 根节点 */
  const roots: CommentNode[] = [];

  for (const comment of sorted) {
    const node = comment.id == null ? undefined : byId.get(comment.id);
    // 没有 id 的评论没法当子节点 ⇒ 当根（不丢数据）
    if (!node) {
      roots.push({ comment, children: [], orphan: false, depth: 0 });
      continue;
    }

    const parentId = comment.parent_id ?? null;
    // 没有父评论 ⇒ 根
    if (parentId == null) {
      roots.push(node);
      continue;
    }

    const parent = byId.get(parentId);
    // ⭐ 父评论**不在列表里**（多半被软删）⇒ ⇒ 孤儿 ⇒ **当根显示**（不丢数据）
    if (!parent || hasCycle(comment, byId)) {
      node.orphan = true;
      roots.push(node);
      continue;
    }

    parent.children.push(node);
  }

  // 算深度（根 = 0 ⇒ 子 = 1 …）
  const assignDepth = (node: CommentNode, depth: number): void => {
    node.depth = depth;
    for (const child of node.children) assignDepth(child, depth + 1);
  };
  for (const root of roots) assignDepth(root, 0);

  return roots;
}

/**
 * **父链成环**吗（`A.parent = B` 且 `B.parent = A` ⇒ 会把树挂成死循环）。
 *
 * @param comment 要检查的评论
 * @param byId id ⇒ 节点
 */
function hasCycle(
  comment: CommentOut,
  byId: Map<number, CommentNode>,
): boolean {
  const seen = new Set<number>();
  let current = comment.parent_id ?? null;
  while (current != null) {
    if (seen.has(current)) return true;
    seen.add(current);
    const parent = byId.get(current);
    if (!parent) return false;
    current = parent.comment.parent_id ?? null;
  }
  return false;
}

/** 头像底色（**按姓名稳定生成** ⇒ 同一个名字永远是同一个颜色） */
const AVATAR_COLORS = [
  '#1677ff',
  '#52c41a',
  '#faad14',
  '#eb2f96',
  '#722ed1',
  '#13c2c2',
  '#fa8c16',
  '#2f54eb',
] as const;

/**
 * **头像底色**（按姓名哈希 ⇒ **稳定**）。
 *
 * ⚠️ **同一个名字永远同一个颜色**（不做随机 ⇒ 刷新页面颜色不变）。
 *
 * @param name 用户名（显示名优先）
 */
export function avatarColor(name: string): string {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

/**
 * **头像里的字**（取姓名**首字**）。
 *
 * ⚠️ 后端 `created_by` **没有头像 URL** ⇒ ⇒ 只能取首字。
 *
 * @param name 用户名
 */
export function avatarInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0) : '?';
}
