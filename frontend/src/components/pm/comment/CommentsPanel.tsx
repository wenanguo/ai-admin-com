import { useAccess, useModel } from '@umijs/max';
import { Button, Drawer, Empty, Input, Select, Spin } from 'antd';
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
import { loadAssigneeOptions } from '../columns/assigneeOptions';
import { CommentCard } from './CommentCard';
import { buildCommentTree } from './commentThread';
import './CommentsPanel.css';

/**
 * **评论面板**（通用）—— issue #470（任务评论）泛化而来，issue #493 扩到 5 类目标，
 * issue #564 改成**卡片式 + 嵌套回复**。
 *
 * ## 为什么是**独立面板**而不是详情抽屉的一个页签
 *
 * ⚠️ **`TaskDetailDrawer` 保持严格只读**（issue #359 的既定口径，测试里钉着
 *    「输入框数为 0」）⇒ ⇒ 评论**不做进抽屉** ⇒ ⇒ 这里是**另一个抽屉**。
 *    ⛔ 不许把输入框塞进 `TaskDetailDrawer`（那条断言一个字都不许动）。
 *
 * ## 泛化（issue #493）
 *
 * 组件**不再依赖 task 对象** ⇒ props 是 `{ open, targetTypeCode, targetId, onClose }`
 * ⇒ ⇒ 同一个实现服务 5 类目标（task / milestone / project / risk / meeting）
 * ⇒ ⇒ **任务侧行为一个字没变**（任务那边只是把 `task.id` 传成 `targetId`）。
 *
 * ## 目标类型**白名单**（⛔ 别的值不发请求）
 *
 * 后端字典 `module_pm_comment_target_type` 只有五类 ⇒ ⇒ 前端也只认这五类
 * ⇒ ⇒ 传其它值 ⇒ **不发任何请求**（不查列表、不发创建）—— 防止误查。
 *
 * ## 权限门控（issue #470 的验收标准，#493 沿用）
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
 *    ⇒ 「回复」也要 `create` 权限（**没有 create ⇒ 连回复都不给**）。
 *
 * ## 评论列表**不分页**
 *
 * 后端 `list` 虽分页，但按 `target_id` 过滤后量很小 ⇒ **一次全取**
 * ⇒ ⇒ 面板里**没有翻页控件**（这是明确口径，不是漏了）。
 *
 * ## 卡片式 + 嵌套回复（issue #564）
 *
 * - **一条评论 = 一张卡片**（头像 · 姓名 · 时间 · 内容 · 底部操作行）⇒ 见 `./CommentCard`；
 * - **回复**：点「回复」⇒ 就地展开输入框 ⇒ 发送时 `parent_id` = 该条评论的 id
 *   ⇒ ⇒ 子回复**缩进**显示（每层 24px）；
 * - ⭐ **孤儿回复**：父评论被**软删** ⇒ 子回复**照样返回**（`parent_id` 指向不存在的 id）
 *   ⇒ ⇒ 前端**当根显示**（**不丢数据**、**不崩**）⇒ 组树见 `./commentThread`。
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
 *
 * ## ⛔ 不显示 AI 相关字段
 *
 * `ai_summary` / `ai_action_items` 是 PRD §6.6 的 AI 能力（留 v3.3）
 * ⇒ ⇒ 这里**一个都不渲染**（也不留占位）。
 */

/** 权限码（后端 `module_pm_comment` 的按钮权限，与 controller 里的逐字一致） */
export const PM_COMMENT_PERMS = {
  query: 'module_pm_comment:pm_comment:query',
  create: 'module_pm_comment:pm_comment:create',
  update: 'module_pm_comment:pm_comment:update',
  delete: 'module_pm_comment:pm_comment:delete',
} as const;

/**
 * **允许的目标类型**（后端字典 `module_pm_comment_target_type` 的五类）。
 *
 * ⛔ **白名单**：不在这里面的值 ⇒ **不发任何请求**。
 */
export const COMMENT_TARGET_TYPES = [
  'task',
  'milestone',
  'project',
  'risk',
  'meeting',
] as const;

/** 目标类型（白名单里的五个之一） */
export type CommentTargetTypeCode = (typeof COMMENT_TARGET_TYPES)[number];

