import type { ProColumns } from '@ant-design/pro-components';
import { DictTag } from '@/components/pm/DictTag';
import type { MeetingOut } from '@/services/api/pm/meeting';
import { attendeeText } from './meetingPayload';

/**
 * **会议记录**的列定义（issue #471）。
 *
 * 每行显示：**会议名称 / 会议时间 / 时长 / 参会人 / 状态**
 * （issue #471 的验收标准）。
 *
 * ⚠️ **不显示** `audio_url` / `transcript_url` / `ai_summary` /
 *    `ai_action_items` —— 本仓没有对应能力 ⇒ 显示空位只会让人以为坏了。
 */

/** 会议记录的列定义 */
export function meetingColumns(): ProColumns<MeetingOut>[] {
  return [
    {
      title: '会议名称',
      dataIndex: 'title',
      width: 220,
      search: false,
    },
    {
      title: '会议时间',
      dataIndex: 'meeting_time',
      width: 180,
      search: false,
      render: (_, record) => record.meeting_time ?? '-',
    },
    {
      title: '会议时长',
      dataIndex: 'duration_minutes',
      width: 110,
      search: false,
      render: (_, record) =>
        record.duration_minutes == null ? '-' : `${record.duration_minutes} 分钟`,
    },
    {
      title: '参会人',
      dataIndex: 'attendees',
      width: 200,
      search: false,
      render: (_, record) => attendeeText(record.attendees),
    },
    {
      title: '状态',
      dataIndex: 'status_code',
      width: 120,
      search: false,
      render: (_, record) => (
        <DictTag dictType="module_pm_meeting_status" value={record.status_code} />
      ),
    },
  ];
}
