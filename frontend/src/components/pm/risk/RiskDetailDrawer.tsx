import { Tag } from 'antd';
import type { DescriptionsProps } from 'antd';
import type React from 'react';
import { DetailDrawer } from '@/components/pm/DetailDrawer';
import { DictTag } from '@/components/pm/DictTag';
import { CommentEntry } from '@/components/pm/comment/CommentEntry';
import {
  RISK_LEVEL_COLOR,
  riskLevel,
  riskLevelLabel,
} from '@/components/pm/riskLevel';
import type { RiskOut } from '@/services/api/pm/risk';
import { getRiskDetail } from '@/services/api/pm/risk';

/**
 * **风险详情抽屉（只读）** —— issue #433。
 *
 * ## 口径照抄 `../task/TaskDetailDrawer.tsx`
 *
 * - **只读**（可编辑控件数 = 0）· 数据来自**列表行**（打开时不请求 detail 接口）
 *   · 「刷新」按钮**按 `module_pm_risk:pm_risk:detail` 门控**
 *   （**没权限 ⇒ 按钮整个不渲染**）· 点它**只更新抽屉**、不刷新列表。
 *
 * ## 字段
 *
 * 沿用 `RiskOut` 的字段（**不新增展示列**）——
 * 标题 / 所属项目 / 分类 / 概率 / 影响 / 分数 / 等级 / 状态 / 负责人 /
 * 缓解措施 / 应急计划 / 缓解措施截止 / 升级触发时间 / 创建方式 / 描述。
 */

/**
 * 「刷新」按钮要的权限码。
 *
 * ⚠️ **不是新造的码** —— 后端 detail 接口要的就是它
 *    （AiAdmin 后端 `app/plugin/module_pm_risk/pm_risk/controller.py`：
 *    `AuthPermission(["module_pm_risk:pm_risk:detail"])`）。
 */
export const RISK_DETAIL_PERMISSION = 'module_pm_risk:pm_risk:detail';

/** 空值占位（与列表列一个口径） */
const DASH = '-';

/** 空值 → 占位符 */
function text(value?: string | number | null): string {
  if (value == null) return DASH;
  const str = String(value);
  return str === '' ? DASH : str;
}

/** 字典标签（空值 → 占位符；非空走 `DictTag` ⇒ 颜色跟字典配置走） */
function dictOrDash(
  dictType: string,
  value?: string | null,
): React.ReactNode {
  if (value == null || value === '') return DASH;
  return <DictTag dictType={dictType} value={value} />;
}

/** 风险详情抽屉的 props */
export interface RiskDetailDrawerProps {
  /** 抽屉是否打开 */
  open: boolean;
  /** 抽屉里的数据（**列表行** ⇒ 打开时不请求详情接口） */
  record?: RiskOut;
  /** 关抽屉 */
  onClose: () => void;
  /**
   * 项目 id → 项目名（**侧载**映射；风险的响应里没有 `project_by`）。
   *
   * ⚠️ 侧载有上限（后端 page_size 最大 100）⇒ 查不到名字时退成 `#id`。
   */
  projectNames?: Map<number, string>;
}

/**
 * 查名字（侧载映射里查得到就用名字，查不到就退成 `#id`）。
 */
function lookupName(
  names: Map<number, string> | undefined,
  id?: number | null,
): string {
  if (id == null) return DASH;
  return names?.get(id) ?? `#${id}`;
}

/**
 * 风险详情抽屉（只读）。
 *
 * @param props `record` 是**列表行**（打开时不请求详情接口）
 */
export function RiskDetailDrawer({
  open,
  record,
  onClose,
  projectNames,
}: RiskDetailDrawerProps): React.ReactElement {
  return (
    <DetailDrawer<RiskOut>
      open={open}
      title="风险详情"
      record={record}
      onClose={onClose}
      detailPermission={RISK_DETAIL_PERMISSION}
      refresh={async (id) => (await getRiskDetail(id)).data ?? undefined}
      testIdPrefix="risk-detail"
      entityName="风险"
      /*
        **「评论」入口**（issue #493）—— 评论扩到 5 类目标。

        ⚠️ 抽屉**依然是只读的**（这里只是一个入口按钮，不是可编辑控件）
          ⇒ 「输入框数为 0」那条断言一个字没变。
        ⚠️ 权限门控在 `CommentEntry` 里（没有 `…:query` ⇒ 按钮整个不渲染）。
      */
      extra={
        <CommentEntry
          targetTypeCode="risk"
          targetId={record?.id}
          title={record?.title ? `评论 · ${record.title}` : '评论'}
          testId="risk-comment-entry"
          panelTestIdPrefix="risk"
        />
      }
      buildItems={(row): DescriptionsProps['items'] => [
        { key: 'title', label: '风险标题', children: text(row?.title) },
        {
          key: 'project',
          label: '所属项目',
          children: lookupName(projectNames, row?.project_id),
        },
        {
          key: 'category',
          label: '分类',
          children: dictOrDash('module_pm_risk_category', row?.category_code),
        },
        {
          key: 'probability',
          label: '概率',
          children: text(row?.probability),
        },
        {
          key: 'impact',
          label: '影响',
          children: text(row?.impact),
        },
        {
          key: 'score',
          label: '分数',
          children: text(row?.score),
        },
        {
          key: 'level',
          label: '等级',
          children:
            row?.score == null ? (
              DASH
            ) : (
              <Tag color={RISK_LEVEL_COLOR[riskLevel(row.score)]}>
                {riskLevelLabel(riskLevel(row.score))}
              </Tag>
            ),
        },
        {
          key: 'status',
          label: '状态',
          children: dictOrDash('module_pm_risk_status', row?.status_code),
        },
        {
          key: 'owner',
          label: '负责人',
          children: row?.owner_by?.name
            ? text(row.owner_by.name)
            : row?.owner_id == null
              ? DASH
              : `#${row.owner_id}`,
        },
        {
          key: 'mitigation',
          label: '缓解措施',
          children: row?.mitigation_plan ? (
            <div style={{ whiteSpace: 'pre-wrap' }}>{row.mitigation_plan}</div>
          ) : (
            DASH
          ),
        },
        {
          key: 'contingency',
          label: '应急计划',
          children: row?.contingency_plan ? (
            <div style={{ whiteSpace: 'pre-wrap' }}>{row.contingency_plan}</div>
          ) : (
            DASH
          ),
        },
        {
          key: 'due',
          label: '缓解措施截止',
          children: text(row?.due_date),
        },
        {
          key: 'trigger',
          label: '升级触发时间',
          children: text(row?.trigger_date),
        },
        {
          key: 'createdVia',
          label: '创建方式',
          children: text(row?.created_via_code),
        },
        {
          key: 'description',
          label: '风险描述',
          children: row?.description ? (
            <div style={{ whiteSpace: 'pre-wrap' }}>{row.description}</div>
          ) : (
            DASH
          ),
        },
      ]}
    />
  );
}

export default RiskDetailDrawer;
