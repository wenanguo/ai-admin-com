import { Button } from 'antd';
import { CommentInput } from './CommentInput';
import type {
  CommentMentionOption,
  CommentMentionedUser,
} from './CommentInput';

/**
 * **评论输入区**（issue #564 · 评论区改版；issue #584 改成**单输入框**）——
 * 底部那块（发评论 / 改评论）。
 *
 * ⛔ **为什么单独抽出来**：`CommentsPanelBody` 已经够长了 ⇒ ⇒ 这块拆出去
 *    ⇒ ⇒ react-doctor 的 `no-giant-component` 才不报警。
 *
 * ⛔ **权限门控**：没有 `create` 权限 ⇒ **整个不渲染**（只读列表）——
 *    门控在 `CommentsPanel` 那一层做（这里只管长什么样）。
 *
 * ⭐ **issue #584：输入框只有「一个」**——输入框内 `@` 选人
 *    ⇒ ⇒ 以前那个独立的「@ 某人」多选下拉**删掉了**。
 */

/** 评论输入区的 props */
export interface CommentEditorProps {
  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  tp: string;
  /** 输入框的内容 */
  content: string;
  /** 内容变了 */
  onContentChange: (value: string) => void;
  /** @ 的候选人（远程搜索的结果） */
  userOptions: CommentMentionOption[];
  /** @ 的远程搜索 */
  onMentionSearch: (keyword: string) => void;
  /** 选中了一个 @ 的人 */
  onMentionSelect: (user: CommentMentionedUser) => void;
  /** 是不是在**编辑**某条评论（⇒ 按钮变成「取消 / 保存」） */
  editing: boolean;
  /** 写操作进行中 */
  submitting: boolean;
  /** 取消编辑 */
  onCancelEdit: () => void;
  /** 保存编辑 */
  onSave: () => void;
  /** 发送新评论 */
  onSend: () => void;
}

/**
 * **评论输入区**（**一个**输入框 + 按钮）。
 *
 * @param props 见 `CommentEditorProps`
 */
export function CommentEditor({
  tp,
  content,
  onContentChange,
  userOptions,
  onMentionSearch,
  onMentionSelect,
  editing,
  submitting,
  onCancelEdit,
  onSave,
  onSend,
}: CommentEditorProps): React.ReactElement {
  return (
    <div data-testid={`${tp}comment-editor`} style={{ marginTop: 16 }}>
      <CommentInput
        testId={`${tp}comment-input`}
        value={content}
        onChange={onContentChange}
        userOptions={userOptions}
        onSearch={onMentionSearch}
        onSelectUser={onMentionSelect}
        placeholder={
          editing
            ? '改一改…（支持 Markdown，输入 @ 可选人）'
            : '说点什么…（支持 Markdown，输入 @ 可选人）'
        }
        aria-label="评论内容"
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'flex-end' }}>
        {editing ? (
          <>
            <Button onClick={onCancelEdit}>取消</Button>
            <Button
              type="primary"
              data-testid={`${tp}comment-save`}
              loading={submitting}
              onClick={onSave}
            >
              保存
            </Button>
          </>
        ) : (
          <Button
            type="primary"
            data-testid={`${tp}comment-send`}
            loading={submitting}
            onClick={onSend}
          >
            发送
          </Button>
        )}
      </div>
    </div>
  );
}

export default CommentEditor;
