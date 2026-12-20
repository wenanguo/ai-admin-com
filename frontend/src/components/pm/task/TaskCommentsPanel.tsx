import XMarkdown from '@ant-design/x-markdown';
import '@ant-design/x-markdown/es/XMarkdown/index.css';
import { useAccess, useModel } from '@umijs/max';
import { Button, Drawer, Empty, Input, Popconfirm, Select, Spin, Tag } from 'antd';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CommentCreateParams,
  CommentOut,
} from '@/services/api/pm/comment';
import {
  createComment,
  deleteComments,
  listComments,
  updateComment,
} from '@/services/api/pm/comment';
import {
  extractMentionedUserIds,
  extractMentionedUserNames,
  toMentionsPayload,
} from '@/services/api/pm/mentionShape';
import type { TaskOut } from '@/services/api/pm/task';
import { loadAssigneeOptions } from '../columns/assigneeOptions';

dayjs.extend(relativeTime);

/**
 * **任务评论面板**（issue #470）—— 挂在**任务**上的评论区（**独立面板**）。
 *
 * ## 为什么是**独立面板**而不是详情抽屉的一个页签
 *
 * ⚠️ **`TaskDetailDrawer` 保持严格只读**（issue #359 的既定口径，测试里钉着
 *    「输入框数为 0」）⇒ ⇒ 评论**不做进抽屉** ⇒ ⇒ 这里是**另一个抽屉**。
 *    ⛔ 不许把输入框塞进 `TaskDetailDrawer`（那条断言一个字都不许动）。
 *
 * ## 权限门控（issue 的验收标准）
 *
 * | 能力 | 权限码 | 没有时 |
 * | ---- | ------ | ------ |
 * | 看评论 | `module_pm_comment:pm_comment:query` | 入口按钮不渲染 |
 * | 发评论 | `module_pm_comment:pm_comment:create` | **不渲染输入框**（只读列表） |
 * | 改评论 | `module_pm_comment:pm_comment:update` | 「编辑」按钮不渲染 |
 * | 删评论 | `module_pm_comment:pm_comment:delete` | 「删除」按钮不渲染 |
 *
 * ⚠️ 「编辑 / 删除」还要**是自己的评论**（`created_id === 当前用户 id`）
 *    ⇒ **别人的评论一律只读**（没有那两个按钮）。
 *
 * ## 评论列表**不分页**
 *
 * 后端 `list` 虽分页，但按 `target_id` 过滤后量很小 ⇒ **一次全取**
 * ⇒ ⇒ 面板里**没有翻页控件**（这是明确口径，不是漏了）。
 *
 * ## @ 的人怎么选
 *
 * 复用**项目编辑弹窗「负责人」那套** `listUsers({ name: keyword })` 远程搜索
 * ⇒ ⇒ **不另写一个用户搜索**。
 *
 * ## mentions 的形状
 *
 * ⛔ **绝不发数组** ⇒ 一律经 `toMentionsPayload` 转成 `{"user_ids": [...]}`（见
 *    `./mentionShape`）—— 发数组后端 pydantic 直接 422。
 */

/** 权限码（后端 `module_pm_comment` 的按钮权限，与 controller 里的逐字一致） */
export const PM_COMMENT_PERMS = {
  query: 'module_pm_comment:pm_comment:query',
  create: 'module_pm_comment:pm_comment:create',
  update: 'module_pm_comment:pm_comment:update',
  delete: 'module_pm_comment:pm_comment:delete',
} as const;

/** 目标类型 —— 本单**只做 `task`**（通知中心的 mention 只认 task） */
const TARGET_TYPE_TASK = 'task';

/** 面板的 props */
export interface TaskCommentsPanelProps {
  /** 面板是否打开 */
  open: boolean;
  /** 被评论的任务（列表行） */
  task?: TaskOut;
  /** 关面板 */
  onClose: () => void;
}

/** 被 @ 的用户（id + 名字） */
interface MentionedUser {
  id: number;
  name: string;
}

/**
 * 任务评论面板。
 *
 * @param props `open` 是否打开 · `task` 被评论的任务 · `onClose` 关闭
 */
