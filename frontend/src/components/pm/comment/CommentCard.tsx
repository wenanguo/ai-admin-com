import '@ant-design/x-markdown/es/XMarkdown/index.css';
import XMarkdown from '@ant-design/x-markdown';
import { Button, Popconfirm } from 'antd';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import * as React from 'react';
import { useMemo } from 'react';
import type { CommentOut } from '@/services/api/pm/comment';
import {
  extractMentionedUserIds,
  extractMentionedUserNames,
} from '@/services/api/pm/mentionShape';
import type { CommentNode } from './commentThread';
import { avatarColor, avatarInitial } from './commentThread';
import { CommentInput } from './CommentInput';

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
 *
 * ## 为什么拆成好几个小组件
 *
 * react-doctor 的 `no-high-complexity-react-function` / `no-giant-component`
 * ⇒ ⇒ 一张卡片拆成 **头部 / 内容 / @ 列表 / 操作行 / 回复框** 五个小组件
 * ⇒ ⇒ 每个都短 ⇒ ⇒ 也好读。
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

/**
 * **子回复的头像**（**24px** ⇒ 比主评论的 28px 小一号 · issue #574）。
 *
 * ⚠️ 只覆盖尺寸 ⇒ 圆形 / 颜色 / 字重沿用 `AVATAR_STYLE`。
 */
const SUB_AVATAR_STYLE: React.CSSProperties = {
  ...AVATAR_STYLE,
  width: 24,
  height: 24,
  fontSize: 11,
};

/** 操作行（卡片底部） */
const ACTIONS_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  marginTop: 8,
};

/** 子回复的操作行：更紧凑（issue #574） */
const SUB_ACTIONS_STYLE: React.CSSProperties = {
  ...ACTIONS_STYLE,
  marginTop: 4,
};

/** 缩进步长（每层 24px） */
const INDENT_STEP = 24;
/** 缩进**封顶**（层数太深时不至于挤成一条） */
const INDENT_MAX_LEVEL = 3;

/** 线程线颜色（**2px 浅灰竖线** ⇒ 颜色约 `rgba(5,5,5,0.08)` · issue #574） */
const THREAD_LINE_COLOR = 'rgba(5, 5, 5, 0.08)';
/** 线程线宽度（**2px** · issue #574） */
const THREAD_LINE_WIDTH = 2;
/** 缩进区左内边距（留给线程线 + 与子回复之间的间距） */
const THREAD_PADDING_LEFT = 16;

/**
 * **线程线**（左侧那条 2px 浅灰竖线 · issue #574）。
 *
 * ⚠️ 是**内层的 flex 项**而不是父容器的 `borderLeft` ⇒ 这样它能**从头贯穿到脚**
 *    （卡片顶部到头像 / 姓名那一行也是从这条线右边开始的）⇒ 视觉上就是「一条线串起子回复」。
 */
const THREAD_RAIL_STYLE: React.CSSProperties = {
  flex: 'none',
  width: THREAD_LINE_WIDTH,
  alignSelf: 'stretch',
  background: THREAD_LINE_COLOR,
  borderRadius: THREAD_LINE_WIDTH / 2,
};

/**
 * **子回复的横向缩进容器**（`marginLeft` = 24px 一层 ⇒ 跟线程线对齐每层 24px）。
 *
 * 内部是 `flex`：`[线程线][间距][回复区]` ⇒ 子回复正好落在姓名那一列（缩进对齐）。
 */
const THREAD_ROW_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  marginLeft: INDENT_STEP - THREAD_PADDING_LEFT,
  marginTop: 8,
};

/** 线程线与回复区之间的间距 */
const THREAD_BODY_STYLE: React.CSSProperties = {
  flex: '1 1 auto',
  minWidth: 0,
  paddingLeft: THREAD_PADDING_LEFT - THREAD_LINE_WIDTH,
};

/** 更深层（子回复的子回复）再缩进一层 */
const THREAD_RECURSE_STYLE: React.CSSProperties = {
  marginLeft: INDENT_STEP,
};

/**
 * **回复输入框**在回复区里的位置（issue #574）。
 *
 * 缩进跟子回复对齐（`INDENT_STEP` 那层 = 更深一层的子回复）⇒
 * 「点这条评论的回复 ⇒ 输入框就在它的子回复位置上」。
 */
const REPLY_EDITOR_STYLE: React.CSSProperties = {
  marginLeft: INDENT_STEP,
  marginBottom: 12,
};

