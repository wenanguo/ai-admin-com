import { Progress, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type React from 'react';
import {
  HEALTH_LEVEL_LABELS,
  type HealthLevel,
} from '@/components/pm/progress/health';
import type { DashboardProjectRow } from './dashboardData';

/**
 * **项目进度概览表**（issue #490）。
 *
 * ## 每一行 = 一个项目
 *
 * 进度条 · 健康度（绿 / 黄 / 红）· 最近里程碑 · 剩余估时 ⇒ 点行进项目详情
 * （`/pm/project/:id`）。
 *
 * ## 口径（**表头一处说明** ⇒ 与 KPI 卡的口径分开写清）
 *
 * - **进度条** = 该项目 `done` 任务数 / 该项目任务总数 ⇒ **按 project_id 的口径**
 *   （⚠️ 与工作台 KPI 卡的**全局口径**不同 ⇒ 两处分别写明）；
 * - **健康度** = 上面那套三档规则（见 `health.ts`）；
 * - **剩余估时** = 该项目**未完成**任务的 `estimate_hours` 之和 ⇒ **当前值**
 *   ⇒ ⛔ **不是燃尽图**（燃尽要后端每日快照，本单不做）。
 */
export interface ProjectProgressTableProps {
  rows: DashboardProjectRow[];
  /** 点行 ⇒ 进项目详情 */
  onOpenProject(id: number): void;
  loading?: boolean;
  /** 取数失败 ⇒ 表体显示「—」 */
  failed?: boolean;
}

/** 表头的口径说明（一处 ⇒ 不散落在各列里） */
export const PROJECT_TABLE_CALIBRATION =
  '进度条 = 该项目 done 任务数 / 该项目任务总数（按 project_id 的口径）· 健康度见上方分档规则 · 最近里程碑 = 最近的未完成里程碑 · 剩余估时 = 未完成任务的 estimate_hours 之和（当前值，非燃尽）';

/** 三档健康度的标签颜色 */
const HEALTH_COLORS: Record<HealthLevel, string> = {
  red: 'red',
  yellow: 'gold',
  green: 'green',
};

export function ProjectProgressTable({
  rows,
  onOpenProject,
  loading,
  failed,
}: ProjectProgressTableProps): React.ReactElement {
  const columns: ColumnsType<DashboardProjectRow> = [
    {
      title: '项目',
      dataIndex: 'name',
      key: 'name',
      render: (_, row) => (
        <a
          data-testid={`pm-dashboard-project-${row.id}`}
          onClick={() => onOpenProject(row.id)}
        >
          {row.name}
          {row.code ? (
            <span style={{ color: 'rgba(0,0,0,0.45)', marginLeft: 8 }}>
              {row.code}
            </span>
          ) : null}
        </a>
      ),
    },
    {
      title: '进度',
      dataIndex: 'progress',
      key: 'progress',
      width: 180,
      render: (_, row) =>
        row.progress == null ? (
          <span data-testid={`pm-dashboard-progress-${row.id}`}>—</span>
        ) : (
          <Progress
            percent={row.progress}
            size="small"
            data-testid={`pm-dashboard-progress-${row.id}`}
          />
        ),
    },
    {
      title: '健康度',
      dataIndex: 'health',
      key: 'health',
      width: 160,
      render: (_, row) =>
        row.health === 'unknown' ? (
          <span data-testid={`pm-dashboard-health-tag-${row.id}`}>—</span>
        ) : (
          <span data-testid={`pm-dashboard-health-tag-${row.id}`}>
            <Tag color={HEALTH_COLORS[row.health]}>
              {HEALTH_LEVEL_LABELS[row.health]}
            </Tag>
            {row.noSchedule ? (
              <span style={{ color: 'rgba(0,0,0,0.45)', marginLeft: 4 }}>
                无排期
              </span>
            ) : (
              <span style={{ color: 'rgba(0,0,0,0.45)', marginLeft: 4 }}>
                {(row.delayRate * 100).toFixed(1)}%
              </span>
            )}
          </span>
        ),
    },
    {
      title: '最近里程碑',
      dataIndex: 'latestMilestoneName',
      key: 'latestMilestone',
      render: (_, row) =>
        row.latestMilestoneName ? (
          <span data-testid={`pm-dashboard-milestone-${row.id}`}>
            {row.latestMilestoneName}
            {row.latestMilestoneDue ? (
              <span style={{ color: 'rgba(0,0,0,0.45)', marginLeft: 8 }}>
                {row.latestMilestoneDue}
              </span>
            ) : null}
          </span>
        ) : (
          <span data-testid={`pm-dashboard-milestone-${row.id}`}>—</span>
        ),
    },
    {
      title: '剩余估时',
      dataIndex: 'remainingHours',
      key: 'remainingHours',
      width: 120,
      render: (_, row) =>
        row.remainingHours == null ? (
          <span data-testid={`pm-dashboard-remaining-${row.id}`}>—</span>
        ) : (
          <span data-testid={`pm-dashboard-remaining-${row.id}`}>
            {row.remainingHours} 小时
          </span>
        ),
    },
  ];

  return (
    <div data-testid="pm-dashboard-project-table">
      {/* 表头的口径说明（一处）*/}
      <div
        data-testid="pm-dashboard-table-calibration"
        style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)', marginBottom: 8 }}
      >
        {PROJECT_TABLE_CALIBRATION}
      </div>
      <Table<DashboardProjectRow>
        rowKey="id"
        columns={columns}
        dataSource={failed ? [] : rows}
        loading={loading}
        size="small"
        pagination={false}
        locale={{ emptyText: failed ? '—' : '暂无活跃项目' }}
        onRow={(row) => ({
          onClick: () => onOpenProject(row.id),
          style: { cursor: 'pointer' },
        })}
      />
    </div>
  );
}

export default ProjectProgressTable;
