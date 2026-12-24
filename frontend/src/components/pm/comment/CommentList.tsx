import { Empty, Spin } from 'antd';
import { CommentCard } from './CommentCard';
import type { CommentCardActions } from './CommentCard';
import type { CommentNode } from './commentThread';

/**
 * **评论列表**（issue #564 · 评论区改版）—— **卡片式**渲染。
 *
 * ⛔ **为什么单独抽出来**：`CommentsPanelBody` 已经够长了 ⇒ ⇒ 列表这块拆出去
 *    ⇒ ⇒ react-doctor 的 `no-giant-component` 才不报警。
 */

/** 评论列表的 props */
export interface CommentListProps {
  /** 组好的评论树（根节点） */
  tree: CommentNode[];
  /** 取数中 */
  loading: boolean;
  /** 评论条数（用来判「取数中」还是「空」） */
  total: number;
  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  tp: string;
  /** 当前登录用户 id */
  currentUserId?: number | null;
  /** 卡片的行为（编辑 / 删除 / 回复） */
  actions: CommentCardActions;
}

/**
 * **评论列表**（卡片 + 缩进的回复）。
 *
 * @param props 见 `CommentListProps`
 */
export function CommentList({
  tree,
  loading,
  total,
  tp,
  currentUserId,
  actions,
}: CommentListProps): React.ReactElement {
  return (
    <div data-testid={`${tp}comments-list`}>
      {loading && total === 0 ? (
        <div style={{ padding: 24, textAlign: 'center' }}>
          <Spin />
        </div>
      ) : tree.length === 0 ? (
        <div style={{ padding: 24 }}>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有评论" />
        </div>
      ) : (
        tree.map((node) => (
          <CommentCard
            key={node.comment.id ?? node.comment.created_time ?? ''}
            node={node}
            tp={tp}
            currentUserId={currentUserId}
            actions={actions}
          />
        ))
      )}
    </div>
  );
}

export default CommentList;