/**
 * **子回复**的样式（issue #574）—— ⛔ **不带边框 / 圆角 / 背景**。
 *
 * ⚠️ 老口径是子回复也套 `CARD_STYLE` ⇒ ⇒ 看起来像一张张独立卡片 ⇒ 本单改掉：
 *    层次只靠**父卡片的边框 + 左侧竖线 + 缩进**表达。
 */
const REPLY_STYLE: React.CSSProperties = {
  padding: '4px 0',
};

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
 * **把文本里的 `@名字` 拆成蓝色行内片段**（**组件** ⇒ 不是「render in render」）。
 *
 * @param props `text` 原始文本 · `names` 被 @ 的名字（`@` 后面要匹配的名字）· `tp` 测试 id 前缀
 */
function MentionText({
  text,
  names,
  tp,
}: {
  text: string;
  names: string[];
  tp: string;
}): React.ReactNode {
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
 * ⚠️ **是组件、不是普通函数** ⇒ React 能跟踪它（react-doctor 的
 *    `no-render-in-render` 要求「返回 JSX 的东西」要么是组件、要么就用 JSX 渲染）。
 *
 * @param props `nodes` React 节点 · `names` 被 @ 的名字 · `tp` 测试 id 前缀
 */
function MentionNodes({
  nodes,
  names,
  tp,
}: {
  nodes: React.ReactNode;
  names: string[];
  tp: string;
}): React.ReactNode {
  if (typeof nodes === 'string') {
    return <MentionText text={nodes} names={names} tp={tp} />;
  }
  if (Array.isArray(nodes)) {
    return React.Children.map(nodes, (child) => (
      <MentionNodes nodes={child} names={names} tp={tp} />
    ));
  }
  if (React.isValidElement(nodes)) {
    const props = nodes.props as { children?: React.ReactNode };
    if (props.children == null) return nodes;
    const next = React.Children.map(props.children, (child) => (
      <MentionNodes nodes={child} names={names} tp={tp} />
    ));
    return React.cloneElement(nodes, {}, next);
  }
  return nodes;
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
        <MentionNodes nodes={children} names={names} tp={tp} />,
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

/** 卡片的行为（编辑 / 删除 / 回复）—— 一份 props 传给各小组件 */
export interface CommentCardActions {
  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  tp: string;
  /**
   * 这条评论**是不是子回复**（issue #574）—— 子回复**不套卡片框**
   * （只靠父卡片那圈边框 + 左侧竖线区分层级）。
   */
  isReply?: boolean;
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
  /**
   * ⭐ **@ 的候选人**（issue #584：回复框是**同一个单输入框** ⇒ 也能 @ 人）。
   */
  userOptions: { label: string; value: number }[];
  /** ⭐ **@ 的远程搜索**（回复框用）。 */
  onMentionSearch: (keyword: string) => void;
  /** ⭐ **回复框里选中了一个 @ 的人**。 */
  onReplyMentionSelect: (user: { id: number; name: string }) => void;
}

/**
 * **卡片顶部**：圆头像 · 姓名 · 时间。
 *
 * @param props `authorName` 作者名 · `createdTime` 时间 · `tp` 测试 id 前缀 · `isReply` 是否子回复（子回复头像 24px）
 */
function CommentCardHeader({
  authorName,
  createdTime,
  tp,
  isReply,
}: {
  authorName: string;
  createdTime?: string | null;
  tp: string;
  isReply?: boolean;
}): React.ReactElement {
  return (
    <div
      style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}
    >
      <span
        data-testid={`${tp}comment-avatar`}
        style={{
          ...(isReply ? SUB_AVATAR_STYLE : AVATAR_STYLE),
          background: avatarColor(authorName),
        }}
      >
        {avatarInitial(authorName)}
      </span>
      <strong data-testid={`${tp}comment-author`}>{authorName}</strong>
      <span
        data-testid={`${tp}comment-time`}
        style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
      >
        {formatTime(createdTime)}
      </span>
    </div>
  );
}

/**
 * **@ 了谁**（内容里**没有** `@名字` 文字时 ⇒ 跟在内容之后 ⇒ 仍是**蓝色行内**）。
 *
 * @param props `names` 被 @ 的名字 · `ids` 被 @ 的 id（没有名字时退回显示 id）· `tp` 测试 id 前缀
 */
function CommentMentionList({
  names,
  ids,
  tp,
}: {
  names: string[];
  ids: number[];
  tp: string;
}): React.ReactElement | null {
  if (names.length === 0 && ids.length === 0) return null;
  return (
    <div
      data-testid={`${tp}comment-mentions`}
      style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}
    >
      {names.length > 0
        ? names.map((name) => (
            <span
              key={name}
              data-testid={`${tp}comment-mention`}
              style={MENTION_STYLE}
            >
              @{name}
            </span>
          ))
        : ids.map((id) => (
            <span
              key={id}
              data-testid={`${tp}comment-mention`}
              style={MENTION_STYLE}
            >
              #{id}
            </span>
          ))}
    </div>
  );
}

