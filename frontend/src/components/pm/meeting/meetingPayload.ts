import {
  extractMentionedUserIds,
  extractMentionedUserNames,
  toMentionsPayload,
} from '@/services/api/pm/mentionShape';
import type {
  MeetingCreateParams,
  MeetingOut,
} from '@/services/api/pm/meeting';

/**
 * **会议记录表单 → 后端载荷**的转换（issue #471）。
 *
 * ## 为什么单独一个文件
 *
 * 「参会人」这一项有一个**类型陷阱**（与 #470 的 `mentions` 同一个坑）：
 * 后端 `ModulePmMeetingCreateSchema.attendees` 的声明类型是
 * **`dict[str, Any] | None`** ⇒ ⛔ **发数组会被 pydantic 拒（422）**
 * ⇒ ⇒ 必须发**对象** `{"user_ids": [...]}`。
 *
 * ⇒ 这里**复用** `services/api/pm/mentionShape.ts` 的 `toMentionsPayload`
 * （#470 为同一件事抽出来的共用小工具）⇒ **不写第二份**。
 */

/** 弹窗里表单的值（与后端的字段**故意不同名** ⇒ 转换只发生在一处） */
export interface MeetingFormValues {
  /** 会议名称 */
  title?: string;
  /** 会议纪要（原始转写文本） */
  content?: string | null;
  /** 会议时长（分钟） */
  duration_minutes?: number | null;
  /** 会议时间（`YYYY-MM-DD HH:mm:ss`） */
  meeting_time?: string | null;
  /** 参会人 **id 列表**（表单里是数组 ⇒ 提交时转成对象） */
  attendee_ids?: number[] | null;
  /** 状态（字典 `module_pm_meeting_status` 的线上码） */
  status_code?: string | null;
}

/** 转换时的上下文 */
export interface MeetingPayloadContext {
  /** 所属项目（页签是项目级的 ⇒ 表单改不了它） */
  projectId: number;
  /** 参会人 **id → 名字**（只给「这次选出来的」那些 id 用） */
  attendeeNames?: Record<number, string> | null;
}

/**
 * 表单值 → 后端载荷。
 *
 * ⚠️ **载荷里不会有** `audio_url` / `transcript_url` / `ai_summary` /
 *    `ai_action_items` —— 本仓**没有对应能力**（没有上传通道、AI 线已删）
 *    ⇒ 显示空位只会让人以为坏了 ⇒ 连**发**都不发。
 */
export function toMeetingPayload(
  values: MeetingFormValues,
  context: MeetingPayloadContext,
): MeetingCreateParams {
  const ids = (values.attendee_ids ?? []).filter(
    (id): id is number => typeof id === 'number' && Number.isFinite(id),
  );

  /* 名字表只留**这次选出来的**那些 id ⇒ 不会把历史残留的名字带上去 */
  const names: Record<number, string> = {};
  for (const id of ids) {
    const name = context.attendeeNames?.[id];
    if (name) names[id] = name;
  }

  return {
    project_id: context.projectId,
    title: (values.title ?? '').trim(),
    content: values.content?.trim() ? values.content : null,
    duration_minutes: values.duration_minutes ?? null,
    meeting_time: values.meeting_time ?? null,
    // ⛔ 必须是**对象**（数组会被后端 422）—— 复用 #470 的共用工具
    attendees: toMentionsPayload(ids, names),
    status_code: values.status_code ?? '',
  };
}

/** 会议记录里「参会人」的可读文本（名字优先 ⇒ 没有名字就退回 id） */
export function attendeeText(
  attendees: MeetingOut['attendees'],
): string {
  const names = extractNames(attendees);
  if (names.length > 0) return names.join('、');
  const ids = extractIds(attendees);
  if (ids.length > 0) return ids.join('、');
  return '-';
}

/**
 * 从后端返回的 `attendees` 里解出参会人 **id 列表**。
 *
 * ⚠️ **复用** `mentionShape.extractMentionedUserIds`（#470 抽出来的共用小工具）
 * —— `attendees` 与 `mentions` 是**同一个形状** ⇒ **不写第二份**。
 */
export function extractIds(attendees: MeetingOut['attendees']): number[] {
  return extractMentionedUserIds(attendees);
}

/**
 * 从后端返回的 `attendees` 里解出参会人 **名字**（按 id 的顺序）。
 *
 * ⚠️ 同上 ⇒ **复用** `mentionShape.extractMentionedUserNames`。
 */
export function extractNames(attendees: MeetingOut['attendees']): string[] {
  return extractMentionedUserNames(attendees);
}

/**
 * 后端返回的 `attendees` → **id → 名字**的表（编辑时回填下拉用）。
 *
 * ⚠️ 没有名字的 id **不进表**（下拉自己会去 listUsers 里找标签）。
 */
export function attendeeNameMap(
  attendees: MeetingOut['attendees'],
): Record<number, string> {
  const ids = extractIds(attendees);
  const names = extractNames(attendees);
  const map: Record<number, string> = {};
  ids.forEach((id, index) => {
    const name = names[index];
    if (name) map[id] = name;
  });
  return map;
}
