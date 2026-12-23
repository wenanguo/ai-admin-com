/**
 * **AI 风险建议弹窗**（issue #523 · PRD §6.5 / §7.3）。
 *
 * ## 做什么
 *
 * 在**项目详情页的「风险」页签**点「AI 给建议」⇒ 取该项目的上下文
 * （已有的风险 / 里程碑 / 任务的到期情况）⇒ 打 `POST /ai-api/chat/structured`
 * （`schema: 'risk_suggest'`）⇒ 把模型给的建议渲染成**可编辑、可勾选**的草稿
 * ⇒ 只把**勾选的**行用**现有** `createRisk` 建出来（⛔ 不新增任何后端端点）。
 *
 * ## ⭐ 分类必须映射成字典真实值
 *
 * 模型给的是英文名（`schedule`）或中文（`进度`）⇒ 提交前一律映射成
 * 字典 `module_pm_risk_category` 的**线上码**（见 `../ai/riskCategory`）
 * ⇒ 映射不到 ⇒ **这一批一条都不建**。
 *
 * ## ⭐ 失败不落半截
 *
 * 「采纳并建风险」是**唯一**会调 `createRisk` 的地方 ⇒ 模型不可用 / 返回不合规
 * ⇒ 一条风险都不会被创建（单测钉着）。
 */
import { useModel } from '@umijs/max';
import {
  Alert,
  Button,
  Checkbox,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Tag,
  message,
} from 'antd';
import type React from 'react';
import { useMemo, useState } from 'react';
import {
  type RiskDraftRow,
  buildRiskContextMessage,
  buildRiskCreateParams,
  parseRiskSuggestions,
  resolveRowCategoryCode,
  toRiskDraftRows,
} from '@/components/pm/ai/riskDraft';
import {
  computeRiskScore,
  resolveRiskStatusCode,
} from '@/components/pm/ai/riskCategory';
import { requestStructured } from '@/components/pm/ai/structured';
import { useDictOptions } from '@/components/pm/useDictOptions';
import { listMilestones } from '@/services/api/pm/milestone';
import { createRisk, listRisks } from '@/services/api/pm/risk';
import { listTasks } from '@/services/api/pm/task';

/** `risk_suggest` 结构化输出的 schema id（唯一出处 `ai/src/schemas/risk_suggest.mjs`）。 */
export const RISK_SUGGEST_SCHEMA_ID = 'risk_suggest';

/** 取上下文时一次最多拉多少条（后端 page_size 上限 100）。 */
const CONTEXT_PAGE_SIZE = 100;

/** 概率 / 影响的候选项（PRD §6.5：1..5）。 */
const SCALE_OPTIONS = [1, 2, 3, 4, 5].map((value) => ({
  label: String(value),
  value,
}));

/** 弹窗 props。 */
export interface AiRiskSuggestionModalProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭弹窗 */
  onClose: () => void;
  /** 当前项目 id（风险必挂在项目下）。 */
  projectId?: number | null;
  /** 项目名称（只作为给模型的上下文）。 */
  projectName?: string | null;
  /** 成功建出风险后的回调（条数）。 */
  onCreated?: (count: number) => void;
}

/**
 * AI 风险建议弹窗。
 *
 * @param props `projectId` 是必填项（拿不到就不许建风险）。
 */
