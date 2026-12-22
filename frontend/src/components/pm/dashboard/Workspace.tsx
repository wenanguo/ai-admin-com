import { history } from '@umijs/max';
import { Alert, Card, Space } from 'antd';
import type React from 'react';
import type { DashboardSnapshot } from './dashboardData';
import { HealthBoard } from './HealthBoard';
import { type KpiCardItem, KpiCards } from './KpiCards';
import { ProjectProgressTable } from './ProjectProgressTable';
import { useDashboardData } from './useDashboardData';

/**
 * **PM 工作台**（issue #490 · PMO 视角）。
 *
 * ## 页面结构
 *
 * 顶部一条提示（取数失败 / 数据被截断）⇒ **KPI 四张卡** ⇒ **健康度分布**
 * ⇒ **项目进度概览表**（点行进项目详情）。
 *
 * ## 口径
 *
 * - 指标口径全在 `@/components/pm/progress/health`（**纯函数** ⇒ #491 复用同一套）；
 * - 每张 KPI 卡**下方一行小字写口径**（需求人员定的形态）⇒ 文案只有 `KPI_DEFINITIONS` 一处；
 * - 明细表头**一处**口径说明（进度条 / 健康度 / 最近里程碑 / 剩余估时各是什么）。
 *
 * ## 错误处理
 *
 * 任一 list 失败 ⇒ 对应的 KPI 卡显示「—」（**不显示 0**）⇒ 其余卡照常出数
 * ⇒ 页面顶部给**一条**可读提示（**不逐条弹** ⇒ 避免红 + 黄两条）。
 */
export interface WorkspaceProps {
  /** 覆盖取数（测试用） */
  load?: () => Promise<DashboardSnapshot>;
}

/** 把比率格式化成百分比（`42.9%`） */
function percent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

/**
 * 点行 ⇒ 进项目详情。
 *
 * ⚠️ **放在模块作用域**（不进组件体内）：它不用任何 state ⇒ 放组件里每次渲染都会重建
 * ⇒ 会打断 memo 化的子组件（React Doctor 的 `prefer-module-scope-pure-function`）。
 */
function openProject(id: number): void {
  history.push(`/pm/project/${id}`);
}

/**
 * 由快照拼出四张 KPI 卡的取值。
 *
 * ⚠️ **取数失败 ⇒ `null`** ⇒ 界面显示「—」（**不显示 0**）。
 */
export function buildKpiItems(
  snapshot: DashboardSnapshot | null,
): KpiCardItem[] {
  const kpis = snapshot?.kpis;

  // 活跃项目数（副文案：暂停 N 个 —— `on_hold` 不算活跃，但要看得见）
  const activeProjects =
    kpis?.activeProjects == null ? '—' : String(kpis.activeProjects);
  const onHoldSub =
    kpis?.onHoldProjects == null ? undefined : `暂停 ${kpis.onHoldProjects} 个`;

  // 任务完成率（全局口径）
  const taskCompletion =
    kpis?.taskCompletion == null
      ? '—'
      : kpis.taskCompletion.total === 0
        ? '无任务'
        : percent(kpis.taskCompletion.rate);

  // 里程碑达成率（活跃项目合计；分母为 0 ⇒ 界面标「无排期」）
  const milestoneAchievement =
    kpis?.milestoneAchievement == null
      ? '—'
      : kpis.milestoneAchievement.due === 0
        ? '无排期'
        : percent(kpis.milestoneAchievement.rate);

  // 红灯项目数
  const redProjects =
    kpis?.redProjects == null ? '—' : String(kpis.redProjects);

  return [
    {
      key: 'activeProjects',
      value: activeProjects,
      sub: onHoldSub,
      failed: kpis?.activeProjects == null,
    },
    {
      key: 'taskCompletion',
      value: taskCompletion,
      failed: kpis?.taskCompletion == null,
    },
    {
      key: 'milestoneAchievement',
      value: milestoneAchievement,
      failed: kpis?.milestoneAchievement == null,
    },
    {
      key: 'redProjects',
      value: redProjects,
      failed: kpis?.redProjects == null,
    },
  ];
}

export function Workspace({ load }: WorkspaceProps): React.ReactElement {
  const { snapshot, loading } = useDashboardData(load);
  const items = buildKpiItems(snapshot);
  const errors = snapshot?.errors ?? [];

  return (
    <div data-testid="pm-dashboard" className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <span className="text-base font-semibold">PM 工作台</span>
        <Space size="small" />
      </div>

      {/*
       **顶部一条提示**（取数失败 / 数据被截断）⇒ 同一处 ⇒ 不红 + 黄两条。
       */}
      {errors.length > 0 ? (
        <Alert
          data-testid="pm-dashboard-error"
          type="warning"
          showIcon
          message={`部分数据加载失败：${errors.join('、')}（对应指标显示「—」）`}
        />
      ) : null}
      {snapshot?.truncated ? (
        <Alert
          data-testid="pm-dashboard-truncated"
          type="warning"
          showIcon
          message="数据量超过取数上限（1000 条 / 1000 个里程碑），部分指标可能不完整"
        />
      ) : null}

      <KpiCards items={items} loading={loading} />

      <HealthBoard
        counts={snapshot?.health ?? { green: 0, yellow: 0, red: 0, unknown: 0 }}
        failed={!snapshot}
      />

      <Card title="项目进度概览" size="small">
        <ProjectProgressTable
          rows={snapshot?.rows ?? []}
          onOpenProject={openProject}
          loading={loading}
          failed={!snapshot}
        />
      </Card>
    </div>
  );
}

export default Workspace;
