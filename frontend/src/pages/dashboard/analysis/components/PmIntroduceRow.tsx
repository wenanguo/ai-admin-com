import { InfoCircleOutlined } from '@ant-design/icons';
import { Col, Progress, Row, Tooltip } from 'antd';
import type {
  DashboardSnapshot,
  DashboardStatusCount,
} from '@/components/pm/dashboard/dashboardData';
import { KPI_DEFINITIONS } from '@/components/pm/progress/health';
import ChartCard from './Charts/ChartCard';
import Field from './Charts/Field';

/**
 * **home 页顶部四张卡（PM 工作台形态）**（issue #539）。
 *
 * ## 形态
 *
 * ⭐ **照抄 home 页原来的形态**（`ChartCard` + `total` + `footer` + 内容区）
 * ⇒ ⇒ **不重新设计视觉** ⇒ ⇒ 只是把 eCommerce 的数字换成 PM 的。
 *
 * | 原（eCommerce mock） | 现在（PM 真数据） |
 * | -------------------- | ------------------ |
 * | 总销售额 | **活跃项目数** |
 * | 访问量 | **任务完成率** |
 * | 支付笔数 | **里程碑达成率** |
 * | 运营活动效果 | **红灯项目数** |
 *
 * ## 数据
 *
 * ⚠️ **全部来自 `#490` 的 `loadDashboardSnapshot()`**（`kpis` 四个指标）
 * ⇒ ⇒ **口径只有一处**（`components/pm/progress/health.ts`）⇒ ⇒ 本文件**不另算**。
 *
 * ## ⛔ 不许编同比
 *
 * 原版的「周同比 / 日同比」是 **eCommerce mock 数字** ⇒ ⇒ PM 侧**没有历史快照**
 * ⇒ ⇒ 拿不到就**不写** ⇒ ⇒ 内容区放**当前可算**的量（分项计数 / 进度条）。
 *
 * ## 取数失败
 *
 * `null` ⇒ 显示 **「—」**（**不显示 0** ⇒ 0 与「没数据」含义不同）。
 */

/** 顶部四张卡的栅格（与原 home 页一致） */
const topColResponsiveProps = {
  xs: 24,
  sm: 12,
  md: 12,
  lg: 12,
  xl: 6,
  style: {
    marginBottom: 24,
  },
};

/** 取某个状态码的个数（分布里没有 ⇒ 0） */
function countOf(
  counts: DashboardStatusCount[] | undefined,
  code: string,
): number {
  return counts?.find((item) => item.code === code)?.count ?? 0;
}

/** 比率 ⇒ 百分比（`42.9%`） */
function percent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

/** 无值时的占位（**不显示 0**） */
const DASH = '—';

/**
 * **口径说明的 tooltip**（文案来自 `KPI_DEFINITIONS` ⇒ 唯一出处）
 *
 * ⚠️ **放在模块作用域**（不进组件体内）：它不用任何 state ⇒ 放组件里每次渲染都会重建
 * ⇒ 会打断 memo 化的子组件（React Doctor 的 `prefer-module-scope-pure-function`）。
 */
function caliberTip(caliber: string) {
  return (
    <Tooltip title={caliber}>
      <InfoCircleOutlined />
    </Tooltip>
  );
}

export interface PmIntroduceRowProps {
  /** 工作台快照（`null` ⇒ 还没取到 / 取数失败） */
  snapshot: DashboardSnapshot | null;
  /** 加载中 */
  loading?: boolean;
}

