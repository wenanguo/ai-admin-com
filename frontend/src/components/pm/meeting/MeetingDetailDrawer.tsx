import { Descriptions, Drawer } from 'antd';
import type { DescriptionsProps } from 'antd';
import type React from 'react';
import { DictTag } from '@/components/pm/DictTag';
import { CommentEntry } from '@/components/pm/comment/CommentEntry';
import type { MeetingOut } from '@/services/api/pm/meeting';
import { attendeeText } from './meetingPayload';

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
      children: record?.content ? (
        <div style={{ whiteSpace: 'pre-wrap' }}>{record.content}</div>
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
        **「评论」入口**（issue #493）—— 评论扩到 5 类目标（会议是其中一类）。

        ⚠️ 抽屉**依然是只读的**（这里只是一个入口按钮，不是可编辑控件）。
        ⚠️ 权限门控在 `CommentEntry` 里（没有 `…:query` ⇒ 按钮整个不渲染）。
      */
      extra={
        <CommentEntry
          targetTypeCode="meeting"
          targetId={record?.id}
          title={record?.title ? `评论 · ${record.title}` : '评论'}
          testId="meeting-comment-entry"
          panelTestIdPrefix="meeting"
        />
      }
    >
      <div data-testid="meeting-detail-drawer">
        <Descriptions size="small" column={1} items={items} />
      </div>
    </Drawer>
  );
}

export default MeetingDetailDrawer;
