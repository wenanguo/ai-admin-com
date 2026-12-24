import '@ant-design/x-markdown/es/XMarkdown/index.css';
import XMarkdown from '@ant-design/x-markdown';
import { Button, Input, Popconfirm } from 'antd';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { useMemo } from 'react';
import * as React from 'react';
import type { CommentOut } from '@/services/api/pm/comment';
import {
  extractMentionedUserIds,
  extractMentionedUserNames,
} from '@/services/api/pm/mentionShape';
import type { CommentNode } from './commentThread';
import { avatarColor, avatarInitial } from './commentThread';

dayjs.extend(relativeTime);

/**
 * **评论卡片**（issue #564 · 评论区改版）—— **一条评论 = 一张卡片**。
 *
 * ## 卡片结构（issue 正文口径）
 *
 * ```
 * ┌─────────────────────────────────────────┐
 * │ (头像) 姓名        时间                  │  ← 顶部
 * │ 内容（Markdown · @ 是蓝色行内）           │
 * │ 回复 · 编辑 · 删除                        │  ← 底部操作行
 * └─────────────────────────────────────────┘
 * ```
 *
 * - **头像**：圆形 ⇒ 取姓名**首字** ⇒ 底色**按姓名稳定生成**（同一个名字永远同一个颜色）
 *   ⇒ ⚠️ 后端 `created_by` **没有头像 URL** ⇒ ⇒ 只能取首字；
 * - **@ 的人**：**蓝色行内**（⛔ **不是灰色 Tag** —— 旧口径用的是 `Tag` ⇒ 本单改掉）
 *   ⇒ ⇒ 内容里**有** `@名字` ⇒ 就地染蓝；**没有** ⇒ 按原方式跟在内容**之后**；
 * - **操作行**：编辑 / 删除**收进这一行**（⛔ 不再放在姓名那一行的右侧），
 *   且**只有自己的评论**才有（别人的评论只读）。
 *
 * ## 回复嵌套
 *
 * 每条评论下方有「回复」⇒ 点开**就地**展开输入框 ⇒ 发送时 `parent_id` = 该条评论 id
 * ⇒ ⇒ 子回复**缩进**显示（每层再缩进 24px）。
 */

/** 卡片内边距与圆角 */
const CARD_STYLE: React.CSSProperties = {
  border: '1px solid rgba(5, 5, 5, 0.08)',
  borderRadius: 8,
  padding: '12px 16px',
  marginBottom: 12,
  background: 'rgba(255, 255, 255, 0.6)',
};

/** **@ 的人**的行内样式（**蓝色** ⇒ ⛔ 不是灰色 Tag） */
const MENTION_STYLE: React.CSSProperties = {
  color: '#1677ff',
  fontWeight: 500,
};

/** 头像样式（圆形） */
const AVATAR_STYLE: React.CSSProperties = {
  width: 28,
  height: 28,
  borderRadius: '50%',
  color: '#fff',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 12,
  fontWeight: 600,
  flex: 'none',
};

/** 操作行（卡片底部） */
const ACTIONS_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  marginTop: 8,
};

/** 缩进步长（每层 24px） */
const INDENT_STEP = 24;
/** 缩进**封顶**（层数太深时不至于挤成一条） */
const INDENT_MAX_LEVEL = 3;

/**
 * **要接管文本的标签**（@ 的人在这几个标签的文本里 ⇒ 就地染蓝）。
 *
 * ⚠️ **不含 `code` / `pre`** ⇒ 代码块里的 `@xxx` **不染色**（那是代码，不是 @ 人）。
 */
const MENTION_TAGS = [
  'p',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'td',
  'th',
] as const;

/** 自定义组件的 props（x-markdown 会多传 `domNode` / `streamStatus` ⇒ 这里只收下要的） */
interface MentionComponentProps extends React.HTMLAttributes<HTMLElement> {
  domNode: unknown;
  streamStatus: string;
}

/** 转义正则元字符 */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * **把文本里的 `@名字` 拆成蓝色行内片段**。
 *
 * @param text 原始文本
 * @param names 被 @ 的名字（`@` 后面要匹配的名字）
 * @param tp 测试 id 前缀
 */