/**
 * **卡片内容**：Markdown + @ 列表 + （编辑态 / 孤儿）提示。
 *
 * @param props `comment` 评论 · `mentionNames` 被 @ 的名字 · `mentionIds` 被 @ 的 id · `editing` 是否编辑态 · `orphan` 是否孤儿 · `tp` 测试 id 前缀
 */
function CommentCardContent({
  comment,
  mentionNames,
  mentionIds,
  editing,
  orphan,
  tp,
}: {
  comment: CommentOut;
  mentionNames: string[];
  mentionIds: number[];
  editing: boolean;
  orphan: boolean;
  tp: string;
}): React.ReactElement {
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
    <>
      {/* ⭐ 孤儿（父评论被软删）⇒ 提示一下（**不丢数据**） */}
      {orphan ? (
        <div
          data-testid={`${tp}comment-orphan-hint`}
          style={{
            fontSize: 12,
            color: 'rgba(0, 0, 0, 0.45)',
            marginBottom: 4,
          }}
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

      {!hasInlineMention ? (
        <CommentMentionList names={mentionNames} ids={mentionIds} tp={tp} />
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
    </>
  );
}

/**
 * **卡片底部操作行**：回复 · 编辑 · 删除（编辑 / 删除**只有自己的评论**才有）。
 *
 * @param props `comment` 评论 · `isOwn` 是不是自己的 · `editing` 是否编辑态 · `actions` 行为
 */
function CommentCardActions({
  comment,
  isOwn,
  editing,
  actions,
}: {
  comment: CommentOut;
  isOwn: boolean;
  editing: boolean;
  actions: CommentCardActions;
}): React.ReactElement {
  const tp = actions.tp;
  return (
    <div style={actions.isReply ? SUB_ACTIONS_STYLE : ACTIONS_STYLE}>
      {actions.canCreate ? (
        <Button
          type="link"
          size="small"
          data-testid={`${tp}comment-reply`}
          onClick={() => actions.onStartReply(comment)}
        >
          回复
        </Button>
      ) : null}
      {isOwn && actions.canUpdate && !editing ? (
        <Button
          type="link"
          size="small"
          data-testid={`${tp}comment-edit`}
          onClick={() => actions.onStartEdit(comment)}
        >
          编辑
        </Button>
      ) : null}
      {isOwn && actions.canDelete && !editing ? (
        <Popconfirm
          title="删除这条评论？"
          okText="删除"
          cancelText="取消"
          onConfirm={() => actions.onDelete(comment)}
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
  );
}

/**
 * **回复输入框**：点「回复」⇒ 就地展开 ⇒ 发送时 `parent_id` = 这条评论的 id。
 *
 * @param props `actions` 行为
 */
function CommentReplyEditor({
  actions,
}: {
  actions: CommentCardActions;
}): React.ReactElement {
  const tp = actions.tp;
  return (
    <div data-testid={`${tp}comment-reply-editor`} style={{ marginTop: 8 }}>
      {/*
        ⭐ **issue #584**：回复框也换成**同一个单输入框**（`CommentInput`）
        ⇒ ⇒ 输入 `@` 也能选人 ⇒ ⇒ 不再是一个「跟别处长得一样」的 TextArea。
        ⛔ **testid 保留**（`…comment-reply-editor` / `…comment-reply-send`）⇒ 既有 e2e 不用改。
      */}
      <CommentInput
        testId={`${tp}comment-reply-input`}
        value={actions.replyContent}
        onChange={actions.onReplyContentChange}
        userOptions={actions.userOptions}
        onSearch={actions.onMentionSearch}
        onSelectUser={actions.onReplyMentionSelect}
        placeholder="回复…（支持 Markdown，输入 @ 可选人）"
        minRows={2}
        ariaLabel="回复内容"
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'flex-end' }}>
        <Button onClick={actions.onCancelReply}>取消</Button>
        <Button
          type="primary"
          data-testid={`${tp}comment-reply-send`}
          loading={actions.submitting}
          onClick={actions.onSendReply}
        >
          发送
        </Button>
      </div>
    </div>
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
  /** 行为（编辑 / 删除 / 回复） */
  actions: CommentCardActions;
  /** 是不是**子回复**（issue #574：子回复不套独立卡片框） */
  isReply?: boolean;
}

/**
 * **一条评论**（+ 它的子回复）—— **线程式嵌套**（issue #574）。
 *
 * ## 结构（issue #574 口径）
 *
 * ```
 * ┌─ 父评论卡片（边框 / 圆角 / 内边距）───────────────────┐
 * │ (头像) 姓名  时间                                    │
 * │ 内容                                                 │
 * │ 回复 · 编辑 · 删除                                    │
 * │ ┌ 回复输入框（点「回复」⇒ 出现在这里）              │  ← 竖线 + 缩进
 * │ └ 子回复①（无边框 · 小头像 · 竖线串起来）            │
 * └──────────────────────────────────────────────────────┘
 * ```
 *
 * ⛔ **子回复不再另起一张带边框的卡片**（老口径：每层都是完整卡片 ⇒ 像一排独立卡片）；
 * ⛔ **不做「回复 @某人」前缀**（人已确认按推荐方案）。
 *
 * @param props 见 `CommentCardProps`
 */
export function CommentCard({
  node,
  tp,
  currentUserId,
  actions,
  isReply = false,
}: CommentCardProps): React.ReactElement {
  const { comment, children, orphan, depth } = node;
  const commentId = comment.id ?? null;
  const editing = commentId != null && actions.editingId === commentId;
  const replying = commentId != null && actions.replyingToId === commentId;
  const isOwn =
    commentId != null &&
    currentUserId != null &&
    comment.created_id === currentUserId;

  const authorName =
    comment.created_by?.name ?? comment.created_by?.username ?? '未知用户';
  const mentionNames = extractMentionedUserNames(comment.mentions);
  const mentionIds = extractMentionedUserIds(comment.mentions);

  /** 带着前缀的行为（各小组件自己用 `tp`） */
  const scopedActions: CommentCardActions = { ...actions, tp, isReply };

  /** 回复区：子回复 + 回复框都在**同一条竖线**里 ⇒ ⇒ 两者都要有才渲染 */
  const hasThread = children.length > 0 || replying;

  return (
    <div
      data-testid={`${tp}comment-item`}
      data-comment-id={commentId ?? undefined}
      data-parent-id={comment.parent_id ?? undefined}
      data-depth={depth}
      data-orphan={orphan ? 'true' : undefined}
      data-reply={isReply ? 'true' : undefined}
    >
      <div
        data-testid={`${tp}comment-card`}
        style={isReply ? REPLY_STYLE : CARD_STYLE}
      >
        <CommentCardHeader
          authorName={authorName}
          createdTime={comment.created_time}
          tp={tp}
          isReply={isReply}
        />

        <CommentCardContent
          comment={comment}
          mentionNames={mentionNames}
          mentionIds={mentionIds}
          editing={editing}
          orphan={orphan}
          tp={tp}
        />

        <CommentCardActions
          comment={comment}
          isOwn={isOwn}
          editing={editing}
          actions={scopedActions}
        />

        {/* ⭐ 回复区：[2px 竖线][缩进] 子回复 + 回复框都在同一片区域 */}
        {hasThread ? (
          <div style={THREAD_ROW_STYLE}>
            <span aria-hidden="true" style={THREAD_RAIL_STYLE} />
            <div data-testid={`${tp}comment-replies`} style={THREAD_BODY_STYLE}>
              {replying ? (
                <div style={REPLY_EDITOR_STYLE}>
                  <CommentReplyEditor actions={scopedActions} />
                </div>
              ) : null}

              {children.map((child) => (
                <div
                  key={child.comment.id ?? child.comment.created_time ?? ''}
                  style={
                    depth >= INDENT_MAX_LEVEL - 1
                      ? THREAD_RECURSE_STYLE
                      : undefined
                  }
                >
                  <CommentCard
                    node={child}
                    tp={tp}
                    currentUserId={currentUserId}
                    actions={scopedActions}
                    isReply
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default CommentCard;
