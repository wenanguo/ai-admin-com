/**
 * **进度预测（ETA）区块**（issue #525 · PRD §7.2 / §7.6）。
 *
 * ## 显示什么
 *
 * - **前端算的数字**（剩余估时 · 速率 · 还需天数 · 预计完成日）⇒ **不依赖 AI**；
 * - **AI 说明**（当前进度点评 + 主要风险 + 建议关注点）⇒ **明确标注「AI 生成」**。
 *
 * ## 降级（PRD §7.6 那张表的「仅 burn-down 外推」那档）
 *
 * - ⛔ **算不出速率** ⇒ 显示「**数据不足，暂无法预测**」⇒ **绝不给假日期**；
 * - ⛔ **AI 不可用**（网络错 / 非 2xx / `ok:false` / 空文本 / **数字校验不过**）
 *   ⇒ ⇒ **数字照常显示** + 说明区显示「**AI 说明暂不可用**」。
 *
 * ⚠️ **AI 说明不许编数字** ⇒ 校验在 `@/services/ai/progressNarrative` 里做
 *   （`validateNarrativeNumbers`）⇒ 编了数字 ⇒ 整段说明降级。
 */
import { Alert, Tag } from 'antd';
import type React from 'react';
import { useEffect, useState } from 'react';
import type { ProgressPrediction } from '@/components/pm/progress/prediction';
import {
  requestProgressNarrative,
  type ProgressNarrativeResult,
} from '@/services/ai/progressNarrative';

/** 组件 props */
export interface ProgressPredictionPanelProps {
  /** 前端算出来的预测（`null` ⇒ 取数失败 ⇒ 一样按「数据不足」处理） */
  prediction: ProgressPrediction | null;
  /** 项目名（只给模型看，不参与数字校验） */
  projectName?: string | null;
  /** 项目 id（只给模型看） */
  projectId?: number | null;
  /** **进度数据还在取**（⇒ 先显示「—」，**不许**先说「数据不足」） */
  loading?: boolean;
}

/** 「数据不足，暂无法预测」——**统一口径，只有这一处**。 */
export const PREDICTION_INSUFFICIENT_TEXT = '数据不足，暂无法预测';

/** 「AI 说明暂不可用」——**统一口径，只有这一处**。 */
export const PREDICTION_AI_UNAVAILABLE_TEXT = 'AI 说明暂不可用';

/** 速率的显示（一位小数）。 */
function formatRate(rate: number | null): string {
  if (rate == null || !Number.isFinite(rate)) return '—';
  return `${rate.toFixed(1)} 小时/天`;
}

/** 剩余估时的显示（小时）。 */
function formatHours(hours: number | null): string {
  if (hours == null || !Number.isFinite(hours)) return '—';
  return `${hours} 小时`;
}

/** 前端算的数字（不依赖 AI）。 */
function PredictionMetrics({
  prediction,
  loading,
}: {
  prediction: ProgressPrediction | null;
  loading: boolean;
}): React.ReactElement {
  const predictable = prediction?.predictable === true;
  const etaDate = prediction?.etaDate ?? null;
  const remainingHours = prediction?.remainingHours ?? null;
  const ratePerDay = prediction?.ratePerDay ?? null;
  const daysRemaining = prediction?.daysRemaining ?? null;

  return (
    <>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <div>
          剩余估时：
          <span data-testid="progress-prediction-remaining">
            {formatHours(remainingHours)}
          </span>
        </div>
        <div>
          当前速率：
          <span data-testid="progress-prediction-rate">
            {formatRate(ratePerDay)}
          </span>
        </div>
        <div>
          预计还需：
          <span data-testid="progress-prediction-days">
            {daysRemaining == null ? '—' : `${daysRemaining} 天`}
          </span>
        </div>
        <div>
          预计完成日：
          <span data-testid="progress-prediction-eta">
            {loading ? '—' : (etaDate ?? PREDICTION_INSUFFICIENT_TEXT)}
          </span>
        </div>
      </div>

      {!loading && !predictable ? (
        <Alert
          type="info"
          showIcon
          style={{ marginTop: 8 }}
          data-testid="progress-prediction-insufficient"
          message={PREDICTION_INSUFFICIENT_TEXT}
          description={prediction?.reason ?? '缺少可用的进度数据'}
        />
      ) : null}
    </>
  );
}

/** AI 说明的正文/不可用提示。 */
function NarrativeContent({
  narrative,
  loading,
}: {
  narrative: ProgressNarrativeResult | null;
  loading: boolean;
}): React.ReactElement | null {
  if (loading) {
    return <span data-testid="progress-prediction-ai-loading">AI 说明生成中…</span>;
  }
  if (narrative?.ok) {
    return (
      <div
        data-testid="progress-prediction-ai-text"
        style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}
      >
        {narrative.text}
      </div>
    );
  }
  return (
    <div data-testid="progress-prediction-ai-unavailable">
      {PREDICTION_AI_UNAVAILABLE_TEXT}
      {narrative?.reason ? (
        <span
          style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)', marginLeft: 8 }}
        >
          （{narrative.reason}）
        </span>
      ) : null}
    </div>
  );
}

/** AI 说明区（明确标注「AI 生成」）。 */
function PredictionNarrative({
  prediction,
  projectName,
  projectId,
  busy,
}: {
  prediction: ProgressPrediction | null;
  projectName?: string | null;
  projectId?: number | null;
  busy: boolean;
}): React.ReactElement {
  const [narrative, setNarrative] = useState<ProgressNarrativeResult | null>(
    null,
  );
  const [aiLoading, setAiLoading] = useState(false);
  const predictable = prediction?.predictable === true;
  const etaDate = prediction?.etaDate ?? null;
  const remainingHours = prediction?.remainingHours ?? null;
  const ratePerDay = prediction?.ratePerDay ?? null;
  const daysRemaining = prediction?.daysRemaining ?? null;

  // ⚠️ 依赖用**原始值**（不是对象）⇒ 快照换了才重跑 ⇒ 不会每次渲染都重跑
  useEffect(() => {
    if (!prediction || !predictable) {
      setNarrative(null);
      setAiLoading(false);
      return;
    }
    let cancelled = false;
    setAiLoading(true);
    requestProgressNarrative(prediction, {
      context: { projectName, projectId },
    })
      .then((result) => {
        if (cancelled) return;
        setNarrative(result);
        setAiLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setNarrative({ ok: false, text: '', reason: 'AI 服务不可用' });
        setAiLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    prediction,
    predictable,
    etaDate,
    remainingHours,
    ratePerDay,
    daysRemaining,
    projectName,
    projectId,
  ]);

  return (
    <div data-testid="progress-prediction-ai" style={{ marginTop: 12 }}>
      <Tag color="blue" data-testid="progress-prediction-ai-tag">
        AI 生成
      </Tag>
      <NarrativeContent
        narrative={narrative}
        loading={busy || aiLoading}
      />
    </div>
  );
}

/**
 * **进度预测区块**。
 */
export function ProgressPredictionPanel({
  prediction,
  projectName,
  projectId,
  loading: dataLoading = false,
}: ProgressPredictionPanelProps): React.ReactElement {
  return (
    <section data-testid="progress-prediction" style={{ marginTop: 16 }}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>进度预测</div>
      <PredictionMetrics prediction={prediction} loading={dataLoading} />
      <PredictionNarrative
        prediction={prediction}
        projectName={projectName}
        projectId={projectId}
        busy={dataLoading}
      />
    </section>
  );
}

export default ProgressPredictionPanel;
