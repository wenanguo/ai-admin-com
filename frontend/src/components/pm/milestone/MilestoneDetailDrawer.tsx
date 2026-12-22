import type { DescriptionsProps } from 'antd';
import type React from 'react';
import { DetailDrawer } from '@/components/pm/DetailDrawer';
import { DictTag } from '@/components/pm/DictTag';
import { CommentEntry } from '@/components/pm/comment/CommentEntry';
import type { MilestoneOut } from '@/services/api/pm/milestone';
import { getMilestoneDetail } from '@/services/api/pm/milestone';

/**
 * **里程碑详情抽屉（只读）** —— issue #433。
 *
 * ## 口径照抄 `../task/TaskDetailDrawer.tsx`
 *
 * - **只读**（可编辑控件数 = 0）· 数据来自**列表行**（打开时不请求 detail 接口）
 *   · 「刷新」按钮**按 `module_pm_project:pm_milestone:detail` 门控**
 *   （**没权限 ⇒ 按钮整个不渲染**）· 点它**只更新抽屉**、不刷新列表。
 *
 * ## 字段
 *
 * 沿用 `MilestoneOut` 的字段（**不新增展示列**）——
 * 名称 / 所属项目 / 状态 / 进度 / 健康度 / 计划区间 / 实际区间 / 排序 /
 * 交付物 / 描述 / 创建时间。
 */

/**
 * 「刷新」按钮要的权限码。
 *
 * ⚠️ **不是新造的码** —— 后端 detail 接口要的就是它
 *    （AiAdmin 后端 `app/plugin/module_pm_project/pm_milestone/controller.py`：
 *    `AuthPermission(["module_pm_project:pm_milestone:detail"])`）。
 */
export const MILESTONE_DETAIL_PERMISSION =
  'module_pm_project:pm_milestone:detail';

/** 空值占位（与列表列一个口径） */
const DASH = '-';

/** 空值 → 占位符 */
function text(value?: string | number | null): string {
  if (value == null) return DASH;
  const str = String(value);
  return str === '' ? DASH : str;
}

/** 日期区间（缺一端就显示 `-`） */
function dateRange(start?: string | null, end?: string | null): string {
  return `${text(start)} ~ ${text(end)}`;
}

/** 字典标签（空值 → 占位符；非空走 `DictTag` ⇒ 颜色跟字典配置走） */
function dictOrDash(
  dictType: string,
  value?: string | null,
): React.ReactNode {
  if (value == null || value === '') return DASH;
  return <DictTag dictType={dictType} value={value} />;
}

/** 交付物（后端存的是 dict ⇒ 摊平成「键：值」的可读文本） */
function deliverablesText(raw?: Record<string, unknown> | null): string {
  if (!raw) return DASH;
  const entries = Object.entries(raw);
  if (entries.length === 0) return DASH;
  return entries.map(([key, value]) => `${key}：${String(value)}`).join('\n');
}

/** 里程碑详情抽屉的 props */
export interface MilestoneDetailDrawerProps {
  /** 抽屉是否打开 */
  open: boolean;
  /** 抽屉里的数据（**列表行** ⇒ 打开时不请求详情接口） */
  record?: MilestoneOut;
  /** 关抽屉 */
  onClose: () => void;
}

/**
 * 里程碑详情抽屉（只读）。
 *
 * @param props `record` 是**列表行**（打开时不请求详情接口）
 */
export function MilestoneDetailDrawer({
  open,
  record,
  onClose,
}: MilestoneDetailDrawerProps): React.ReactElement {
  return (
    <DetailDrawer<MilestoneOut>
      open={open}
      title="里程碑详情"
      record={record}
      onClose={onClose}
      detailPermission={MILESTONE_DETAIL_PERMISSION}
      refresh={async (id) => (await getMilestoneDetail(id)).data ?? undefined}
      testIdPrefix="milestone-detail"
      entityName="里程碑"
      /*
        **「评论」入口**（issue #493）—— 评论扩到 5 类目标。

        ⚠️ 抽屉**依然是只读的**（这里只是一个入口按钮，不是可编辑控件）
          ⇒ 「输入框数为 0」那条断言一个字没变。
        ⚠️ 权限门控在 `CommentEntry` 里（没有 `…:query` ⇒ 按钮整个不渲染）。
      */
      extra={
        <CommentEntry
          targetTypeCode="milestone"
          targetId={record?.id}
          title={record?.name ? `评论 · ${record.name}` : '评论'}
          testId="milestone-comment-entry"
          panelTestIdPrefix="milestone"
        />
      }
      buildItems={(row): DescriptionsProps['items'] => [
        { key: 'name', label: '里程碑名称', children: text(row?.name) },
        {
          key: 'project',
          label: '所属项目',
          children: text(row?.project_by?.name ?? row?.project_id),
        },
        {
          key: 'status',
          label: '状态',
          children: dictOrDash('module_pm_milestone_status', row?.status_code),
        },
        {
          key: 'progress',
          label: '进度',
          children: text(row?.progress),
        },
        {
          key: 'health',
          label: '健康度',
          children: text(row?.health_score),
        },
        {
          key: 'plan',
          label: '计划区间',
          children: dateRange(row?.start_date, row?.due_date),
        },
        {
          key: 'actual',
          label: '实际区间',
          children: dateRange(row?.actual_start_date, row?.actual_end_date),
        },
        {
          key: 'sort',
          label: '排序',
          children: text(row?.sort_order),
        },
        {
          key: 'deliverables',
          label: '交付物',
          children: (
            <div style={{ whiteSpace: 'pre-wrap' }}>
              {deliverablesText(row?.deliverables)}
            </div>
          ),
        },
        {
          key: 'description',
          label: '里程碑描述',
          children: row?.description ? (
            <div style={{ whiteSpace: 'pre-wrap' }}>{row.description}</div>
          ) : (
            DASH
          ),
        },
        {
          key: 'created',
          label: '创建时间',
          children: text(row?.created_time),
        },
      ]}
    />
  );
}

export default MilestoneDetailDrawer;