/**
 * 这个目标类型**受支持**吗（白名单判定）。
 *
 * @param value 传进来的 `target_type_code`
 */
export function isSupportedTargetType(
  value: string | null | undefined,
): value is CommentTargetTypeCode {
  return (
    typeof value === 'string' &&
    (COMMENT_TARGET_TYPES as readonly string[]).includes(value)
  );
}

/** 面板的 props */
export interface CommentsPanelProps {
  /**
   * 抽屉是否打开。
   *
   * ⚠️ **内嵌形态（`embedded`）不传这个** ⇒ 不套抽屉，直接在页签里显示。
   */
  open?: boolean;
  /**
   * 目标类型（**白名单里的五类之一**）。
   *
   * ⛔ 传别的值 ⇒ **不发任何请求**（组件不渲染内容）。
   */
  targetTypeCode: string;
  /** 目标 id（多态，无 FK） */
  targetId?: number | null;
  /** 关面板（抽屉形态用） */
  onClose?: () => void;
  /** 抽屉标题（默认「评论」） */
  title?: React.ReactNode;
  /**
   * **内嵌形态**（页签里用）—— 不套抽屉，直接渲染面板内容。
   *
   * ⚠️ 内嵌形态下 `open` / `onClose` **无意义**（页面自己管显隐）。
   */
  embedded?: boolean;
  /**
   * **测试 id 的前缀**（默认空串）。
   *
   * ⭐ **为什么有它**：任务侧（issue #470）的**既有 e2e 脚本**
   *   （`frontend/e2e/pm-task-comments.spec.ts`）靠 `task-comments-panel` /
   *   `task-comment-item` 这些 id 定位 ⇒ ⇒ 任务侧传 `testIdPrefix="task"`
   *   ⇒ ⇒ **既有 e2e 脚本一个字不用改**（泛化**不改变**任务侧行为）。
   *
   * - 不传 ⇒ `comments-panel` / `comment-item` / `comment-send` …
   * - 传 `'task'` ⇒ `task-comments-panel` / `task-comment-item` …
   */
  testIdPrefix?: string;
}
/** 被 @ 的用户（id + 名字） */
interface MentionedUser {
  id: number;
  name: string;
}

/**
 * **评论面板**（通用）。
 *
 * - 抽屉形态（默认）：`open` + `onClose` ⇒ 另一个抽屉（⛔ 不塞进详情抽屉）。
 * - 内嵌形态（`embedded`）：直接渲染内容（项目详情页的「评论」页签用）。
 *
 * @param props `targetTypeCode` 目标类型 · `targetId` 目标 id · `open` / `onClose` 抽屉形态 · `embedded` 内嵌形态
 */
export function CommentsPanel({
  open,
  targetTypeCode,
  targetId,
  onClose,
  title = '评论',
  embedded = false,
  testIdPrefix = '',
}: CommentsPanelProps): React.ReactElement | null {
  // ⛔ **白名单**：不受支持的目标类型 ⇒ 一个请求都不发（连面板都不渲染）
  if (!isSupportedTargetType(targetTypeCode)) return null;

  /**
   * 面板「活着」的标志（决定要不要取数）。
   *
   * ⚠️ 抽屉形态：**没打开就不取数**（issue #470 的既有行为，一个字没变）；
   *    内嵌形态：一直活着（页签里的面板）。
   */
  const active = embedded ? true : open === true;

  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  const tp = testIdPrefix ? `${testIdPrefix}-` : '';

  const body = (
    <CommentsPanelBody
      active={active}
      targetTypeCode={targetTypeCode}
      targetId={targetId ?? null}
      testIdPrefix={testIdPrefix}
    />
  );

  if (embedded) {
    return (
      <div data-testid={`${tp}comments-panel-embedded`}>
        <div data-testid={`${tp}comments-panel`}>{body}</div>
      </div>
    );
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={520}
      title={title}
      destroyOnHidden
    >
      <div data-testid={`${tp}comments-panel`}>{body}</div>
    </Drawer>
  );
}

/** 面板内容（抽屉与内嵌两种形态共用 ⇒ ⇒ 只有一份实现） */
interface CommentsPanelBodyProps {
  /** 面板是不是「活着」的（false ⇒ 不取数） */
  active: boolean;
  /** 目标类型（**已过白名单**） */
  targetTypeCode: CommentTargetTypeCode;
  /** 目标 id（null ⇒ 不取数） */
  targetId: number | null;
  /** 测试 id 的前缀（默认空串） */
  testIdPrefix: string;
}

