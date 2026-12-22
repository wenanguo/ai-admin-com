import { Statistic } from 'antd';
import type React from 'react';
import { KPI_DEFINITIONS } from '@/components/pm/progress/health';

/**
 * **工作台的四张 KPI 卡**（issue #490）。
 *
 * ## 卡的内容
 *
 * - 标题 + 数值（`Statistic`）；
 * - **卡下方一行小字写口径**（需求人员定的形态：**小字**，不做 tooltip）
 *   ⇒ 文案来自 `KPI_DEFINITIONS`（**唯一出处** ⇒ #491 复用同一套）；
 * - 可选的**副文案**（如「暂停 3 个」⇒ 活跃项目数那张卡）。
 *
 * ## 取数失败
 *
 * 值显示 **「—」**（**不显示 0** ⇒ 0 与「没数据」含义不同）⇒ 由调用方给 `failed`。
 */
export interface KpiCardItem {
  /** 卡的口径 key（标题与口径文案都从 `KPI_DEFINITIONS` 取） */
  key: keyof typeof KPI_DEFINITIONS;
  /** 显示的数值（已格式化） */
  value: string;
  /** 副文案（可选） */
  sub?: string;
  /** 取数失败 ⇒ 显示「—」 */
  failed?: boolean;
}

/** 四张 KPI 卡的 props */
export interface KpiCardsProps {
  items: KpiCardItem[];
  /** 加载中（显示骨架，不显示旧值） */
  loading?: boolean;
}

export function KpiCards({
  items,
  loading,
}: KpiCardsProps): React.ReactElement {
  return (
    <div
      data-testid="pm-dashboard-kpis"
      style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}
    >
      {items.map((item) => {
        const definition = KPI_DEFINITIONS[item.key];
        return (
          <div
            key={item.key}
            data-testid={`pm-dashboard-kpi-${item.key}`}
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
              title={definition.title}
              value={item.failed ? '—' : item.value}
              loading={loading}
              valueStyle={{ fontSize: 24 }}
            />
            {/* 口径说明（卡下方小字）—— 文案只有一处出处 */}
            <div
              data-testid={`pm-dashboard-kpi-caliber-${item.key}`}
              style={{
                fontSize: 12,
                color: 'rgba(0, 0, 0, 0.45)',
                marginTop: 4,
              }}
            >
              {definition.caliber}
            </div>
            {item.sub ? (
              <div
                data-testid={`pm-dashboard-kpi-sub-${item.key}`}
                style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}
              >
                {item.sub}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export default KpiCards;
