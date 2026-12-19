import type { DescriptionsProps } from 'antd';
import type React from 'react';
import { DetailDrawer } from '@/components/pm/DetailDrawer';
import { DictTag } from '@/components/pm/DictTag';
import { renderJsonTags } from '@/components/pm/JsonTags';
import type { ProjectOut } from '@/services/api/pm/project';
import { getProjectDetail } from '@/services/api/pm/project';

/**
 * **项目详情抽屉（只读）** —— issue #433。
 *
 * ## 口径照抄 `../task/TaskDetailDrawer.tsx`
 *
 * - **只读**（可编辑控件数 = 0）· 数据来自**列表行**（打开时不请求 detail 接口）
 *   · 「刷新」按钮**按 `module_pm_project:pm_project:detail` 门控**
 *   （**没权限 ⇒ 按钮整个不渲染**）· 点它**只更新抽屉**、不刷新列表。
 *
 * ⚠️ 项目**已有详情页**（`/pm/project/:id`）—— 本抽屉是**列表页的入口**
 *    （不改那个详情页）。
 *
 * ## 字段
 *
 * 沿用 `ProjectOut` 的字段（**不新增展示列**）——
 * 名称 / 编码 / 状态 / 优先级 / 负责人 / 可见性 / 计划区间 / 标签 / 描述。
 */

/**
 * 「刷新」按钮要的权限码。
 *
 * ⚠️ **不是新造的码** —— 后端 detail 接口要的就是它
 *    （AiAdmin 后端 `app/plugin/module_pm_project/pm_project/controller.py`：
 *    `AuthPermission(["module_pm_project:pm_project:detail"])`）。
 */
export const PROJECT_DETAIL_PERMISSION = 'module_pm_project:pm_project:detail';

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

/** 项目详情抽屉的 props */
export interface ProjectDetailDrawerProps {
  /** 抽屉是否打开 */
  open: boolean;
  /** 抽屉里的数据（**列表行** ⇒ 打开时不请求详情接口） */
  record?: ProjectOut;
  /** 关抽屉 */
  onClose: () => void;
}

/**
 * 项目详情抽屉（只读）。
 *
 * @param props `record` 是**列表行**（打开时不请求详情接口）
 */
export function ProjectDetailDrawer({
  open,
  record,
  onClose,
}: ProjectDetailDrawerProps): React.ReactElement {
  return (
    <DetailDrawer<ProjectOut>
      open={open}
      title="项目详情"
      record={record}
      onClose={onClose}
      detailPermission={PROJECT_DETAIL_PERMISSION}
      refresh={async (id) => (await getProjectDetail(id)).data ?? undefined}
      testIdPrefix="project-detail"
      entityName="项目"
      buildItems={(row): DescriptionsProps['items'] => [
        { key: 'name', label: '项目名称', children: text(row?.name) },
        { key: 'code', label: '项目编码', children: text(row?.code) },
        {
          key: 'status',
          label: '状态',
          children: dictOrDash('module_pm_project_status', row?.status_code),
        },
        {
          key: 'priority',
          label: '优先级',
          children: dictOrDash('module_pm_priority', row?.priority_code),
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
          key: 'visibility',
          label: '可见性',
          children: dictOrDash('module_pm_visibility', row?.visibility_code),
        },
        {
          key: 'plan',
          label: '计划区间',
          children: dateRange(row?.start_date, row?.due_date),
        },
        {
          key: 'tags',
          label: '标签',
          children: renderJsonTags(row?.tags),
        },
        {
          key: 'description',
          label: '项目描述',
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

export default ProjectDetailDrawer;
