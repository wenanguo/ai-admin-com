import { Button, Input, Select } from 'antd';

/**
 * **评论输入区**（issue #564 · 评论区改版）—— 底部那块（发评论 / 改评论）。
 *
 * ⛔ **为什么单独抽出来**：`CommentsPanelBody` 已经够长了 ⇒ ⇒ 这块拆出去
 *    ⇒ ⇒ react-doctor 的 `no-giant-component` 才不报警。
 *
 * ⛔ **权限门控**：没有 `create` 权限 ⇒ **整个不渲染**（只读列表）——
 *    门控在 `CommentsPanel` 那一层做（这里只管长什么样）。
 */

/** 评论输入区的 props */
export interface CommentEditorProps {
  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  tp: string;
  /** 输入框的内容 */
  content: string;
  /** 内容变了 */
  onContentChange: (value: string) => void;
  /** 被 @ 的用户 id（选择器的值） */
  mentionValues: number[];
  /** @ 选择器的候选（远程搜索的结果） */
  userOptions: { label: string; value: number }[];
  /** 选中 / 取消选中 @ 的人 */
  onMentionChange: (ids: number[]) => void;
  /** @ 选择器的远程搜索 */
  onMentionSearch: (keyword: string) => void;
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
 * **评论输入区**（文本框 + @ 选择器 + 按钮）。
 *
 * @param props 见 `CommentEditorProps`
 */
export function CommentEditor({
  tp,
  content,
  onContentChange,
  mentionValues,
  userOptions,
  onMentionChange,
  onMentionSearch,
  editing,
  submitting,
  onCancelEdit,
  onSave,
  onSend,
}: CommentEditorProps): React.ReactElement {
  return (
    <div data-testid={`${tp}comment-editor`} style={{ marginTop: 16 }}>
      <Input.TextArea
        value={content}
        onChange={(event) => onContentChange(event.target.value)}
        rows={3}
        placeholder="说点什么…（支持 Markdown）"
        aria-label="评论内容"
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <div data-testid={`${tp}comment-mention-select`} style={{ flex: 1 }}>
          <Select
            mode="multiple"
            showSearch
            filterOption={false}
            allowClear
            value={mentionValues}
            onChange={onMentionChange}
            onSearch={onMentionSearch}
            options={userOptions}
            placeholder="@ 某人（按姓名搜索）"
            style={{ width: '100%' }}
          />
        </div>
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