function splitMentions(
  text: string,
  names: string[],
  tp: string,
): React.ReactNode {
  if (names.length === 0) return text;
  const pattern = new RegExp(`@(${names.map(escapeRegExp).join('|')})`, 'g');
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  let match = pattern.exec(text);
  while (match) {
    if (match.index > cursor) parts.push(text.slice(cursor, match.index));
    parts.push(
      <span
        key={`pm-mention-${key}`}
        className="pm-comment-mention"
        data-testid={`${tp}comment-mention`}
        style={MENTION_STYLE}
      >
        @{match[1]}
      </span>,
    );
    key += 1;
    cursor = match.index + match[0].length;
    match = pattern.exec(text);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.length > 0 ? parts : text;
}

/**
 * **递归地**把 React 子节点里的 `@名字` 染蓝（**行内** ⇒ 不破坏 Markdown 结构）。
 *
 * @param node React 节点
 * @param names 被 @ 的名字
 * @param tp 测试 id 前缀
 */
function renderWithMentions(
  node: React.ReactNode,
  names: string[],
  tp: string,
): React.ReactNode {
  if (typeof node === 'string') return splitMentions(node, names, tp);
  if (Array.isArray(node)) {
    return node.map((child, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: 顺序渲染的片段，用下标做 key 即可
      <React.Fragment key={index}>
        {renderWithMentions(child, names, tp)}
      </React.Fragment>
    ));
  }
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode };
    if (props.children == null) return node;
    const next = React.Children.map(props.children, (child) =>
      renderWithMentions(child, names, tp),
    );
    return React.cloneElement(node, {}, next);
  }
  return node;
}

/**
 * **接管标签的组件表**（每个标签渲染成自己 ⇒ 只是把文本里的 @ 染蓝）。
 *
 * @param names 被 @ 的名字
 * @param tp 测试 id 前缀
 */
function buildMentionComponents(
  names: string[],
  tp: string,
): Record<string, React.FunctionComponent<MentionComponentProps>> {
  const map: Record<
    string,
    React.FunctionComponent<MentionComponentProps>
  > = {};
  for (const tag of MENTION_TAGS) {
    map[tag] = function MentionAware(props: MentionComponentProps) {
      const {
        children,
        domNode: _domNode,
        streamStatus: _streamStatus,
        ...rest
      } = props;
      return React.createElement(
        tag,
        rest,
        renderWithMentions(children, names, tp),
      );
    };
  }
  return map;
}

/**
 * **评论内容的 Markdown 渲染**（@ 的人**蓝色行内**）。
 *
 * - 用的是仓里**已有**的 `@ant-design/x-markdown` ⇒ ⇒ **不自己拼 HTML**
 *   （⛔ `dangerouslySetInnerHTML`）；
 * - `streaming={false}` ⇒ 一次性渲染完（默认的流式打字机效果会让内容慢慢出现）；
 * - `rootClassName="pm-comment-markdown"` ⇒ 代码块的**深色背景**由 CSS 配
 *   （见 `./CommentsPanel.css`）。
 *
 * @param props `content` 内容 · `mentionNames` 被 @ 的名字 · `tp` 测试 id 前缀
 */
function CommentMarkdown({
  content,
  mentionNames,
  tp,
}: {
  content: string;
  mentionNames: string[];
  tp: string;
}): React.ReactElement {
  const components = useMemo(
    () =>
      mentionNames.length > 0
        ? buildMentionComponents(mentionNames, tp)
        : undefined,
    [mentionNames, tp],
  );
  if (!content) {
    return <span style={{ color: 'rgba(0,0,0,0.45)' }}>（空）</span>;
  }
  return (
    <XMarkdown
      content={content}
      streaming={false}
      components={components}
      rootClassName="pm-comment-markdown"
    />
  );
}

