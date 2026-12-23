import { Alert, Spin, Statistic, Tag } from 'antd';
import type React from 'react';
import { useEffect, useState } from 'react';
import {
  HEALTH_LEVEL_LABELS,
  HEALTH_RULE_LINES,
  type HealthLevel,
  PROJECT_PROGRESS_DEFINITIONS,
} from '@/components/pm/progress/health';
import {
  loadProjectProgress,
  type ProjectProgressSnapshot,
} from '@/components/pm/progress/progressData';
import { ProgressPredictionPanel } from '@/components/pm/progress/ProgressPredictionPanel';

/**
 * **项目详情页的「进度」页签**（issue #491）。
 *
 * ## 显示什么
 *
 * - **四个指标**（各一张卡 + 卡下方一行口径小字）：
 *   任务完成率 · 估时完成率 · 里程碑达成率 · 项目健康度；
 * - **健康度三档徽章** + **判据**（复用 `HEALTH_RULE_LINES` ⇒ 与 #490 工作台逐条一致）；
 * - **最近里程碑** + **剩余估时（当前值，非燃尽）**。
 *
 * ## 口径的出处
 *
 * ⭐ **全部指标由 `@/components/pm/progress/health` 计算**（**唯一口径实现**）
 *   ⇒ ⇒ 本页与 #490 的 PM 工作台**算出同一个数**（仓里有静态守卫盯着）。
 *
 * ⚠️ **实时计算**（**非后端快照**）⇒ 页面上的口径说明里写明这一句。
 * ⚠️ **「今天」按北京时间**（`currentDateISO` ⇒ Asia/Shanghai）。
 *
 * ⛔ **不做真燃尽图**（要后端 `module_pm_progress_snapshot` 表 + 每日 cron）
 *   ⇒ ⇒ 剩余估时只给**当前值**。
 * ⛔ **只读** ⇒ 不发任何写请求（不写 `at_risk` / 不改里程碑状态）。
 */
export interface ProgressTabProps {
  /** 当前项目 id（**所有取数都按它过滤** ⇒ 单项目口径） */
  projectId: number;
  /** 嵌在页签里（不套白卡）—— 与其它页签同一口径 */
  embedded?: boolean;
  /** 时间基准（`YYYY-MM-DD`）⇒ 单测可固定（与 #490 的 `dashboardData` 同一做法） */
  today?: string;
}

/** 三档健康度的标签颜色（与 #490 工作台同一套） */
const HEALTH_COLORS: Record<HealthLevel, string> = {
  red: 'red',
  yellow: 'gold',
  green: 'green',
};

