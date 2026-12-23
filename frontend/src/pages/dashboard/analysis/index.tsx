import { history } from '@umijs/max';
import { GridContent } from '@ant-design/pro-components';
import { Alert, Card, Col, Row } from 'antd';
import type { FC } from 'react';
import { useMemo } from 'react';
import { HealthBoard } from '@/components/pm/dashboard/HealthBoard';
import type { DashboardProjectRow } from '@/components/pm/dashboard/dashboardData';
import { ProjectProgressTable } from '@/components/pm/dashboard/ProjectProgressTable';
import { useDashboardData } from '@/components/pm/dashboard/useDashboardData';
import PmIntroduceRow from './components/PmIntroduceRow';import PmOverdueMilestones from './components/PmOverdueMilestones';
import PmStatusDistribution from './components/PmStatusDistribution';

/**
 * **home 页 = PM 工作台**（issue #539）。
 *
 * ## 为什么改
 *
 * 人（2026-12-23）的原话：「你现在做了工作台，但这个位置不对 ⇒ ⇒ 基于现有的
 * home 页面改 ⇒ ⇒ 总销售额改成活跃项目数、访问量改成任务完成率 ⇒ ⇒
 * 进入系统就能看到现在的工作台」。
 *
 * ⇒ ⇒ 原来 `/pm/dashboard` 是**另一条路由**（要手敲 URL 才能看到）
 * ⇒ ⇒ 而 home 页（`/dashboard/analysis`）当时还是 eCommerce 的演示数据
 * ⇒ ⇒ 现在 **home 页就是唯一的工作台** ⇒ ⇒ 侧边栏入口问题自动消失
 * （home 页本来就是菜单的默认页）。
 *
 * ## 页面结构（形态照抄原 home 页）
 *
 * 1. **顶部四张卡**（`PmIntroduceRow`）⇒ 活跃项目数 / 任务完成率 / 里程碑达成率 /
 *    红灯项目数（**全部来自 `#490` 的 `loadDashboardSnapshot()`**）；
 * 2. **左：项目健康度分布**（`HealthBoard`）· **右：任务状态分布**（饼图）
 *    ⇒ ⇒ 对应原来的「销售趋势 + 门店访问量排名」与「成交占比饼图」；
 * 3. **项目进度概览**（`ProjectProgressTable` ⇒ 按延期率倒序 ⇒ 逾期项目排名）；
 * 4. **近期逾期里程碑**（对应原来的「离线数据」块 ⇒ ⇒ PM 没有「离线」概念）。
 *
 * ## ⛔ 边界
 *
 * - ⛔ **不重设计视觉**：卡片位置 / 样式照抄原 home 页；
 * - ⛔ **不编同比数字**（PM 侧没有历史快照 ⇒ ⇒ 内容区放当前可算的量）；
 * - ⛔ **口径只有一处**（`components/pm/progress/health.ts`）⇒ ⇒ 本页不另算；
 * - ⛔ **取数失败显示「—」**（**不显示 0**）。
 */

/**
 * 点行 ⇒ 进项目详情。
 *
 * ⚠️ **放在模块作用域**（不进组件体内）⇒ 每次渲染不重建 ⇒ 不打断 memo 化子组件。
 */
function openProject(id: number): void {
  history.push(`/pm/project/${id}`);
}

/** 按延期率倒序（⇒ 最该看的项目在前） */
function sortByDelayRate(rows: DashboardProjectRow[]): DashboardProjectRow[] {
  // ⚠️ 用 `toSorted()`（ES2023）⇒ 排序**不拷贝**原数组（React Doctor 的
  //    `js-tosorted-immutable` ⇒ 别写 `[...rows].sort()`）
  return rows.toSorted((a, b) => b.delayRate - a.delayRate);
}

const Analysis: FC = () => {
  const { snapshot, loading } = useDashboardData();
  const rows = useMemo(
    () => sortByDelayRate(snapshot?.rows ?? []),
    [snapshot?.rows],
  );
  const errors = snapshot?.errors ?? [];

  return (
    <GridContent>
      {/* 顶部一条提示（取数失败 / 数据被截断）⇒ 同一处 ⇒ 不红 + 黄两条 */}
      {errors.length > 0 ? (
        <Alert
          data-testid="pm-home-error"
          type="warning"
          showIcon
          message={`部分数据加载失败：${errors.join('、')}（对应指标显示「—」）`}
        />
      ) : null}
      {snapshot?.truncated ? (
        <Alert
          data-testid="pm-home-truncated"
          type="warning"
          showIcon
          message="数据量超过取数上限（1000 条 / 1000 个里程碑），部分指标可能不完整"
        />
      ) : null}

      {/* 顶部四张卡（形态照抄原 home 页 ⇒ 数字换成 PM 的）*/}
      <PmIntroduceRow snapshot={snapshot} loading={loading} />

      <Row gutter={24}>
        <Col xl={12} lg={24} md={24} sm={24} xs={24}>
          <Card
            variant="borderless"
            title="项目健康度分布"
            style={{ height: '100%' }}
          >
            <HealthBoard
              counts={
                snapshot?.health ?? { green: 0, yellow: 0, red: 0, unknown: 0 }
              }
              failed={!snapshot}
              showTitle={false}
            />
          </Card>
        </Col>
        <Col xl={12} lg={24} md={24} sm={24} xs={24}>
          <PmStatusDistribution
            counts={snapshot?.taskStatusCounts ?? []}
            loading={loading}
            failed={!snapshot}
          />
        </Col>
      </Row>

      {/* 项目进度概览（按延期率倒序 ⇒ 逾期项目排名）*/}
      <Card
        variant="borderless"
        title="项目进度概览"
        style={{ marginTop: 24 }}
      >
        <ProjectProgressTable
          rows={rows}
          onOpenProject={openProject}
          loading={loading}
          failed={!snapshot}
        />
      </Card>

      {/* 近期逾期里程碑（替换原来的「离线数据」块 ⇒ PM 没有「离线」概念）*/}
      <Card
        variant="borderless"
        title="近期逾期里程碑"
        style={{ marginTop: 24 }}
      >
        <PmOverdueMilestones
          items={snapshot?.overdueMilestones ?? []}
          onOpenProject={openProject}
          loading={loading}
          failed={!snapshot}
        />
      </Card>
    </GridContent>
  );
};

export default Analysis;