/** 评论卡片的 props */
export interface CommentCardProps {
  /** 树节点（含子回复） */
  node: CommentNode;
  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  tp: string;
  /** 当前登录用户 id（判「是不是自己的评论」） */
  currentUserId?: number | null;
  /** 有没有「发评论」权限（没 ⇒ 连「回复」都不给） */
  canCreate: boolean;
  /** 有没有「改评论」权限 */
  canUpdate: boolean;
  /** 有没有「删评论」权限 */
  canDelete: boolean;
  /** 正在编辑的那条评论的 id（null = 不是编辑态） */
  editingId?: number | null;
  /** 正在回复的那条评论的 id（null = 没展开回复框） */
  replyingToId?: number | null;
  /** 回复框里的内容 */
  replyContent: string;
  /** 写操作进行中 */
  submitting: boolean;
  /** 点「回复」 */
  onStartReply: (comment: CommentOut) => void;
  /** 取消回复 */
  onCancelReply: () => void;
  /** 回复框内容变了 */
  onReplyContentChange: (value: string) => void;
  /** 发送回复 */
  onSendReply: () => void;
  /** 点「编辑」 */
  onStartEdit: (comment: CommentOut) => void;
  /** 点「删除」 */
  onDelete: (comment: CommentOut) => void;
}

/**
 * **一条评论 = 一张卡片**（+ 它的子回复）。
 *
 * @param props 见 `CommentCardProps`
 */