/** 百分比（**无值 ⇒ 「—」**，不显示 0） */
function formatRate(rate: number | null): string {
  if (rate == null || !Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(1)}%`;
}

/** 剩余估时的文字（小时） */
function formatHours(hours: number | null): string {
  if (hours == null || !Number.isFinite(hours)) return '—';
  return `${hours} 小时`;
}

export function ProgressTab({
  projectId,
  embedded,
  today,
}: ProgressTabProps): React.ReactElement {
  const [snapshot, setSnapshot] = useState<ProjectProgressSnapshot | null>(
    null,
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadProjectProgress(projectId, { today })
      .then((result) => {
        if (cancelled) return;
        setSnapshot(result);
        setLoading(false);
      })
      .catch(() => {
        // ⚠️ 失败提示由请求层统一弹，这里落地成「—」
        if (cancelled) return;
        setSnapshot(null);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, today]);

  const health = snapshot?.health ?? null;
  const healthLabel = health ? HEALTH_LEVEL_LABELS[health.level] : '—';

  return (
    <div data-testid="pm-progress-tab" data-embedded={String(!!embedded)}>
      {loading ? <Spin data-testid="pm-progress-loading" /> : null}

      {/* 取数失败 / 数据截断 ⇒ 顶部一条提示（不逐条弹） */}
      {snapshot && snapshot.errors.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          data-testid="pm-progress-errors"
          message={snapshot.errors.join('；')}
        />
      ) : null}
      {snapshot?.truncated ? (
        <Alert
          type="warning"
          showIcon
          data-testid="pm-progress-truncated"
          message="数据量超过单页上限，指标可能不完整（已提示，不静默截断）"
        />
      ) : null}

      {/* 四个指标 */}
      <div
        data-testid="pm-progress-kpis"
        style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}
      >
        <div
          data-testid="pm-progress-kpi-taskCompletion"
          style={{
            flex: '1 1 220px',
            minWidth: 200,
            padding: '12px 16px',
            borderRadius: 8,
            border: '1px solid rgba(5, 5, 5, 0.06)',
            background: 'rgba(255, 255, 255, 0.6)',
          }}
        >
          <Statistic
            title={PROJECT_PROGRESS_DEFINITIONS.taskCompletion.title}
            value={
              // ⚠️ **0 个任务 ⇒ 显示「—」**（0 与「没数据」含义不同）
              snapshot?.taskCompletion && snapshot.taskCompletion.total > 0
                ? formatRate(snapshot.taskCompletion.rate)
                : '—'
            }
            loading={loading}
            valueStyle={{ fontSize: 24 }}
          />
          <div
            data-testid="pm-progress-caliber-taskCompletion"
            style={{
              fontSize: 12,
              color: 'rgba(0, 0, 0, 0.45)',
              marginTop: 4,
            }}
          >
            {PROJECT_PROGRESS_DEFINITIONS.taskCompletion.caliber}
          </div>
        </div>

        <div
          data-testid="pm-progress-kpi-effortCompletion"
          style={{
            flex: '1 1 220px',
            minWidth: 200,
            padding: '12px 16px',
            borderRadius: 8,
            border: '1px solid rgba(5, 5, 5, 0.06)',
            background: 'rgba(255, 255, 255, 0.6)',
          }}
        >
          <Statistic
            title={PROJECT_PROGRESS_DEFINITIONS.effortCompletion.title}
            value={formatRate(snapshot?.effortCompletion?.rate ?? null)}
            loading={loading}
            valueStyle={{ fontSize: 24 }}
          />
          <div
            data-testid="pm-progress-caliber-effortCompletion"
            style={{
              fontSize: 12,
              color: 'rgba(0, 0, 0, 0.45)',
              marginTop: 4,
            }}
          >
            {PROJECT_PROGRESS_DEFINITIONS.effortCompletion.caliber}
            {snapshot?.effortCompletion?.usedProjectAverage
              ? '（本次分母为 0 ⇒ 已按本项目平均估时兜底）'
              : ''}
          </div>
        </div>

        <div
          data-testid="pm-progress-kpi-milestoneAchievement"
          style={{
            flex: '1 1 220px',
            minWidth: 200,
            padding: '12px 16px',
            borderRadius: 8,
            border: '1px solid rgba(5, 5, 5, 0.06)',
            background: 'rgba(255, 255, 255, 0.6)',
          }}
        >
          <Statistic
            title={PROJECT_PROGRESS_DEFINITIONS.milestoneAchievement.title}
            value={formatRate(snapshot?.milestoneAchievement?.rate ?? null)}
            loading={loading}
            valueStyle={{ fontSize: 24 }}
          />
          <div
            data-testid="pm-progress-caliber-milestoneAchievement"
            style={{
              fontSize: 12,
              color: 'rgba(0, 0, 0, 0.45)',
              marginTop: 4,
            }}
          >
            {PROJECT_PROGRESS_DEFINITIONS.milestoneAchievement.caliber}
          </div>
        </div>

        <div
          data-testid="pm-progress-kpi-health"
          style={{
            flex: '1 1 220px',
            minWidth: 200,
            padding: '12px 16px',
            borderRadius: 8,
            border: '1px solid rgba(5, 5, 5, 0.06)',
            background: 'rgba(255, 255, 255, 0.6)',
          }}
        >
          <div data-testid="pm-progress-health-value">
            {health ? (
              <Tag color={HEALTH_COLORS[health.level]} data-testid="pm-progress-health-tag">
                {healthLabel}
              </Tag>
            ) : (
              <span>—</span>
            )}
            {health?.noSchedule ? (
              <span
                data-testid="pm-progress-health-no-schedule"
                style={{
                  fontSize: 12,
                  color: 'rgba(0, 0, 0, 0.45)',
                  marginLeft: 8,
                }}
              >
                无排期
              </span>
            ) : null}
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'rgba(0, 0, 0, 0.45)',
              marginTop: 4,
            }}
          >
            {PROJECT_PROGRESS_DEFINITIONS.health.caliber}
            {health
              ? `（延期率 ${formatRate(health.delay.rate)}）`
              : ''}
          </div>
        </div>
      </div>

      {/* 口径说明（★ 需求人员要求：写明「实时计算」与四个公式） */}
      <section
        data-testid="pm-progress-caliber"
        style={{ marginTop: 16, fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
      >
        <div data-testid="pm-progress-caliber-note">
          实时计算（非后端快照）· 「今天」按北京时间（Asia/Shanghai）算
        </div>
        <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
          <li>任务完成率 = done 任务数 / 该项目任务总数</li>
          <li>
            估时完成率 = 已交付（done）任务的实际工时之和 / 预估工时之和
            （分母为 0 ⇒ 按本项目平均估时兜底；本项目一个估时都没有 ⇒ 显示「—」）
          </li>
          <li>
            里程碑达成率 = 已 done 里程碑数 / 截止日 ≤ 今天的里程碑数（未排期不进分母）
          </li>
          <li>项目健康度 = 绿 / 黄 / 红 三档（判据见下，与 PM 工作台同一套口径）</li>
        </ul>
      </section>

      {/* 健康度分档规则（复用 HEALTH_RULE_LINES ⇒ 与 #490 逐条一致） */}
      <section
        data-testid="pm-progress-rules"
        style={{ marginTop: 12, fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
      >
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {HEALTH_RULE_LINES.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      {/* 最近里程碑 + 剩余估时（当前值，非燃尽） */}
      <section
        data-testid="pm-progress-extra"
        style={{ marginTop: 16, fontSize: 13 }}
      >
        <div data-testid="pm-progress-nearest-milestone">
          最近里程碑：
          {snapshot?.nearestMilestone
            ? `${snapshot.nearestMilestone.name ?? '（无名称）'}${
                snapshot.nearestMilestone.due_date
                  ? `（截止 ${snapshot.nearestMilestone.due_date}）`
                  : '（未排期）'
              }`
            : '—'}
        </div>
        <div data-testid="pm-progress-remaining-hours">
          剩余估时：{formatHours(snapshot?.remainingHours ?? null)}
          <span
            style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)', marginLeft: 8 }}
          >
            （当前值，非燃尽）
          </span>
        </div>
      </section>

      {/* 进度预测（issue #525 · 前端算的数字 + AI 说明；AI 不可用 ⇒ 数字照常显示） */}
      <ProgressPredictionPanel
        prediction={snapshot?.prediction ?? null}
        projectId={projectId}
        loading={loading}
      />
    </div>
  );
}

export default ProgressTab;
