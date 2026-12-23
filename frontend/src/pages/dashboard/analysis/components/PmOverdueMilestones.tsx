import { Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { DashboardOverdueMilestone } from '@/components/pm/dashboard/dashboardData';

/**
 * **近期逾期里程碑清单**（issue #539 ⇒ home 页）。
 *
 * ## 它替换了什么
 *
 * 原 home 页这里是「离线数据」表（eCommerce mock ⇒ **PM 没有「离线」概念**）
 * ⇒ ⇒ 换成 **PM 真正关心的**「逾期里程碑」清单。
 *
 * ## 口径
 *
 * - 「逾期」= **到期未完成**（`due_date ≤ 今天` 且 `status ≠ done`）
 *   ⇒ ⇒ **宽限 0 的那个集合** ⇒ ⇒ 与延期率的分子**同源**
 *   （判据直接用 `components/pm/progress/health.ts` 的纯函数 ⇒ **不是第二份算法**）；
 * - 排序：**逾期天数倒序**（最该看的在前）。
 */

/** 表的 props */
export interface PmOverdueMilestonesProps {
  /** 逾期里程碑（已按逾期天数倒序） */
  items: DashboardOverdueMilestone[];
  /** 点项目名 ⇒ 进项目详情 */
  onOpenProject(id: number): void;
  /** 加载中 */
  loading?: boolean;
  /** 取数失败 ⇒ 表体显示「—」 */
  failed?: boolean;
}

/** 逾期天数的标签色（越久越红） */
function overdueColor(days: number): string {
  if (days > 14) return 'red';
  if (days > 3) return 'orange';
  return 'gold';
}

export function PmOverdueMilestones({
  items,
  onOpenProject,
  loading,
  failed,
}: PmOverdueMilestonesProps) {
  const columns: ColumnsType<DashboardOverdueMilestone> = [
    {
      title: '项目',
      dataIndex: 'projectName',
      key: 'project',
      render: (_, row) => (
        <a
          data-testid={`pm-home-overdue-project-${row.projectId}`}
          onClick={() => onOpenProject(row.projectId)}
        >
          {row.projectName}
        </a>
      ),
    },
    {
      title: '里程碑',
      dataIndex: 'milestoneName',
      key: 'milestone',
    },
    {
      title: '计划截止日',
      dataIndex: 'dueDate',
      key: 'dueDate',
      width: 140,
    },
    {
      title: '逾期天数',
      dataIndex: 'overdueDays',
      key: 'overdueDays',
      width: 120,
      render: (value: number) => (
        <Tag color={overdueColor(value)}>
          {value} 天
        </Tag>
      ),
    },
  ];

  return (
    <div data-testid="pm-home-overdue-milestones">
      <div
        style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)', marginBottom: 8 }}
        data-testid="pm-home-overdue-caliber"
      >
        口径：到期未完成的里程碑（截止日 ≤ 今天 且 状态 ≠ done）· 逾期天数倒序
      </div>
      <Table<DashboardOverdueMilestone>
        rowKey={(row) => `${row.projectId}-${row.milestoneName}-${row.dueDate}`}
        columns={columns}
        dataSource={failed ? [] : items}
        loading={loading}
        size="small"
        pagination={{ pageSize: 5, style: { marginBottom: 0 } }}
        locale={{ emptyText: failed ? '—' : '没有逾期里程碑' }}
      />
    </div>
  );
}

export default PmOverdueMilestones;
