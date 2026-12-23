import { Tag } from 'antd';
import type React from 'react';
import {
  HEALTH_LEVEL_LABELS,
  HEALTH_RULE_LINES,
  type HealthLevel,
} from '@/components/pm/progress/health';
import type { DashboardHealthCounts } from './dashboardData';

/**
 * **健康度分布板**（issue #490）。
 *
 * ## 显示什么
 *
 * - 三档（红 / 黄 / 绿）各有多少个项目（**互斥** ⇒ 三档之和 = 判得出来的项目数）；
 * - 分档规则（**口径说明写在页面上** ⇒ 与 `health.ts` 的实现逐条对应）；
 * - 「无排期」的项目数（分母为 0 ⇒ 健康度判绿，但界面标「无排期」）。
 *
 * ⚠️ **判不出来的项目**（里程碑取数失败）单列一档 ⇒ **不混进绿档**（否则是假绿）。
 */
export interface HealthBoardProps {
  counts: DashboardHealthCounts;
  /** 取数失败 ⇒ 整块显示「—」 */
  failed?: boolean;
  /**
   * **是否显示块内标题**（默认 true）
   *
   * ⭐ **issue #539**：home 页把它放进一个 `Card`（标题「项目健康度分布」）
   * ⇒ ⇒ 那个场景不要再画一遍标题 ⇒ ⇒ 传 `false`。
   */
  showTitle?: boolean;
}

/** 三档的展示顺序（红 → 黄 → 绿 ⇒ 最需要关注的在前） */
const LEVELS: HealthLevel[] = ['red', 'yellow', 'green'];

/** 三档的 antd 颜色 */
const LEVEL_COLORS: Record<HealthLevel, string> = {
  red: 'red',
  yellow: 'gold',
  green: 'green',
};

export function HealthBoard({
  counts,
  failed,
  showTitle = true,
}: HealthBoardProps): React.ReactElement {
  return (
    <div
      data-testid="pm-dashboard-health-board"
      style={{
        padding: '12px 16px',
        borderRadius: 8,
        border: '1px solid rgba(5, 5, 5, 0.06)',
        background: 'rgba(255, 255, 255, 0.6)',
      }}
    >
      {showTitle ? (
        <div style={{ fontWeight: 600, marginBottom: 8 }}>项目健康度分布</div>
      ) : null}
      {failed ? (
        <div data-testid="pm-dashboard-health-failed">—</div>
      ) : (
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          {LEVELS.map((level) => (
            <span key={level} data-testid={`pm-dashboard-health-${level}`}>
              <Tag color={LEVEL_COLORS[level]}>
                {HEALTH_LEVEL_LABELS[level]}
              </Tag>
              {counts[level]} 个
            </span>
          ))}
          {counts.unknown > 0 ? (
            <span data-testid="pm-dashboard-health-unknown">
              <Tag>未知</Tag>
              {counts.unknown} 个
            </span>
          ) : null}
        </div>
      )}
      {/* 分档规则（口径说明）*/}
      <ul
        data-testid="pm-dashboard-health-rules"
        style={{
          margin: '8px 0 0',
          paddingLeft: 18,
          fontSize: 12,
          color: 'rgba(0, 0, 0, 0.45)',
        }}
      >
        {HEALTH_RULE_LINES.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

export default HealthBoard;
