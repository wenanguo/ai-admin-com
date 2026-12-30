import { Descriptions, Drawer } from 'antd';
import type { DescriptionsProps } from 'antd';
import type React from 'react';
import { DictTag } from '@/components/pm/DictTag';
import type { MeetingOut } from '@/services/api/pm/meeting';
import { attendeeText } from './meetingPayload';
import { SanitizedHtml } from './SanitizedHtml';

/**
 * **会议记录的只读详情抽屉**（issue #471）。
 *
 * ## 为什么是**自己写的**（不用 `components/pm/DetailDrawer.tsx`）
 *
 * 那个公共骨架带一个「刷新」按钮 ⇒ 需要 **detail 接口**
 * （`GET /pm_meeting/pm_meeting/detail/{id}`）
 * ⇒ 本单**不做**独立列表页、也不接 detail 接口
 * ⇒ ⇒ 这里用最简单的 antd `Drawer`（**只读**，一个可编辑控件都没有）。
 *
 * ## ⚠️ **不显示**（issue 的硬要求）
 *
 * `audio_url`（录音）/ `transcript_url`（转写）/ `ai_summary`（AI 总结）/
 * `ai_action_items`（AI 行动项）—— 本仓**没有对应能力**
 * ⇒ 显示空位只会让人以为坏了 ⇒ ⇒ **一个都不渲染**。
 */

/** 空值占位 */
const DASH = '-';

/** 空值 → 占位符 */
function text(value?: string | number | null): string {
  if (value == null) return DASH;
  const str = String(value);
  return str === '' ? DASH : str;
}

/** 会议记录详情抽屉的 props */
export interface MeetingDetailDrawerProps {
  /** 抽屉是否打开 */
  open: boolean;
  /** 抽屉里的数据（**列表行** ⇒ 打开时不请求详情接口） */
  record?: MeetingOut;
  /** 关抽屉 */
  onClose: () => void;
}

/**
 * 会议记录详情抽屉（只读）。
 *
 * @param props `record` 是**列表行**（打开时不请求详情接口）
 */
export function MeetingDetailDrawer({
  open,
  record,
  onClose,
}: MeetingDetailDrawerProps): React.ReactElement {
  const items: DescriptionsProps['items'] = [
    { key: 'title', label: '会议名称', children: text(record?.title) },
    {
      key: 'meeting_time',
      label: '会议时间',
      children: text(record?.meeting_time),
    },
    {
      key: 'duration',
      label: '会议时长',
      children:
        record?.duration_minutes == null
          ? DASH
          : `${record.duration_minutes} 分钟`,
    },
    {
      key: 'attendees',
      label: '参会人',
      children: attendeeText(record?.attendees),
    },
    {
      key: 'status',
      label: '状态',
      children:
        record?.status_code == null || record.status_code === '' ? (
          DASH
        ) : (
          <DictTag dictType="module_pm_meeting_status" value={record.status_code} />
        ),
    },
    {
      key: 'content',
      label: '会议纪要',
      /*
        ⭐ issue #675：纪要现在是 **HTML**（富文本编辑器出来的）⇒
        ⇒ **必须走净化后的渲染组件**（`SanitizedHtml` ⇒ DOMPurify）
        ⇒ ⛔ **不许**直接 `dangerouslySetInnerHTML` 渲染未净化内容。
      */
      children: record?.content ? (
        <SanitizedHtml
          html={record.content}
          data-testid="meeting-detail-content"
        />
      ) : (
        DASH
      ),
    },
  ];

  return (
    <Drawer
      title="会议记录详情"
      open={open}
      onClose={onClose}
      // ⚠️ antd 6 里 `width` 已废弃 ⇒ 用 `size`（6.2.0 起支持数字/字符串）
      size={560}
      destroyOnHidden
      /*
        ⛔ **issue #591**：**会议评论入口去掉了**（评论只留 任务 / 里程碑 / 风险 三维）
        ⇒ ⇒ 这里**不再有** `extra` 里的 `CommentEntry` 按钮。
        ⚠️ 后端**已有的会议评论数据不动**（本仓纯前端 ⇒ 只是不再有入口）。
      */
    >
      <div data-testid="meeting-detail-drawer">
        <Descriptions size="small" column={1} items={items} />
      </div>
    </Drawer>
  );
}

export default MeetingDetailDrawer;