export function CommentCard({
  node,
  tp,
  currentUserId,
  canCreate,
  canUpdate,
  canDelete,
  editingId,
  replyingToId,
  replyContent,
  submitting,
  onStartReply,
  onCancelReply,
  onReplyContentChange,
  onSendReply,
  onStartEdit,
  onDelete,
}: CommentCardProps): React.ReactElement {
  const { comment, children, orphan, depth } = node;
  const commentId = comment.id ?? null;
  const editing = commentId != null && editingId === commentId;
  const replying = commentId != null && replyingToId === commentId;
  const isOwn =
    commentId != null &&
    currentUserId != null &&
    comment.created_id === currentUserId;

  const authorName =
    comment.created_by?.name ?? comment.created_by?.username ?? '未知用户';
  const mentionNames = extractMentionedUserNames(comment.mentions);
  const mentionIds = extractMentionedUserIds(comment.mentions);

  /**
   * 内容里**有没有** `@名字` 的文字。
   *
   * - **有** ⇒ 就地染蓝（行内）⇒ **不再**在后面追加一份；
   * - **没有** ⇒ 按原方式**跟在内容之后**（还是蓝色行内 ⇒ ⛔ 不是灰色 Tag）。
   */
  const hasInlineMention = mentionNames.some((name) =>
    (comment.content ?? '').includes(`@${name}`),
  );

  return (
    <div
      data-testid={`${tp}comment-item`}
      data-comment-id={commentId ?? undefined}
      data-parent-id={comment.parent_id ?? undefined}
      data-depth={depth}
      data-orphan={orphan ? 'true' : undefined}
    >
      <div data-testid={`${tp}comment-card`} style={CARD_STYLE}>
        {/* 顶部：头像 · 姓名 · 时间 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginBottom: 4,
          }}
        >
          <span
            data-testid={`${tp}comment-avatar`}
            style={{ ...AVATAR_STYLE, background: avatarColor(authorName) }}
          >
            {avatarInitial(authorName)}
          </span>
          <strong data-testid={`${tp}comment-author`}>{authorName}</strong>
          <span
            data-testid={`${tp}comment-time`}
            style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
          >
            {formatTime(comment.created_time)}
          </span>
        </div>

        {/* ⭐ 孤儿（父评论被软删）⇒ 提示一下（**不丢数据**） */}
        {orphan ? (
          <div
            data-testid={`${tp}comment-orphan-hint`}
            style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)', marginBottom: 4 }}
          >
            原评论已不在（被删除）⇒ 这条回复仍保留在这里
          </div>
        ) : null}

        {/* 内容：Markdown 渲染（⛔ 不用 dangerouslySetInnerHTML） */}
        <div data-testid={`${tp}comment-content`}>
          {editing ? null : (
            <CommentMarkdown
              content={comment.content ?? ''}
              mentionNames={mentionNames}
              tp={tp}
            />
          )}
        </div>

        {/* @ 了谁（内容里**没有** @ 文字时 ⇒ 跟在内容之后 ⇒ 仍是**蓝色行内**） */}
        {!hasInlineMention && mentionNames.length > 0 ? (
          <div
            data-testid={`${tp}comment-mentions`}
            style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}
          >
            {mentionNames.map((name) => (
              <span
                key={name}
                data-testid={`${tp}comment-mention`}
                style={MENTION_STYLE}
              >
                @{name}
              </span>
            ))}
          </div>
        ) : !hasInlineMention && mentionIds.length > 0 ? (
          <div
            data-testid={`${tp}comment-mentions`}
            style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}
          >
            {mentionIds.map((id) => (
              <span
                key={id}
                data-testid={`${tp}comment-mention`}
                style={MENTION_STYLE}
              >
                #{id}
              </span>
            ))}
          </div>
        ) : null}

        {/* 编辑态：内容与 @ 的人就在下面那块输入区里改 */}
        {editing ? (
          <div
            data-testid={`${tp}comment-editing-hint`}
            style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
          >
            正在编辑这条评论 ⇒ 在下方改完点「保存」
          </div>
        ) : null}

        {/* 底部操作行：回复 · 编辑 · 删除（编辑/删除**只有自己的评论**才有） */}
        <div style={ACTIONS_STYLE}>
          {canCreate ? (
            <Button
              type="link"
              size="small"
              data-testid={`${tp}comment-reply`}
              onClick={() => onStartReply(comment)}
            >
              回复
            </Button>
          ) : null}
          {isOwn && canUpdate && !editing ? (
            <Button
              type="link"
              size="small"
              data-testid={`${tp}comment-edit`}
              onClick={() => onStartEdit(comment)}
            >
              编辑
            </Button>
          ) : null}
          {isOwn && canDelete && !editing ? (
            <Popconfirm
              title="删除这条评论？"
              okText="删除"
              cancelText="取消"
              onConfirm={() => onDelete(comment)}
            >
              <Button
                type="link"
                size="small"
                danger
                data-testid={`${tp}comment-delete`}
              >
                删除
              </Button>
            </Popconfirm>
          ) : null}
        </div>

        {/* 回复输入框：点「回复」⇒ 就地展开 ⇒ 发送时 `parent_id` = 这条评论的 id */}
        {replying ? (
          <div
            data-testid={`${tp}comment-reply-editor`}
            style={{ marginTop: 8 }}
          >
            <Input.TextArea
              value={replyContent}
              onChange={(event) => onReplyContentChange(event.target.value)}
              rows={2}
              placeholder="回复…（支持 Markdown）"
              aria-label="回复内容"
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <Button onClick={onCancelReply}>取消</Button>
              <Button
                type="primary"
                data-testid={`${tp}comment-reply-send`}
                loading={submitting}
                onClick={onSendReply}
              >
                发送
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* 子回复：缩进显示（每层再缩进 24px） */}
      {children.length > 0 ? (
        <div
          data-testid={`${tp}comment-replies`}
          style={{
            marginLeft: INDENT_STEP * Math.min(depth + 1, INDENT_MAX_LEVEL),
          }}
        >
          {children.map((child) => (
            <CommentCard
              key={child.comment.id ?? child.comment.created_time ?? ''}
              node={child}
              tp={tp}
              currentUserId={currentUserId}
              canCreate={canCreate}
              canUpdate={canUpdate}
              canDelete={canDelete}
              editingId={editingId}
              replyingToId={replyingToId}
              replyContent={replyContent}
              submitting={submitting}
              onStartReply={onStartReply}
              onCancelReply={onCancelReply}
              onReplyContentChange={onReplyContentChange}
              onSendReply={onSendReply}
              onStartEdit={onStartEdit}
              onDelete={onDelete}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * **时间**：能解析成日期就显示「x 分钟前」，否则原样显示。
 *
 * @param time 后端的时间字符串
 */
export function formatTime(time?: string | null): string {
  if (!time) return '';
  const parsed = dayjs(time);
  if (!parsed.isValid()) return time;
  return parsed.fromNow();
}

export default CommentCard;
