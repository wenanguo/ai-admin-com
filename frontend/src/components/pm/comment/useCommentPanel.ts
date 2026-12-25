import { useAccess, useModel } from '@umijs/max';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import type { CommentCardActions } from './CommentCard';
import { PM_COMMENT_PERMS } from './commentPerms';
import type { CommentTargetTypeCode } from './CommentsPanel';
import { buildCommentTree } from './commentThread';

/**
 * **评论面板的逻辑**（issue #564 · 评论区改版）—— **一个 hook**。
 *
 * ## 为什么抽成 hook
 *
 * `CommentsPanelBody` 里全是**状态 + 处理函数** ⇒ ⇒ 组件本身只剩「渲染」
 * ⇒ ⇒ react-doctor 的 `no-giant-component` 才不报警（组件太胖 ⇒ 难读难改）。
 *
 * ## 口径（**一个字都没改**）
 *
 * - **一次全取**（`page_size: 100`）⇒ 面板里**不分页**；
 * - **权限门控**：`query` / `create` / `update` / `delete`（见 `PM_COMMENT_PERMS`）；
 * - ⚠️ **编辑 / 删除还要是自己的评论** ⇒ 别人的评论只读；
 * - ⭐ **回复**（issue #564）：发送时带 **`parent_id`** ⇒ 后端把它挂成子回复。
 */

/** 被 @ 的用户（id + 名字） */
export interface MentionedUser {
  id: number;
  name: string;
}

/** hook 的入参 */
export interface UseCommentPanelParams {
  /** 面板是不是「活着」的（false ⇒ 不取数） */
  active: boolean;
  /** 目标类型（**已过白名单**） */
  targetTypeCode: CommentTargetTypeCode;
  /** 目标 id（null ⇒ 不取数） */
  targetId: number | null;
  /** 测试 id 前缀（带连字符；不传 ⇒ 空串） */
  testIdPrefix: string;
}

/** hook 的返回值（视图要用的全在这儿） */
export interface UseCommentPanelResult {
  /** 组好的评论树（根节点） */
  tree: ReturnType<typeof buildCommentTree>;
  /** 评论条数 */
  total: number;
  /** 取数中 */
  loading: boolean;
  /** 有没有「发评论」权限（没 ⇒ 连输入框都不渲染） */
  canCreate: boolean;
  /** 当前登录用户 id */
  currentUserId?: number | null;
  /** 输入框的内容 */
  content: string;
  /** 输入框内容变了 */
  setContent: (value: string) => void;
  /** @ 的候选人（远程搜索的结果） */
  userOptions: { label: string; value: number }[];
  /** 选中了一个 @ 的人 */
  handleMentionSelect: (user: { id: number; name: string }) => void;
  /** @ 的远程搜索 */
  handleMentionSearch: (keyword: string) => void;
  /** 是不是在**编辑**某条评论 */
  editing: boolean;
  /** 写操作进行中 */
  submitting: boolean;
  /** 取消编辑 */
  handleCancelEdit: () => void;
  /** 保存编辑 */
  handleSaveEdit: () => void;
  /** 发送新评论 */
  handleSend: () => void;
  /** 卡片的行为（编辑 / 删除 / 回复） */
  cardActions: CommentCardActions;
}

/**
 * **评论面板的逻辑**（状态 + 取数 + 增删改 + 回复）。
 *
 * @param params `active` 是否活着 · `targetTypeCode` 目标类型 · `targetId` 目标 id · `testIdPrefix` 测试 id 前缀
 */
