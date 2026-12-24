import { request } from '@umijs/max';
import type { ApiResponse, PageResult } from '@/services/types';
import type { MentionsPayload } from './mentionShape';
import { PM_COMMENT_PREFIX } from './paths';

/**
 * **任务评论** service（issue #470）。
 *
 * 后端的坑（AiAdmin `app/plugin/module_pm_comment/`）：
 * - 路由前缀是**两段**的 `/pm_comment/pm_comment`（容器前缀 + controller 自己的
 *   `/pm_comment`）—— 一律由 `PM_COMMENT_PREFIX` 拼出；
 * - `mentions` 的声明类型是 **`dict[str, Any] | None`** ⇒ ⛔ **发数组会被 pydantic 拒（422）**
 *   ⇒ ⇒ 必须发对象，且用通知服务的首选形状 `{"user_ids": [...]}`（见 `./mentionShape`）；
 * - 更新是 `PUT /pm_comment/pm_comment/update/{id}` 且要**整对象**
 *   （后端 `ModulePmCommentUpdateSchema` 继承 CreateSchema，没有 PATCH）；
 * - 删除的请求体是**裸数组**（不是 `{ ids }`）；
 * - `target_type_code` 是字典 `module_pm_comment_target_type` 的值（`task` / `milestone` /
 *   `project` / `risk` / `meeting`）⇒ issue #493 起**前端用这五类**
 *   （白名单之外的类型前端**不发请求**）。
 */

/** 后端 `CommonSchema`（用户信息） */
export interface CommentUserRef {
  id?: number | null;
  name?: string | null;
  username?: string | null;
}

/** 后端 `ModulePmCommentOutSchema` */
export interface CommentOut {
  id?: number | null;
  /** 目标类型（字典 `module_pm_comment_target_type`）—— 五类：task / milestone / project / risk / meeting */
  target_type_code?: string | null;
  /** 目标 id（多态，无 FK）—— 任务 / 里程碑 / 项目 / 风险 / 会议的 id */
  target_id?: number | null;
  /** 父评论 id —— ⛔ **回复**用它（issue #564：后端已支持） */
  parent_id?: number | null;
  /** 评论内容（Markdown / HTML） */
  content?: string | null;
  /** @ 的用户（**对象**，不是数组）—— 形状见 `./mentionShape` */
  mentions?: Record<string, unknown> | null;
  /** 附件 —— 本单**不支持附件**（不做） */
  attachments?: Record<string, unknown> | null;
  /** AI 总结 —— v2.0 已去 AI 线，本单**不显示** */
  ai_summary?: string | null;
  /** AI action items —— 同上，不显示 */
  ai_action_items?: Record<string, unknown> | null;
  /** 修改时间 */
  edited_at?: string | null;
  /** 作者 id（`created_id`）—— 用来判「是不是自己的评论」 */
  created_id?: number | null;
  /** 作者信息 */
  created_by?: CommentUserRef | null;
  created_time?: string | null;
  updated_time?: string | null;
}

/**
 * 评论列表的入参。
 *
 * ⚠️ **五类目标**（issue #493）：`task` / `milestone` / `project` / `risk` / `meeting`
 * ⇒ 前端的白名单在 `components/pm/comment/CommentsPanel.tsx`。
 */
export type CommentListParams = {
  /** 目标类型 —— 五类之一 */
  target_type_code: string;
  /** 目标 id（对应目标类型的 id） */
  target_id: number;
  /** 页码（默认 1） */
  page_no?: number;
  /** 每页条数（默认 100 = 后端上限） */
  page_size?: number;
};

/** 评论新增的载荷（后端 `ModulePmCommentCreateSchema`） */
export type CommentCreateParams = {
  /** 目标类型 —— 五类之一 */
  target_type_code: string;
  /** 目标 id（对应目标类型的 id） */
  target_id: number;
  /** 内容（Markdown）—— 必填 */
  content: string;
  /** @ 了谁 —— ⛔ 必须是**对象**（`{"user_ids": [...]}`），见 `./mentionShape` */
  mentions?: MentionsPayload;
  /**
   * **父评论 id**（issue #564 · 嵌套回复）。
   *
   * - 根评论 ⇒ `null`（不传也行）；
   * - 回复 ⇒ 父评论的 id。
   *
   * ⚠️ 后端 `ModulePmCommentCreateSchema` **已有**这个字段（`int | None`）
   *    ⇒ ⇒ **前端直接传**（⛔ 不改后端仓）。
   */
  parent_id?: number | null;
};

/**
 * 评论更新的载荷 —— 与新增**同形**。
 *
 * ⚠️ 后端 `ModulePmCommentUpdateSchema` **继承** CreateSchema ⇒ 整对象 PUT
 * ⇒ 少一个必填字段就 422 ⇒ ⇒ `target_type_code` / `target_id` 都要带上。
 */
export type CommentUpdateParams = CommentCreateParams;

/**
 * 取某个目标的评论列表。
 *
 * ⚠️ **后端是分页的，但本仓按 `target_id` 过滤后一次全取**（一个任务的评论量很小）
 * ⇒ ⇒ 面板里**不分页**（明确口径：不做翻页控件）。
 *
 * @param params `target_type_code`（五类之一）+ `target_id`（对应目标的 id）
 */
export async function listComments(
  params: CommentListParams,
): Promise<ApiResponse<PageResult<CommentOut>>> {
  return request<ApiResponse<PageResult<CommentOut>>>(
    `${PM_COMMENT_PREFIX}/list`,
    {
      method: 'GET',
      params: {
        target_type_code: params.target_type_code,
        target_id: params.target_id,
        page_no: params.page_no ?? 1,
        page_size: params.page_size ?? 100,
      },
    },
  );
}

/** 发一条评论 */
export async function createComment(
  params: CommentCreateParams,
): Promise<ApiResponse<CommentOut>> {
  return request<ApiResponse<CommentOut>>(`${PM_COMMENT_PREFIX}/create`, {
    method: 'POST',
    data: params,
  });
}

/** 改一条评论（整对象 PUT，后端没有 PATCH） */
export async function updateComment(
  id: number,
  params: CommentUpdateParams,
): Promise<ApiResponse<CommentOut>> {
  return request<ApiResponse<CommentOut>>(`${PM_COMMENT_PREFIX}/update/${id}`, {
    method: 'PUT',
    data: params,
  });
}

/** 删评论（支持批量；后端请求体是裸数组，不是 `{ ids }`） */
export async function deleteComments(
  ids: number[],
): Promise<ApiResponse<null>> {
  return request<ApiResponse<null>>(`${PM_COMMENT_PREFIX}/delete`, {
    method: 'DELETE',
    data: ids,
  });
}
