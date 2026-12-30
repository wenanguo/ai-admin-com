import {
  extractMentionedUserIds,
  extractMentionedUserNames,
} from '@/services/api/pm/mentionShape';
import type {
  MeetingCreateParams,
  MeetingOut,
} from '@/services/api/pm/meeting';

/**
 * **会议记录表单 → 后端载荷**的转换（issue #471 · **#675 改参会人形状**）。
 *
 * ## 参会人的形状（issue #675）
 *
 * 人 2026-12-29 拍板：「参考人使用标签的方式，**不需要绑定具体系统的成员**」
 * ⇒ ⇒ 参会人变成**自由文本标签** ⇒ 载荷是 **`{"names": ["张三", "李四"]}`**
 * ⇒ ⇒ **不再调 `listUsers`**（不绑系统成员 ⇒ 没有 id）。
 *
 * ⚠️ **老数据必须兼容**：库里已有的是 **`{"user_ids": [...], "user_names": {...}}`**
 * ⇒ ⇒ `extractNames` **两种形状都认**（新形状优先，老形状退回 id→名字表）
 * ⇒ ⇒ 列表 / 详情照旧显示名字，编辑时也能回填。
 *
 * ## 为什么单独一个文件
 *
 * 「参会人」这一项有一个**类型陷阱**（与 #470 的 `mentions` 同一个坑）：
 * 后端 `ModulePmMeetingCreateSchema.attendees` 的声明类型是
 * **`dict[str, Any] | None`** ⇒ ⛔ **发数组会被 pydantic 拒（422）**
 * ⇒ ⇒ 必须发**对象**。
 */

/** 弹窗里表单的值（与后端的字段**故意不同名** ⇒ 转换只发生在一处） */
export interface MeetingFormValues {
  /** 会议名称 */
  title?: string;
  /** 会议纪要（**HTML** · 富文本编辑器出来的 · issue #675） */
  content?: string | null;
  /** 会议时长（分钟） */
  duration_minutes?: number | null;
  /** 会议时间（`YYYY-MM-DD HH:mm:ss`） */
  meeting_time?: string | null;
  /**
   * 参会人 **名字列表**（issue #675：标签式自由输入 ⇒ 没有 id 了）。
   *
   * ⚠️ 提交前会 **trim + 去重 + 去空**（照 #607 的标签字段那套写法）。
   */
  attendee_names?: string[] | null;
  /** 状态（字典 `module_pm_meeting_status` 的线上码） */
  status_code?: string | null;
}

/** 转换时的上下文 */
export interface MeetingPayloadContext {
  /** 所属项目（页签是项目级的 ⇒ 表单改不了它） */
  projectId: number;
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
  // ⭐ issue #675：参会人是**自由文本标签** ⇒ trim + 去重 + 去空
  const names = normalizeNames(values.attendee_names);

  return {
    project_id: context.projectId,
    title: (values.title ?? '').trim(),
    content: values.content?.trim() ? values.content : null,
    duration_minutes: values.duration_minutes ?? null,
    meeting_time: values.meeting_time ?? null,
    // ⛔ 必须是**对象**（数组会被后端 422）⇒ 新形状是 `{"names": [...]}`
    attendees: { names },
    status_code: values.status_code ?? '',
  };
}

/**
 * 参会人名字列表的**归一化**（issue #675）：trim · 去空 · 去重（**保持顺序**）。
 *
 * ⚠️ 与 #607 的标签字段**同一口径**（那边是 `parseTagList`）⇒ 不写第二份口径。
 */
export function normalizeNames(names?: string[] | null): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names ?? []) {
    if (typeof raw !== 'string') continue;
    const name = raw.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    result.push(name);
  }
  return result;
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
 * 从后端返回的 `attendees` 里解出参会人 **名字**。
 *
 * ⭐ issue #675：**两种形状都认**——
 *
 * - **新形状** `{"names": ["张三", "李四"]}`（自由文本标签）；
 * - **老形状** `{"user_ids": [...], "user_names": {"1": "张三"}}`（库里已有）
 *   ⇒ 退回按 id 顺序取名字（复用 `mentionShape.extractMentionedUserNames`）。
 */
export function extractNames(attendees: MeetingOut['attendees']): string[] {
  if (attendees && typeof attendees === 'object' && !Array.isArray(attendees)) {
    const names = (attendees as Record<string, unknown>).names;
    if (Array.isArray(names)) {
      return normalizeNames(names.filter((n): n is string => typeof n === 'string'));
    }
  }
  // 老形状 ⇒ 复用 #470 的共用工具
  return extractMentionedUserNames(attendees);
}

/**
 * 后端返回的 `attendees` → **id → 名字**的表。
 *
 * ⚠️ **只给老形状用**（`{"user_ids": [...]}`）—— 新形状是自由文本标签，没有 id。
 * ⛔ issue #675：表单**不再**用它回填下拉（参会人不再绑定系统成员）。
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
