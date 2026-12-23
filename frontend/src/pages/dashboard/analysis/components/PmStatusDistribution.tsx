import { Pie } from '@ant-design/plots';
import { Card, Tag, Typography } from 'antd';
import type {
  DashboardStatusCount,
  DashboardSnapshot,
} from '@/components/pm/dashboard/dashboardData';
import { useDictOptions } from '@/components/pm/useDictOptions';

/**
 * **任务状态分布**（issue #539 ⇒ home 页）。
 *
 * ## 它替换了什么
 *
 * 原 home 页这里是「成交占比饼图」（eCommerce mock）⇒ ⇒ 现在是 **PM 的任务状态分布**
 * ⇒ ⇒ 数据来自 `#490` 的 `loadDashboardSnapshot()`（`taskStatusCounts`）
 * ⇒ ⇒ **不编数字**。
 *
 * ## 口径
 *
 * - 分子分母都是**已取到的任务行**（最多 1000 条 ⇒ 超了页面顶部会提示截断）
 *   ⇒ ⇒ 与 KPI 卡「任务完成率」（取 `total` 的精确口径）**不是同一个口径**
 *   ⇒ ⇒ 界面上写明（下面那行小字）；
 * - 状态文案走**字典**（`module_pm_task_status`）⇒ 字典查不到 ⇒ 显示原始码。
 */

const { Text } = Typography;

/** 分布图的 props */
export interface PmStatusDistributionProps {
  /** 状态分布（`code` + `count`） */
  counts: DashboardStatusCount[];
  /** 加载中 */
  loading?: boolean;
  /** 取数失败 ⇒ 整块显示「—」 */
  failed?: boolean;
}

export function PmStatusDistribution({
  counts,
  loading,
  failed,
}: PmStatusDistributionProps) {
  const { options } = useDictOptions('module_pm_task_status');

  /** 状态码 ⇒ 显示文案（字典优先 ⇒ 查不到显示原始码） */
  const labelOf = (code: string) =>
    options.find((option) => option.value === code)?.label ?? code;

  const data = counts.map((item) => ({
    x: labelOf(item.code),
    y: item.count,
  }));

  return (
    <Card
      loading={loading}
      variant="borderless"
      title="任务状态分布"
      style={{ height: '100%' }}
      data-testid="pm-home-task-status"
    >
      {failed ? (
        <div data-testid="pm-home-task-status-failed">—</div>
      ) : (
        <>
          <Text type="secondary">按状态统计的任务数</Text>
          <Pie
            height={260}
            radius={0.8}
            innerRadius={0.5}
            angleField="y"
            colorField="x"
            data={data}
            legend={false}
            label={{
              position: 'spider',
              text: (item: { x: string; y: number }) => `${item.x}: ${item.y}`,
            }}
          />
          {/* 文字版（可读 + 可测）*/}
          <div style={{ marginTop: 8 }}>
            {data.map((item) => (
              <Tag key={item.x} style={{ marginBottom: 4 }}>
                {item.x} {item.y}
              </Tag>
            ))}
          </div>
          <div
            style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
            data-testid="pm-home-task-status-caliber"
          >
            口径：已取到的任务行按状态分组（最多 1000 条）· 与「任务完成率」卡的
            精确 total 口径不同
          </div>
        </>
      )}
    </Card>
  );
}

/** 从快照里取任务状态分布（`null` 快照 ⇒ 空数组） */
export function taskStatusCountsOf(
  snapshot: DashboardSnapshot | null,
): DashboardStatusCount[] {
  return snapshot?.taskStatusCounts ?? [];
}

export default PmStatusDistribution;