const PmIntroduceRow = ({ snapshot, loading }: PmIntroduceRowProps) => {
  const kpis = snapshot?.kpis;

  // ① 活跃项目数（副文案：暂停 N 个 ⇒ `on_hold` 不算活跃，但要看得见）
  const activeProjects = kpis?.activeProjects ?? null;
  const onHoldProjects = kpis?.onHoldProjects ?? null;
  const planningCount = countOf(snapshot?.projectStatusCounts, 'planning');
  const activeCount = countOf(snapshot?.projectStatusCounts, 'active');

  // ② 任务完成率（全局口径）
  const taskCompletion = kpis?.taskCompletion ?? null;
  const taskTotal = taskCompletion?.total ?? 0;

  // ③ 里程碑达成率（活跃项目合计）
  const milestoneAchievement = kpis?.milestoneAchievement ?? null;
  const milestoneDue = milestoneAchievement?.due ?? 0;

  // ④ 红灯项目数
  const redProjects = kpis?.redProjects ?? null;

  return (
    <Row gutter={24} data-testid="pm-home-kpi-row">
      <Col {...topColResponsiveProps}>
        <ChartCard
          variant="borderless"
          title={KPI_DEFINITIONS.activeProjects.title}
          action={caliberTip(KPI_DEFINITIONS.activeProjects.caliber)}
          loading={loading}
          total={activeProjects == null ? DASH : String(activeProjects)}
          footer={
            <Field
              label="暂停项目"
              value={onHoldProjects == null ? DASH : `${onHoldProjects} 个`}
            />
          }
          contentHeight={46}
        >
          <div
            data-testid="pm-home-kpi-detail-activeProjects"
            style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
          >
            规划中 {planningCount} · 进行中 {activeCount}
          </div>
        </ChartCard>
      </Col>

      <Col {...topColResponsiveProps}>
        <ChartCard
          variant="borderless"
          loading={loading}
          title={KPI_DEFINITIONS.taskCompletion.title}
          action={caliberTip(KPI_DEFINITIONS.taskCompletion.caliber)}
          total={
            taskCompletion == null
              ? DASH
              : taskTotal === 0
                ? '无任务'
                : percent(taskCompletion.rate)
          }
          footer={
            <Field
              label="done / 总任务数"
              value={
                taskCompletion == null
                  ? DASH
                  : `${taskCompletion.done} / ${taskCompletion.total}`
              }
            />
          }
          contentHeight={46}
        >
          {taskCompletion == null ? (
            <div
              data-testid="pm-home-kpi-detail-taskCompletion"
              style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
            >
              —
            </div>
          ) : (
            <Progress
              percent={
                taskTotal === 0 ? 0 : Math.round(taskCompletion.rate * 100)
              }
              status="active"
              data-testid="pm-home-kpi-progress-taskCompletion"
            />
          )}
        </ChartCard>
      </Col>

      <Col {...topColResponsiveProps}>
        <ChartCard
          variant="borderless"
          loading={loading}
          title={KPI_DEFINITIONS.milestoneAchievement.title}
          action={caliberTip(KPI_DEFINITIONS.milestoneAchievement.caliber)}
          total={
            milestoneAchievement == null
              ? DASH
              : milestoneDue === 0
                ? '无排期'
                : percent(milestoneAchievement.rate)
          }
          footer={
            <Field
              label="已 done / 应 done"
              value={
                milestoneAchievement == null
                  ? DASH
                  : `${milestoneAchievement.done} / ${milestoneAchievement.due}`
              }
            />
          }
          contentHeight={46}
        >
          {milestoneAchievement == null ? (
            <div
              data-testid="pm-home-kpi-detail-milestoneAchievement"
              style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
            >
              —
            </div>
          ) : (
            <Progress
              percent={
                milestoneDue === 0
                  ? 0
                  : Math.round(milestoneAchievement.rate * 100)
              }
              strokeColor={{ from: '#108ee9', to: '#87d068' }}
              status="active"
              data-testid="pm-home-kpi-progress-milestoneAchievement"
            />
          )}
        </ChartCard>
      </Col>

      <Col {...topColResponsiveProps}>
        <ChartCard
          loading={loading}
          variant="borderless"
          title={KPI_DEFINITIONS.redProjects.title}
          action={caliberTip(KPI_DEFINITIONS.redProjects.caliber)}
          total={redProjects == null ? DASH : String(redProjects)}
          footer={
            <div
              style={{
                fontSize: 12,
                color: 'rgba(0, 0, 0, 0.45)',
              }}
            >
              延期率 &gt; 30% 或里程碑超期 3 天未完成
            </div>
          }
          contentHeight={46}
        >
          <div
            data-testid="pm-home-kpi-detail-redProjects"
            style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
          >
            {redProjects == null
              ? '—'
              : activeProjects == null || activeProjects === 0
                ? '无活跃项目'
                : `占活跃项目 ${((redProjects / activeProjects) * 100).toFixed(1)}%`}
          </div>
        </ChartCard>
      </Col>
    </Row>
  );
};

export default PmIntroduceRow;