export function AiRiskSuggestionModal({
  open,
  onClose,
  projectId,
  projectName,
  onCreated,
}: AiRiskSuggestionModalProps): React.ReactElement {
  const { initialState } = useModel('@@initialState');
  const currentUserId = initialState?.currentUser?.id ?? null;

  const { options: categoryOptions } = useDictOptions(
    'module_pm_risk_category',
  );
  const { options: statusOptions } = useDictOptions('module_pm_risk_status');

  const [rows, setRows] = useState<RiskDraftRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [adopting, setAdopting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 选中的行数（按钮上的计数）。 */
  const selectedCount = useMemo(
    () => rows.filter((row) => row.selected).length,
    [rows],
  );

  /**
   * 取项目上下文 ⇒ 打结构化接口 ⇒ 渲染成草稿行。
   *
   * ⛔ 任何一步失败 ⇒ **不渲染任何草稿**（⇒ 后面也没有东西可建）。
   */
  const generate = async () => {
    if (!projectId) {
      setError('拿不到项目 id');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [riskRes, milestoneRes, taskRes] = await Promise.all([
        listRisks({
          project_id: projectId,
          page_no: 1,
          page_size: CONTEXT_PAGE_SIZE,
        }),
        listMilestones({
          project_id: projectId,
          page_no: 1,
          page_size: CONTEXT_PAGE_SIZE,
        }),
        listTasks({
          project_id: projectId,
          page_no: 1,
          page_size: CONTEXT_PAGE_SIZE,
        }),
      ]);

      const message = buildRiskContextMessage({
        projectId,
        projectName,
        risks: riskRes?.data?.items ?? [],
        milestones: milestoneRes?.data?.items ?? [],
        tasks: taskRes?.data?.items ?? [],
      });

      const data = await requestStructured(message, RISK_SUGGEST_SCHEMA_ID);
      setRows(toRiskDraftRows(parseRiskSuggestions(data)));
    } catch (cause) {
      setRows([]);
      setError((cause as Error)?.message ?? 'AI 建议失败');
    } finally {
      setLoading(false);
    }
  };

  /**
   * 采纳勾选的行 ⇒ 逐条用**现有** `createRisk` 建出来。
   *
   * ⭐ 先把**所有勾选行**都校验一遍 ⇒ 有任何一条不合规 ⇒ **一条都不建**。
   */
  const adopt = async () => {
    const selected = rows.filter((row) => row.selected);
    if (selected.length === 0) {
      setError('没有勾选任何建议');
      return;
    }

    const context = {
      projectId: projectId ?? 0,
      ownerId: currentUserId,
      statusCode: resolveRiskStatusCode(statusOptions),
      categoryOptions,
    };

    const payloads = [];
    for (const row of selected) {
      const result = buildRiskCreateParams(row, context);
      if (!result.ok) {
        // ⛔ 一条不合规 ⇒ 整批不建（失败不落半截）
        setError(`第 ${selected.indexOf(row) + 1} 条建议不合规：${result.reason}`);
        return;
      }
      payloads.push(result.params);
    }

    setAdopting(true);
    setError(null);
    try {
      let created = 0;
      for (const params of payloads) {
        // 失败提示由请求层统一弹（这里不重复弹）
        await createRisk(params);
        created += 1;
      }
      message.success(`已建出 ${created} 条风险`);
      setRows([]);
      onCreated?.(created);
      onClose();
    } catch (cause) {
      setError((cause as Error)?.message ?? '建风险失败');
    } finally {
      setAdopting(false);
    }
  };

  /** 改一行（浅拷贝 ⇒ React 能看到变化）。 */
  const patchRow = (key: string, patch: Partial<RiskDraftRow>) => {
    setRows((previous) =>
      previous.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  return (
    <Modal
      title="AI 风险建议"
      open={open}
      onCancel={onClose}
      width={880}
      destroyOnHidden
      footer={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button
            data-testid="ai-risk-generate"
            loading={loading}
            onClick={generate}
          >
            {rows.length > 0 ? '重新生成' : '生成建议'}
          </Button>
          <Button
            data-testid="ai-risk-adopt"
            type="primary"
            loading={adopting}
            disabled={rows.length === 0 || selectedCount === 0}
            onClick={adopt}
          >
            采纳并建风险（{selectedCount}）
          </Button>
        </Space>
      }
    >
      <div data-testid="ai-risk-suggestion-modal" className="flex flex-col gap-3">
        {error ? (
          <Alert data-testid="ai-risk-error" type="error" showIcon title={error} />
        ) : null}
        {loading ? (
          <div data-testid="ai-risk-loading" className="py-6 text-center">
            <Spin />
            <div className="mt-2 text-gray-500">正在分析项目风险…</div>
          </div>
        ) : null}
        {!loading && rows.length === 0 ? (
          <div className="py-6 text-center text-gray-500">
            点「生成建议」，AI 会基于这个项目的现状给出风险建议。
          </div>
        ) : null}
        {rows.map((row) => {
          const categoryCode = resolveRowCategoryCode(row, categoryOptions);
          return (
            <div
              key={row.key}
              data-testid="ai-risk-row"
              className="flex flex-col gap-2 rounded border border-gray-200 p-3"
            >
              <Space align="start">
                <Checkbox
                  data-testid="ai-risk-row-check"
                  checked={row.selected}
                  onChange={(event) =>
                    patchRow(row.key, { selected: event.target.checked })
                  }
                />
                <Input
                  data-testid="ai-risk-row-title"
                  value={row.title}
                  onChange={(event) =>
                    patchRow(row.key, { title: event.target.value })
                  }
                  placeholder="风险标题"
                />
              </Space>
              <Space wrap>
                <Select
                  data-testid="ai-risk-row-category"
                  value={categoryCode ?? undefined}
                  placeholder="分类"
                  style={{ width: 160 }}
                  options={categoryOptions.map((option) => ({
                    label: option.label,
                    value: option.value,
                  }))}
                  onChange={(value) =>
                    patchRow(row.key, { categoryCode: value })
                  }
                />
                <Select
                  data-testid="ai-risk-row-probability"
                  value={row.probability}
                  style={{ width: 120 }}
                  options={SCALE_OPTIONS}
                  onChange={(value) =>
                    patchRow(row.key, { probability: value })
                  }
                />
                <Select
                  data-testid="ai-risk-row-impact"
                  value={row.impact}
                  style={{ width: 120 }}
                  options={SCALE_OPTIONS}
                  onChange={(value) => patchRow(row.key, { impact: value })}
                />
                <Tag data-testid="ai-risk-row-score">
                  分数 {computeRiskScore(row.probability, row.impact) ?? '-'}
                </Tag>
              </Space>
              <Input.TextArea
                data-testid="ai-risk-row-mitigation"
                value={row.mitigationPlan}
                onChange={(event) =>
                  patchRow(row.key, { mitigationPlan: event.target.value })
                }
                placeholder="缓解措施"
                autoSize={{ minRows: 1, maxRows: 4 }}
              />
              {categoryCode ? null : (
                <Alert
                  type="warning"
                  showIcon
                  title={`分类「${row.rawCategory}」映射不到字典里的真实值 ⇒ 请手动选一个`}
                />
              )}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

export default AiRiskSuggestionModal;