export function TaskCommentsPanel({
  open,
  task,
  onClose,
}: TaskCommentsPanelProps): React.ReactElement {
  const access = useAccess();
  const { initialState } = useModel('@@initialState');
  const currentUserId = initialState?.currentUser?.id;

  const canQuery = access.hasPermission(PM_COMMENT_PERMS.query);
  const canCreate = access.hasPermission(PM_COMMENT_PERMS.create);
  const canUpdate = access.hasPermission(PM_COMMENT_PERMS.update);
  const canDelete = access.hasPermission(PM_COMMENT_PERMS.delete);

  const taskId = task?.id ?? null;

  /** 评论列表 */
  const [comments, setComments] = useState<CommentOut[]>([]);
  /** 取数中 */
  const [loading, setLoading] = useState(false);
  /** 输入框的内容 */
  const [content, setContent] = useState('');
  /** 被 @ 的用户（id + 名字） */
  const [mentioned, setMentioned] = useState<MentionedUser[]>([]);
  /** @ 选择器的候选（远程搜索的结果） */
  const [userOptions, setUserOptions] = useState<
    { label: string; value: number }[]
  >([]);
  /** 正在编辑的那条评论的 id（null = 不是编辑态） */
  const [editingId, setEditingId] = useState<number | null>(null);
  /** 写操作进行中 */
  const [submitting, setSubmitting] = useState(false);

  /**
   * 拉评论列表。
   *
   * ⚠️ **一次全取**（`page_size: 100` = 后端上限）⇒ 面板里不分页。
   */
  const loadComments = useCallback(async () => {
    if (taskId == null) return;
    setLoading(true);
    try {
      const res = await listComments({
        target_type_code: TARGET_TYPE_TASK,
        target_id: taskId,
        page_no: 1,
        page_size: 100,
      });
      setComments(sortByTime(res?.data?.items ?? []));
    } catch {
      // 失败提示由请求层统一弹（见 src/requestErrorConfig.ts）⇒ 这里只兜住状态
      setComments([]);
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  /** 打开面板时取数（换了任务也要重取） */
  useEffect(() => {
    if (!open || taskId == null) return;
    if (!canQuery) return;
    void loadComments();
  }, [canQuery, loadComments, open, taskId]);

  /**
   * @ 选择器的远程搜索。
   *
   * ⚠️ **复用** `loadAssigneeOptions`（`components/pm/columns/assigneeOptions.ts`）
   *    —— 它就是「项目编辑弹窗里『负责人』」那套 `listUsers` 远程搜索
   *    ⇒ ⇒ **不另写一个用户搜索**（PM 的要求：别写两遍）。
   */
  const handleMentionSearch = useCallback(async (keyword: string) => {
    try {
      setUserOptions(await loadAssigneeOptions({ keyWords: keyword }));
    } catch {
      setUserOptions([]);
    }
  }, []);

  /** 选中 / 取消选中 @ 的人 */
  const handleMentionChange = useCallback(
    (ids: number[]) => {
      setMentioned((previous) => {
        const byId = new Map(previous.map((item) => [item.id, item]));
        // ⛔ 别在循环里 `find`（react-doctor 的 `js-index-maps`）⇒ 先建索引
        const nameById = new Map(userOptions.map((item) => [item.value, item.label]));
        for (const id of ids) {
          if (!byId.has(id)) {
            byId.set(id, { id, name: nameById.get(id) ?? String(id) });
          }
        }
        return ids.map((id) => byId.get(id) ?? { id, name: String(id) });
      });
    },
    [userOptions],
  );

  /** 清空输入区（发完 / 改完 / 取消编辑） */
  const resetEditor = useCallback(() => {
    setContent('');
    setMentioned([]);
    setEditingId(null);
  }, []);

  /** 发一条新评论 */
  const handleSend = useCallback(async () => {
    if (taskId == null) return;
    const trimmed = content.trim();
    if (!trimmed) return;
    const payload: CommentCreateParams = {
      target_type_code: TARGET_TYPE_TASK,
      target_id: taskId,
      content: trimmed,
      // ⚠️ **对象**（`{"user_ids": [...]}`）—— 见 ./mentionShape
      mentions: toMentionsPayload(
        mentioned.map((item) => item.id),
        Object.fromEntries(
          mentioned.map((item) => [item.id, item.name] as const),
        ),
      ),
    };
    setSubmitting(true);
    try {
      await createComment(payload);
      resetEditor();
      await loadComments();
    } catch {
      // 失败提示由请求层统一弹 ⇒ 这里保留输入内容，别把人写的东西弄丢
    } finally {
      setSubmitting(false);
    }
  }, [content, loadComments, mentioned, resetEditor, taskId]);

  /** 进入编辑态（把评论内容与 @ 的人搬进输入区） */
  const handleStartEdit = useCallback((comment: CommentOut) => {
    setEditingId(comment.id ?? null);
    setContent(comment.content ?? '');
    const ids = extractMentionedUserIds(comment.mentions);
    const names = extractMentionedUserNames(comment.mentions);
    setMentioned(
      ids.map((id, index) => ({ id, name: names[index] ?? String(id) })),
    );
  }, []);

  /** 取消编辑 */
  const handleCancelEdit = useCallback(() => {
    resetEditor();
  }, [resetEditor]);

  /** 保存编辑 */
  const handleSaveEdit = useCallback(async () => {
    if (taskId == null || editingId == null) return;
    const trimmed = content.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await updateComment(editingId, {
        target_type_code: TARGET_TYPE_TASK,
        target_id: taskId,
        content: trimmed,
        mentions: toMentionsPayload(
          mentioned.map((item) => item.id),
          Object.fromEntries(
            mentioned.map((item) => [item.id, item.name] as const),
          ),
        ),
      });
      resetEditor();
      await loadComments();
    } catch {
      // 同上：失败提示由请求层弹
    } finally {
      setSubmitting(false);
    }
  }, [content, editingId, loadComments, mentioned, resetEditor, taskId]);

  /** 删一条评论（只删自己的） */
  const handleDelete = useCallback(
    async (comment: CommentOut) => {
      if (comment.id == null) return;
      try {
        await deleteComments([comment.id]);
        if (editingId === comment.id) resetEditor();
        await loadComments();
      } catch {
        // 失败提示由请求层统一弹
      }
    },
    [editingId, loadComments, resetEditor],
  );

  /** @ 选择器的值（被 @ 的用户 id） */
  const mentionValues = useMemo(
    () => mentioned.map((item) => item.id),
    [mentioned],
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={520}
      title={task?.title ? `评论 · ${task.title}` : '评论'}
      destroyOnHidden
    >
      <div data-testid="task-comments-panel">
        {/* 列表 */}
        <div data-testid="task-comments-list">
          {loading && comments.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center' }}>
              <Spin />
            </div>
          ) : comments.length === 0 ? (
            <div style={{ padding: 24 }}>
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="还没有评论"
              />
            </div>
          ) : (
            comments.map((comment) => {
              const commentId = comment.id ?? null;
              const isOwn =
                commentId != null &&
                currentUserId != null &&
                comment.created_id === currentUserId;
              const mentionNames = extractMentionedUserNames(comment.mentions);
              const mentionIds = extractMentionedUserIds(comment.mentions);
              const editing = editingId != null && editingId === commentId;

              return (
                <div
                  key={commentId ?? `${comment.created_time ?? ''}-${comment.content}`}
                  data-testid="task-comment-item"
                  data-comment-id={commentId ?? undefined}
                  style={{
                    padding: '12px 0',
                    borderBottom: '1px solid rgba(5, 5, 5, 0.06)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: 4,
                    }}
                  >
                    <strong data-testid="task-comment-author">
                      {comment.created_by?.name ??
                        comment.created_by?.username ??
                        '未知用户'}
                    </strong>
                    <span
                      data-testid="task-comment-time"
                      style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
                    >
                      {formatTime(comment.created_time)}
                    </span>
                    {/* 编辑 / 删除：只在自己的评论上出现（别人的评论只读） */}
                    {isOwn && canUpdate && !editing ? (
                      <Button
                        type="link"
                        size="small"
                        data-testid="task-comment-edit"
                        onClick={() => handleStartEdit(comment)}
                      >
                        编辑
                      </Button>
                    ) : null}
                    {isOwn && canDelete && !editing ? (
                      <Popconfirm
                        title="删除这条评论？"
                        okText="删除"
                        cancelText="取消"
                        onConfirm={() => handleDelete(comment)}
                      >
                        <Button
                          type="link"
                          size="small"
                          danger
                          data-testid="task-comment-delete"
                        >
                          删除
                        </Button>
                      </Popconfirm>
                    ) : null}
                  </div>

                  {/* 内容：Markdown 渲染（⛔ 不用 dangerouslySetInnerHTML） */}
                  <div data-testid="task-comment-content">
                    {editing ? null : (
                      <CommentMarkdown content={comment.content ?? ''} />
                    )}
                  </div>

                  {/* @ 了谁 */}
                  {mentionNames.length > 0 ? (
                    <div
                      data-testid="task-comment-mentions"
                      style={{ marginTop: 4, display: 'flex', gap: 4 }}
                    >
                      {mentionNames.map((name) => (
                        <Tag
                          key={name}
                          data-testid="task-comment-mention"
                          bordered={false}
                        >
                          @{name}
                        </Tag>
                      ))}
                    </div>
                  ) : mentionIds.length > 0 ? (
                    <div
                      data-testid="task-comment-mentions"
                      style={{ marginTop: 4, display: 'flex', gap: 4 }}
                    >
                      {mentionIds.map((id) => (
                        <Tag
                          key={id}
                          data-testid="task-comment-mention"
                          bordered={false}
                        >
                          #{id}
                        </Tag>
                      ))}
                    </div>
                  ) : null}

                  {/* 编辑态：内容与 @ 的人就在下面那块输入区里改 */}
                  {editing ? (
                    <div
                      data-testid="task-comment-editing-hint"
                      style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
                    >
                      正在编辑这条评论 ⇒ 在下方改完点「保存」
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        {/* 输入区：没有 create 权限 ⇒ 整个不渲染（只读列表） */}
        {canCreate ? (
          <div data-testid="task-comment-editor" style={{ marginTop: 16 }}>
            <Input.TextArea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              rows={3}
              placeholder="说点什么…（支持 Markdown）"
              aria-label="评论内容"
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <div data-testid="task-comment-mention-select" style={{ flex: 1 }}>
                <Select
                  mode="multiple"
                  showSearch
                  filterOption={false}
                  allowClear
                  value={mentionValues}
                  onChange={handleMentionChange}
                  onSearch={handleMentionSearch}
                  options={userOptions}
                  placeholder="@ 某人（按姓名搜索）"
                  style={{ width: '100%' }}
                />
              </div>
              {editingId != null ? (
                <>
                  <Button onClick={handleCancelEdit}>取消</Button>
                  <Button
                    type="primary"
                    data-testid="task-comment-save"
                    loading={submitting}
                    onClick={handleSaveEdit}
                  >
                    保存
                  </Button>
                </>
              ) : (
                <Button
                  type="primary"
                  data-testid="task-comment-send"
                  loading={submitting}
                  onClick={handleSend}
                >
                  发送
                </Button>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}

/**
 * 评论内容的 **Markdown 渲染**。
 *
 * 用的是仓里**已有**的 `@ant-design/x-markdown`（`src/pages/Welcome.tsx` 同一套）
 * ⇒ ⇒ **不自己拼 HTML**（⛔ `dangerouslySetInnerHTML`）。
 *
 * ⚠️ `streaming={false}` ⇒ 一次性渲染完（默认的流式打字机效果会让内容慢慢出现
 *    ⇒ 面板里像在加载）。
 */
function CommentMarkdown({ content }: { content: string }): React.ReactElement {
  if (!content) return <span style={{ color: 'rgba(0,0,0,0.45)' }}>（空）</span>;
  return <XMarkdown content={content} streaming={false} />;
}

/**
 * **按时间正序**排（验收标准：评论列表按时间正序）。
 *
 * ⚠️ 后端 `list` 的排序口径不在前端契约里 ⇒ 前端**自己排一遍**，
 *    保证「先发的在上面」（后端若已正序 ⇒ 这里不动它）。
 */
function sortByTime(comments: CommentOut[]): CommentOut[] {
  // ⚠️ 用 `toSorted`（不改原数组）—— react-doctor 的 `js-tosorted-immutable`
  return comments.toSorted((a, b) => {
    const left = a.created_time ? dayjs(a.created_time).valueOf() : 0;
    const right = b.created_time ? dayjs(b.created_time).valueOf() : 0;
    if (!Number.isFinite(left) || !Number.isFinite(right)) return 0;
    return left - right;
  });
}

/** 时间：能解析成日期就显示「x 分钟前」，否则原样显示 */
function formatTime(time?: string | null): string {
  if (!time) return '';
  const parsed = dayjs(time);
  if (!parsed.isValid()) return time;
  return parsed.fromNow();
}

export default TaskCommentsPanel;