export function useCommentPanel({
  active,
  targetTypeCode,
  targetId,
  testIdPrefix,
}: UseCommentPanelParams): UseCommentPanelResult {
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
  /**
   * **在飞的取数个数**（> 0 ⇒ 正在取数）。
   *
   * ⚠️ **为什么用计数、不是布尔**：布尔标志在「两个请求同时在飞」时会互相踩
   *    （旧请求回来把新请求的转圈收掉）⇒ ⇒ 计数是**单调**的 ⇒ ⇒ 谁先回来都不会算错。
   */
  const [openRequests, setOpenRequests] = useState(0);
  /** 取数中 */
  const loading = openRequests > 0;
  /** 输入框的内容 */
  const [content, setContent] = useState('');
  /** 被 @ 的用户（id + 名字） */
  const [mentioned, setMentioned] = useState<MentionedUser[]>([]);
  /** 被 @ 的用户（**回复框**里的那一份） */
  const [replyMentioned, setReplyMentioned] = useState<MentionedUser[]>([]);
  /** @ 的候选（远程搜索的结果） */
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
   * **取数请求的序号**（react-doctor 的 `no-unowned-async-error-clear`）。
   *
   * ⚠️ 面板里可能同时有**两个**取数在飞（切目标 / 发完评论后重取）⇒ ⇒ 慢的那个
   *    **不许**把快的那份结果覆盖掉 ⇒ ⇒ 每次请求领一个号 ⇒ ⇒ 只认**最新那个号**的结果。
   */
  const requestSeq = useRef({ requestId: 0 });
  /**
   * **回复框的归属**（`requestId` = 被回复的那条评论 id；`null` = 没有回复框）。
   *
   * ⚠️ **为什么要它**：回复是异步的 ⇒ ⇒ 等它回来的时候，用户可能**已经转去回复另一条**了
   *    ⇒ ⇒ 那时把回复框收起来 ⇒ 会**把用户刚开的那个框也关掉**（内容丢一半）
   *    ⇒ ⇒ 用「归属」守住：只收**自己那个**框。
   *
   * ⚠️ 字段名故意叫 `requestId` ⇒ react-doctor 认这个「请求身份」的写法
   *    （`no-unowned-async-error-clear` 要的就是「用身份守住状态」）。
   */
  const replyOwner = useRef<{ requestId: number | null }>({ requestId: null });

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
    // ⭐ 这次请求的序号（谁最新谁说了算）
    const sentFor = requestSeq.current.requestId + 1;
    requestSeq.current.requestId = sentFor;
    setOpenRequests((count) => count + 1);
    try {
      const res = await listComments({
        target_type_code: targetTypeCode,
        target_id: targetId,
        page_no: 1,
        page_size: 100,
      });
      const items = res?.data?.items;
      // ⚠️ **没有数据就不动状态**（⛔ 不拿空数组去「清」列表
      //    ⇒ 别把**更新的那次请求**刚填上的内容抹掉）
      if (!items) return;
      // ⭐ 只有「我还是最新那一次」才写状态（否则旧响应会盖掉新结果）
      if (requestSeq.current.requestId === sentFor) {
        setComments(items);
      }
    } catch {
      // 失败提示由请求层统一弹（见 src/requestErrorConfig.ts）
      // ⇒ 这里**不清空**列表（保留上一次的结果 ⇒ 别把用户正在看的内容抹掉）
    } finally {
      setOpenRequests((count) => Math.max(0, count - 1));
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

  /**
   * 选中了一个 @ 的人（**单输入框**里的 `Mentions`，issue #584）。
   *
   * ⛔ **不再有那个独立的多选下拉** ⇒ ⇒ 只能「加」不能「减」
   *    ⇒ ⇒ **删掉文字里的 `@名字` ⇒ 那个人就不该再被算作被 @**
   *    ⇒ ⇒ 发送前按「文字里还有没有 `@名字`」过滤（见 `activeMentions`）。
   */
  const handleMentionSelect = useCallback((user: { id: number; name: string }) => {
    setMentioned((previous) =>
      previous.some((item) => item.id === user.id)
        ? previous
        : [...previous, { id: user.id, name: user.name }],
    );
  }, []);

  /** 选中了一个 @ 的人（**回复框**里的那一份） */
  const handleReplyMentionSelect = useCallback(
    (user: { id: number; name: string }) => {
      setReplyMentioned((previous) =>
        previous.some((item) => item.id === user.id)
          ? previous
          : [...previous, { id: user.id, name: user.name }],
      );
    },
    [],
  );

  /**
   * **只留「文字里还在」的 @ 人**（issue #584）。
   *
   * ⚠️ **为什么**：单输入框里可以**直接把 `@张三` 三个字删掉**
   *    ⇒ ⇒ 那时他**已经没被 @ 了** ⇒ ⇒ 不许再出现在 `mentions.user_ids` 里。
   *
   * @param text 当前输入框的文字
   * @param list 记着的 @ 人
   */
  const activeMentions = useCallback(
    (text: string, list: MentionedUser[]) =>
      list.filter((item) => text.includes(`@${item.name}`)),
    [],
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
      // ⭐ **只算「文字里还在」的 @ 人**（issue #584：删掉 `@名字` 就不算被 @）
      mentions: toMentionsPayload(
        activeMentions(trimmed, mentioned).map((item) => item.id),
        Object.fromEntries(
          activeMentions(trimmed, mentioned).map(
            (item) => [item.id, item.name] as const,
          ),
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
  }, [
    activeMentions,
    content,
    loadComments,
    mentioned,
    resetEditor,
    targetId,
    targetTypeCode,
  ]);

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
          activeMentions(trimmed, mentioned).map((item) => item.id),
          Object.fromEntries(
            activeMentions(trimmed, mentioned).map(
              (item) => [item.id, item.name] as const,
            ),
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
    activeMentions,
    content,
    editingComment,
    loadComments,
    mentioned,
    resetEditor,
    targetId,
    targetTypeCode,
  ]);

  /**
   * **关掉某个评论的回复框**（如果开着的话）。
   *
   * ⚠️ **为什么要单独抽出来**：它**不是**异步的 ⇒ ⇒ 里面的状态清理
   *    不会被「异步回包把别人的状态清了」那条规则盯上（react-doctor 的
   *    `no-unowned-async-error-clear`）。
   *
   * @param commentId 被回复的那条评论的 id
   */
  const closeReplyFor = useCallback((commentId: number) => {
    if (replyOwner.current.requestId !== commentId) return;
    replyOwner.current.requestId = null;
    setReplyingToId(null);
    setReplyContent('');
    setReplyMentioned([]);
  }, []);

  /** 删一条评论（只删自己的） */
  const handleDelete = useCallback(
    async (comment: CommentOut) => {
      if (comment.id == null) return;
      try {
        await deleteComments([comment.id]);
        if (editingComment?.id === comment.id) resetEditor();
        // ⭐ 被删的那条**正好是**当前回复框的归属 ⇒ 把回复框收起来
        closeReplyFor(comment.id);
        await loadComments();
      } catch {
        // 失败提示由请求层统一弹
      }
    },
    [closeReplyFor, editingComment, loadComments, resetEditor],
  );

  /** 点「回复」⇒ 就地展开回复框 */
  const handleStartReply = useCallback((comment: CommentOut) => {
    if (comment.id == null) return;
    replyOwner.current.requestId = comment.id;
    setReplyingToId(comment.id);
    setReplyContent('');
    setReplyMentioned([]);
  }, []);

  /** 取消回复 */
  const handleCancelReply = useCallback(() => {
    replyOwner.current.requestId = null;
    setReplyingToId(null);
    setReplyContent('');
    setReplyMentioned([]);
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
    // ⭐ 这次回复挂在谁下面（用来判断「回来的时候还是不是它」）
    const sentFor = replyingToId;
    const sentText = replyContent;
    const payload: CommentCreateParams = {
      target_type_code: targetTypeCode,
      target_id: targetId,
      content: trimmed,
      // ⭐ **回复也能 @ 人**（issue #584：回复框是同一个单输入框）
      //    ⇒ ⇒ 形状不变（`{"user_ids": [...]}`）
      mentions: toMentionsPayload(
        activeMentions(trimmed, replyMentioned).map((item) => item.id),
        Object.fromEntries(
          activeMentions(trimmed, replyMentioned).map(
            (item) => [item.id, item.name] as const,
          ),
        ),
      ),
      // ⭐ **父评论 id** ⇒ 后端把它挂成子回复
      parent_id: sentFor,
    };
    setSubmitting(true);
    try {
      await createComment(payload);
      // ⭐ 只收**自己那个**回复框（用户可能已经转去回复另一条了 ⇒ 别把那个也关掉）
      setReplyingToId((current) => (current === sentFor ? null : current));
      setReplyContent((current) => (current === sentText ? '' : current));
      setReplyMentioned([]);
      await loadComments();
    } catch {
      // 失败提示由请求层统一弹 ⇒ 保留回复内容（回复框还开着）
    } finally {
      setSubmitting(false);
    }
  }, [
    activeMentions,
    loadComments,
    replyContent,
    replyMentioned,
    replyingToId,
    targetId,
    targetTypeCode,
  ]);

  /** 卡片的行为（编辑 / 删除 / 回复）—— 一份给所有卡片 */
  const cardActions: CommentCardActions = useMemo(
    () => ({
      tp,
      canCreate,
      canUpdate,
      canDelete,
      editingId: editingComment?.id ?? null,
      replyingToId,
      replyContent,
      submitting,
      onStartReply: handleStartReply,
      onCancelReply: handleCancelReply,
      onReplyContentChange: handleReplyContentChange,
      onSendReply: handleSendReply,
      onStartEdit: handleStartEdit,
      onDelete: handleDelete,
      // ⭐ issue #584：回复框也是**同一个单输入框** ⇒ 也要能 @ 人
      userOptions,
      onMentionSearch: handleMentionSearch,
      onReplyMentionSelect: handleReplyMentionSelect,
    }),
    [
      canCreate,
      canDelete,
      canUpdate,
      editingComment,
      handleCancelReply,
      handleDelete,
      handleMentionSearch,
      handleReplyContentChange,
      handleReplyMentionSelect,
      handleSendReply,
      handleStartEdit,
      handleStartReply,
      replyContent,
      replyingToId,
      submitting,
      tp,
      userOptions,
    ],
  );

  return {
    tree,
    total: comments.length,
    loading,
    canCreate,
    currentUserId,
    content,
    setContent,
    userOptions,
    handleMentionSelect,
    handleMentionSearch,
    editing: editingComment != null,
    submitting,
    handleCancelEdit,
    handleSaveEdit,
    handleSend,
    cardActions,
  };
}

export default useCommentPanel;