/**
 * 评论面板的**内容**（列表 + 输入区）。
 *
 * @param props `active` 是否活着 · `targetTypeCode` 目标类型 · `targetId` 目标 id
 */
function CommentsPanelBody({
  active,
  targetTypeCode,
  targetId,
  testIdPrefix,
}: CommentsPanelBodyProps): React.ReactElement {
  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  const tp = testIdPrefix ? `${testIdPrefix}-` : '';

  const access = useAccess();
  const { initialState } = useModel('@@initialState');
  const currentUserId = initialState?.currentUser?.id;

  const canQuery = access.hasPermission(PM_COMMENT_PERMS.query);
  const canCreate = access.hasPermission(PM_COMMENT_PERMS.create);
  const canUpdate = access.hasPermission(PM_COMMENT_PERMS.update);
  const canDelete = access.hasPermission(PM_COMMENT_PERMS.delete);

  /** 评论列表（**一次全取** ⇒ 前端自己组树） */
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
  /** 正在编辑的那条评论（null = 不是编辑态） */
  const [editingComment, setEditingComment] = useState<CommentOut | null>(null);
  /** 正在回复的那条评论的 id（null = 没展开回复框） */
  const [replyingToId, setReplyingToId] = useState<number | null>(null);
  /** 回复框里的内容 */
  const [replyContent, setReplyContent] = useState('');
  /** 写操作进行中 */
  const [submitting, setSubmitting] = useState(false);

  /**
   * **组好的评论树**（issue #564：先排序 ⇒ 再组树 ⇒ 孤儿当根）。
   */
  const tree = useMemo(() => buildCommentTree(comments), [comments]);

  /**
   * 拉评论列表。
   *
   * ⚠️ **一次全取**（`page_size: 100` = 后端上限）⇒ 面板里不分页。
   */
  const loadComments = useCallback(async () => {
    if (targetId == null) return;
    setLoading(true);
    try {
      const res = await listComments({
        target_type_code: targetTypeCode,
        target_id: targetId,
        page_no: 1,
        page_size: 100,
      });
      setComments(res?.data?.items ?? []);
    } catch {
      // 失败提示由请求层统一弹（见 src/requestErrorConfig.ts）⇒ 这里只兜住状态
      setComments([]);
    } finally {
      setLoading(false);
    }
  }, [targetId, targetTypeCode]);

  /** 打开面板时取数（换了目标也要重取） */
  useEffect(() => {
    if (!active) return;
    if (targetId == null) return;
    if (!canQuery) return;
    void loadComments();
  }, [active, canQuery, loadComments, targetId]);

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
    setEditingComment(null);
  }, []);

  /** 发一条新评论（**根评论** ⇒ `parent_id` = null） */
  const handleSend = useCallback(async () => {
    if (targetId == null) return;
    const trimmed = content.trim();
    if (!trimmed) return;
    const payload: CommentCreateParams = {
      target_type_code: targetTypeCode,
      target_id: targetId,
      content: trimmed,
      // ⚠️ **对象**（`{"user_ids": [...]}`）—— 见 ./mentionShape
      mentions: toMentionsPayload(
        mentioned.map((item) => item.id),
        Object.fromEntries(
          mentioned.map((item) => [item.id, item.name] as const),
        ),
      ),
      // ⭐ 根评论 ⇒ 没有父评论
      parent_id: null,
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
  }, [content, loadComments, mentioned, resetEditor, targetId, targetTypeCode]);

  /** 进入编辑态（把评论内容与 @ 的人搬进输入区） */
  const handleStartEdit = useCallback((comment: CommentOut) => {
    setEditingComment(comment);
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
    if (targetId == null || editingComment?.id == null) return;
    const trimmed = content.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await updateComment(editingComment.id, {
        target_type_code: targetTypeCode,
        target_id: targetId,
        content: trimmed,
        mentions: toMentionsPayload(
          mentioned.map((item) => item.id),
          Object.fromEntries(
            mentioned.map((item) => [item.id, item.name] as const),
          ),
        ),
        // ⚠️ 改的是**回复**时 ⇒ `parent_id` 保持原样（别把回复降级成根评论）
        parent_id: editingComment.parent_id ?? null,
      });
      resetEditor();
      await loadComments();
    } catch {
      // 同上：失败提示由请求层弹
    } finally {
      setSubmitting(false);
    }
  }, [
    content,
    editingComment,
    loadComments,
    mentioned,
    resetEditor,
    targetId,
    targetTypeCode,
  ]);

  /** 删一条评论（只删自己的） */
  const handleDelete = useCallback(
    async (comment: CommentOut) => {
      if (comment.id == null) return;
      try {
        await deleteComments([comment.id]);
        if (editingComment?.id === comment.id) resetEditor();
        if (replyingToId === comment.id) {
          setReplyingToId(null);
          setReplyContent('');
        }
        await loadComments();
      } catch {
        // 失败提示由请求层统一弹
      }
    },
    [editingComment, loadComments, replyingToId, resetEditor],
  );

  /** 点「回复」⇒ 就地展开回复框 */
  const handleStartReply = useCallback((comment: CommentOut) => {
    if (comment.id == null) return;
    setReplyingToId(comment.id);
    setReplyContent('');
  }, []);

  /** 取消回复 */
  const handleCancelReply = useCallback(() => {
    setReplyingToId(null);
    setReplyContent('');
  }, []);

  /** 回复框内容变了 */
  const handleReplyContentChange = useCallback((value: string) => {
    setReplyContent(value);
  }, []);

  /** 发送回复（⭐ `parent_id` = 被回复的那条评论的 id） */
  const handleSendReply = useCallback(async () => {
    if (targetId == null || replyingToId == null) return;
    const trimmed = replyContent.trim();
    if (!trimmed) return;
    const payload: CommentCreateParams = {
      target_type_code: targetTypeCode,
      target_id: targetId,
      content: trimmed,
      mentions: toMentionsPayload([]),
      // ⭐ **父评论 id** ⇒ 后端把它挂成子回复
      parent_id: replyingToId,
    };
    setSubmitting(true);
    try {
      await createComment(payload);
      setReplyingToId(null);
      setReplyContent('');
      await loadComments();
    } catch {
      // 失败提示由请求层统一弹 ⇒ 保留回复内容
    } finally {
      setSubmitting(false);
    }
  }, [loadComments, replyContent, replyingToId, targetId, targetTypeCode]);

  /** @ 选择器的值（被 @ 的用户 id） */
  const mentionValues = useMemo(
    () => mentioned.map((item) => item.id),
    [mentioned],
  );

  return (
    <>
      {/* 列表（**卡片式** ⇒ 一条评论一张卡片 ⇒ 子回复缩进） */}
      <div data-testid={`${tp}comments-list`}>
        {loading && comments.length === 0 ? (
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
              canCreate={canCreate}
              canUpdate={canUpdate}
              canDelete={canDelete}
              editingId={editingComment?.id ?? null}
              replyingToId={replyingToId}
              replyContent={replyContent}
              submitting={submitting}
              onStartReply={handleStartReply}
              onCancelReply={handleCancelReply}
              onReplyContentChange={handleReplyContentChange}
              onSendReply={handleSendReply}
              onStartEdit={handleStartEdit}
              onDelete={handleDelete}
            />
          ))
        )}
      </div>

      {/* 输入区：没有 create 权限 ⇒ 整个不渲染（只读列表） */}
      {canCreate ? (
        <div data-testid={`${tp}comment-editor`} style={{ marginTop: 16 }}>
          <Input.TextArea
            value={content}
            onChange={(event) => setContent(event.target.value)}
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
                onChange={handleMentionChange}
                onSearch={handleMentionSearch}
                options={userOptions}
                placeholder="@ 某人（按姓名搜索）"
                style={{ width: '100%' }}
              />
            </div>
            {editingComment != null ? (
              <>
                <Button onClick={handleCancelEdit}>取消</Button>
                <Button
                  type="primary"
                  data-testid={`${tp}comment-save`}
                  loading={submitting}
                  onClick={handleSaveEdit}
                >
                  保存
                </Button>
              </>
            ) : (
              <Button
                type="primary"
                data-testid={`${tp}comment-send`}
                loading={submitting}
                onClick={handleSend}
              >
                发送
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

export default CommentsPanel;
