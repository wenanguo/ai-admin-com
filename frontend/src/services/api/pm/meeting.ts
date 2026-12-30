import { request } from '@umijs/max';
import type { ApiResponse, PageQuery, PageResult } from '@/services/types';
import type { MentionsPayload } from './mentionShape';
import { PM_MEETING_PREFIX } from './paths';

/**
 * **会议记录** service（issue #471）。
 *
 * 后端的坑（AiAdmin `app/plugin/module_pm_meeting/`）：
 * - 路由前缀是**两段**的 `/pm_meeting/pm_meeting`（容器前缀 + controller 自己的
 *   `/pm_meeting`）—— 一律由 `PM_MEETING_PREFIX` 拼出；
 * - `attendees` 的声明类型是 **`dict[str, Any] | None`** ⇒ ⛔ **发数组会被 pydantic 拒（422）**
 *   ⇒ ⇒ 必须发对象，且用通知服务的首选形状 `{"user_ids": [...]}`（见 `./mentionShape`）
 *   —— ⭐ **与 #470 的 `mentions` 是同一个坑 ⇒ 复用同一份工具，不另写一遍**；
 * - 更新是 `PUT /pm_meeting/pm_meeting/update/{id}` 且要**整对象**
 *   （后端 `ModulePmMeetingUpdateSchema` 继承 CreateSchema，没有 PATCH）；
 * - 删除的请求体是**裸数组**（不是 `{ ids }`）。
 *
 * ⚠️ **本仓不做的字段**（issue #471 的「不做」栏）：
 * - `audio_url` / `transcript_url` —— 本仓**没有上传通道** ⇒ 只存 URL 没有意义；
 * - `ai_summary` / `ai_action_items` —— v2.0 已删 AI 线 ⇒ 那两个字段永远是空的。
 *
 * ⇒ ⇒ 出参类型里**保留**它们（要与后端一致），但**组件层一律不显示**
 * （显示空位只会让人以为坏了）。
 */

/** 后端 `ModulePmMeetingOutSchema` */
export interface MeetingOut {
  id?: number | null;
  /** 所属项目（`module_pm_project.id`）—— 会议记录**天然属项目** */
  project_id?: number | null;
  /** 会议名称 */
  title?: string | null;
  /** 原始转写文本（≤ 8000 字）—— 可只读展示 */
  content?: string | null;
  /** 会议时长（分钟） */
  duration_minutes?: number | null;
  /** 会议时间 */
  meeting_time?: string | null;
  /** 参会人（**对象**，不是数组）—— 形状见 `./mentionShape` */
  attendees?: Record<string, unknown> | null;
  /** 录音文件 URL —— ⚠️ 本仓**不显示**（没有上传通道） */
  audio_url?: string | null;
  /** 转写文件 URL —— ⚠️ 本仓**不显示**（没有上传通道） */
  transcript_url?: string | null;
  /** AI 总结 —— ⚠️ 本仓**不显示**（v2.0 已删 AI 线） */
  ai_summary?: string | null;
  /** AI action items —— ⚠️ 本仓**不显示**（v2.0 已删 AI 线） */
  ai_action_items?: Record<string, unknown> | null;
  /** 状态（字典 `module_pm_meeting_status`） */
  status_code?: string | null;
  created_time?: string | null;
  updated_time?: string | null;
}

/** 后端 `ModulePmMeetingQueryParam`（分页部分由 `PaginationQueryParam` 提供） */
export type MeetingListParams = Partial<PageQuery> & {
  /** 所属项目 */
  project_id?: number;
  /** 会议名称（后端按 LIKE 匹配） */
  title?: string;
  /** 会议时间 */
  meeting_time?: string;
  /** 时长（分钟） */
  duration_minutes?: number;
  /** 状态（字典 `module_pm_meeting_status`） */
  status_code?: string;
};

/**
 * **参会人载荷**（issue #675）。
 *
 * - **新形状** `{"names": ["张三", "李四"]}` —— 自由文本标签（人不绑定系统成员）；
 * - **老形状** `{"user_ids": [...], "user_names": {...}}` —— 库里已有 ⇒ 仍兼容。
 *
 * ⚠️ ⛔ **绝不能是数组**（后端 `attendees` 是 `dict[str, Any]` ⇒ 发数组会 422）。
 */
export type MeetingAttendeesPayload = { names: string[] } | MentionsPayload;

/** 后端 `ModulePmMeetingCreateSchema` */
export type MeetingCreateParams = {
  /** 所属项目 —— 本仓的会议记录**恒挂在某个项目下** */
  project_id: number;
  /** 会议名称 —— 必填 */
  title: string;
  /** 会议纪要（issue #675：**HTML** · 富文本编辑器出来的 · ≤ 8000 字） */
  content?: string | null;
  /** 会议时长（分钟） */
  duration_minutes?: number | null;
  /** 会议时间（`YYYY-MM-DD HH:mm:ss`） */
  meeting_time?: string | null;
  /** 参会人 —— ⛔ 必须是**对象**（新形状 `{"names": [...]}`），见 `MeetingAttendeesPayload` */
  attendees?: MeetingAttendeesPayload | null;
  /** 状态（字典 `module_pm_meeting_status`）—— 必填 */
  status_code: string;
};

/**
 * 更新要传**整对象**：后端 UpdateSchema 继承 CreateSchema ⇒ 必填集相同。
 */
export type MeetingUpdateParams = MeetingCreateParams;

/** 会议记录列表 */
export async function listMeetings(
  params: MeetingListParams,
): Promise<ApiResponse<PageResult<MeetingOut>>> {
  return request<ApiResponse<PageResult<MeetingOut>>>(
    `${PM_MEETING_PREFIX}/list`,
    {
      method: 'GET',
      params,
    },
  );
}

/** 新增会议记录 */
export async function createMeeting(
  params: MeetingCreateParams,
): Promise<ApiResponse<MeetingOut>> {
  return request<ApiResponse<MeetingOut>>(`${PM_MEETING_PREFIX}/create`, {
    method: 'POST',
    data: params,
  });
}

/** 更新会议记录（整对象 PUT，后端没有 PATCH） */
export async function updateMeeting(
  id: number,
  params: MeetingUpdateParams,
): Promise<ApiResponse<MeetingOut>> {
  return request<ApiResponse<MeetingOut>>(`${PM_MEETING_PREFIX}/update/${id}`, {
    method: 'PUT',
    data: params,
  });
}

/** 删会议记录（支持批量；后端请求体是裸数组，不是 `{ ids }`） */
export async function deleteMeeting(
  ids: number[],
): Promise<ApiResponse<null>> {
  return request<ApiResponse<null>>(`${PM_MEETING_PREFIX}/delete`, {
    method: 'DELETE',
    data: ids,
  });
}
