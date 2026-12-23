/**
 * **会议纪要总结弹窗**（issue #523 · PRD §7.5）。
 *
 * ## 做什么
 *
 * 在**项目详情页的「会议记录」页签**点某条会议的「AI 总结」⇒ 取会议内容
 * （**只支持已有文本 / 粘贴文本** ⇒ 不做上传与转写）⇒ 打
 * `POST /ai-api/chat/structured`（`schema: 'meeting_summary'`）⇒ 把结果渲染成
 * **四段**（`decisions` / `actions` / `risks` / `questions`）⇒
 *
 * - `actions` 段 ⇒ **可勾选** ⇒ 用**现有** `pm_task/create` **一键建任务**；
 * - `risks` 段 ⇒ **可勾选** ⇒ 用**现有** `pm_risk/create` **一键建风险**；
 * - `decisions` / `questions` 段 ⇒ **只展示**（本仓没有落它们的地方）。
 *
 * ## ⭐ 失败不落半截
 *
 * 模型不可用 / 返回不合规 ⇒ **一条任务、一条风险都不建**（单测钉着）。
 *
 * ## ⭐ 边界（issue #523 的「不做」栏）
 *
 * - ⛔ 不做上传与转写（只吃文本）；
 * - ⛔ 不做评论的 AI 总结（那是后端的活）；
 * - ⛔ 不做会话持久化 / 模型切换。
 */
import { useAccess, useModel } from '@umijs/max';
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
  type MeetingSummary,
  type SummaryActionItem,
  buildMeetingMessage,
  buildTaskCreateParams,
  parseMeetingSummary,
  toMeetingRiskRows,
} from '@/components/pm/ai/meetingDraft';
import { resolveRiskStatusCode } from '@/components/pm/ai/riskCategory';
import {
  type RiskDraftRow,
  buildRiskCreateParams,
  resolveRowCategoryCode,
} from '@/components/pm/ai/riskDraft';
import { requestStructured } from '@/components/pm/ai/structured';
import { useDictOptions } from '@/components/pm/useDictOptions';
import type { MeetingOut } from '@/services/api/pm/meeting';
import { createRisk } from '@/services/api/pm/risk';
import { createTask } from '@/services/api/pm/task';

/** `meeting_summary` 结构化输出的 schema id（唯一出处 `ai/src/schemas/meeting_summary.mjs`）。 */
export const MEETING_SUMMARY_SCHEMA_ID = 'meeting_summary';

/** 概率 / 影响的候选项（PRD §6.5：1..5）。 */
const SCALE_OPTIONS = [1, 2, 3, 4, 5].map((value) => ({
  label: String(value),
  value,
}));

/** 弹窗 props。 */
export interface AiMeetingSummaryModalProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭弹窗 */
  onClose: () => void;
  /** 要总结的那条会议（**列表行**）。 */
  meeting?: MeetingOut | null;
  /** 当前项目 id（建任务 / 建风险必填）。 */
  projectId?: number | null;
  /** 成功落库后的回调（建了几条任务 / 几条风险）。 */
  onCreated?: (counts: { tasks: number; risks: number }) => void;
}

/**
 * 会议纪要总结弹窗。
 *
 * @param props `meeting` 是要总结的那条会议。
 */
export function AiMeetingSummaryModal({
  open,
  onClose,
  meeting,
  projectId,
  onCreated,
}: AiMeetingSummaryModalProps): React.ReactElement {
  const { initialState } = useModel('@@initialState');
  const currentUserId = initialState?.currentUser?.id ?? null;
  const access = useAccess();
  /*
    ⛔ **没有写权限 ⇒ 那个按钮整个不渲染**（不是 disabled）——
    与其它模块的权限门控同一口径（见 `MeetingListView` 的「新增」）。
  */
  const canCreateTask = access.hasPermission('module_pm_project:pm_task:create');
  const canCreateRisk = access.hasPermission('module_pm_risk:pm_risk:create');

  const { options: categoryOptions } = useDictOptions(
    'module_pm_risk_category',
  );
  const { options: statusOptions } = useDictOptions('module_pm_risk_status');

  /** 会议原文（可编辑 ⇒ 用户可以补一段再总结）。 */
  const [content, setContent] = useState<string>(meeting?.content ?? '');
  const [loading, setLoading] = useState(false);
  const [creatingTasks, setCreatingTasks] = useState(false);
  const [creatingRisks, setCreatingRisks] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<MeetingSummary | null>(null);
  /** 行动项（可编辑、可勾选）。 */
  const [actions, setActions] = useState<SummaryActionItem[]>([]);
  /** 行动项的勾选状态（与 `actions` 同序）。 */
  const [actionSelected, setActionSelected] = useState<boolean[]>([]);
  /** 风险（可编辑、可勾选）。 */
  const [riskRows, setRiskRows] = useState<RiskDraftRow[]>([]);

  /** 勾选中的行动项数。 */
  const selectedActionCount = useMemo(
    () => actionSelected.filter(Boolean).length,
    [actionSelected],
  );
  /** 勾选中的风险数。 */
  const selectedRiskCount = useMemo(
    () => riskRows.filter((row) => row.selected).length,
    [riskRows],
  );

  /**
   * 生成总结。
   *
   * ⛔ 失败 ⇒ **不留下任何草稿**（⇒ 后面也没有东西可建）。
   */
  const generate = async () => {
    const text = content.trim();
    if (!text) {
      setError('会议内容是空的 ⇒ 先粘贴一段会议记录');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await requestStructured(
        buildMeetingMessage({
          meetingTitle: meeting?.title,
          meetingTime: meeting?.meeting_time,
          content: text,
        }),
        MEETING_SUMMARY_SCHEMA_ID,
      );
      const parsed = parseMeetingSummary(data);
      setSummary(parsed);
      setActions(parsed.actions);
      setActionSelected(parsed.actions.map(() => true));
      setRiskRows(toMeetingRiskRows(parsed.risks));
    } catch (cause) {
      setSummary(null);
      setActions([]);
      setActionSelected([]);
      setRiskRows([]);
      setError((cause as Error)?.message ?? 'AI 总结失败');
    } finally {
      setLoading(false);
    }
  };

  /**
   * 勾选中的行动项 ⇒ **一键建任务**（现有的 `pm_task/create`）。
   *
   * ⭐ 先把**所有勾选行**都校验一遍 ⇒ 有任何一条不合规 ⇒ **一条都不建**。
   */
  const createTasks = async () => {
    const selected = actions.filter((_item, index) => actionSelected[index]);
    if (selected.length === 0) {
      setError('没有勾选任何行动项');
      return;
    }
    const context = {
      projectId: projectId ?? 0,
      reporterId: currentUserId,
      typeCode: 'feature',
      statusCode: 'todo',
      priorityCode: 'P3',
    };
    const payloads = [];
    for (const action of selected) {
      const result = buildTaskCreateParams(action, context);
      if (!result.ok) {
        setError(`行动项不合规：${result.reason}`);
        return;
      }
      payloads.push(result.params);
    }

    setCreatingTasks(true);
    setError(null);
    try {
      let created = 0;
      for (const params of payloads) {
        await createTask(params);
        created += 1;
      }
      message.success(`已建出 ${created} 条任务`);
      onCreated?.({ tasks: created, risks: 0 });
    } catch (cause) {
      setError((cause as Error)?.message ?? '建任务失败');
    } finally {
      setCreatingTasks(false);
    }
  };

  /**
   * 勾选中的风险 ⇒ **一键建风险**（现有的 `pm_risk/create`）。
   *
   * ⭐ 与建任务同一条纪律：先全量校验 ⇒ 有任何一条不合规 ⇒ **一条都不建**。
   */
  const createRisks = async () => {
    const selected = riskRows.filter((row) => row.selected);
    if (selected.length === 0) {
      setError('没有勾选任何风险');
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
        setError(`风险不合规：${result.reason}`);
        return;
      }
      payloads.push(result.params);
    }

    setCreatingRisks(true);
    setError(null);
    try {
      let created = 0;
      for (const params of payloads) {
        await createRisk(params);
        created += 1;
      }
      message.success(`已建出 ${created} 条风险`);
      onCreated?.({ tasks: 0, risks: created });
    } catch (cause) {
      setError((cause as Error)?.message ?? '建风险失败');
    } finally {
      setCreatingRisks(false);
    }
  };

  /** 改一行行动项。 */
  const patchAction = (index: number, patch: Partial<SummaryActionItem>) => {
    setActions((previous) =>
      previous.map((item, position) =>
        position === index ? { ...item, ...patch } : item,
      ),
    );
  };

  /** 改一行风险。 */
  const patchRisk = (key: string, patch: Partial<RiskDraftRow>) => {
    setRiskRows((previous) =>
      previous.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  return (
    <Modal
      title={`AI 会议纪要总结${meeting?.title ? ` · ${meeting.title}` : ''}`}
      open={open}
      onCancel={onClose}
      width={880}
      destroyOnHidden
      footer={
        <Space wrap>
          <Button onClick={onClose}>关闭</Button>
          <Button
            data-testid="ai-meeting-generate"
            loading={loading}
            onClick={generate}
          >
            生成总结
          </Button>
          {canCreateTask ? (
            <Button
              data-testid="ai-meeting-create-tasks"
              loading={creatingTasks}
              disabled={selectedActionCount === 0}
              onClick={createTasks}
            >
              建任务（{selectedActionCount}）
            </Button>
          ) : null}
          {canCreateRisk ? (
            <Button
              data-testid="ai-meeting-create-risks"
              loading={creatingRisks}
              disabled={selectedRiskCount === 0}
              onClick={createRisks}
            >
              建风险（{selectedRiskCount}）
            </Button>
          ) : null}
        </Space>
      }
    >
      <div
        data-testid="ai-meeting-summary-modal"
        className="flex flex-col gap-3"
      >
        {error ? (
          <Alert
            data-testid="ai-meeting-error"
            type="error"
            showIcon
            title={error}
          />
        ) : null}
        <div className="flex flex-col gap-1">
          <span className="text-gray-500">
            会议内容（可以粘贴文本；第一版**不做**上传与转写）
          </span>
          <Input.TextArea
            data-testid="ai-meeting-content"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            rows={6}
            placeholder="把会议记录粘贴到这里"
          />
        </div>
        {loading ? (
          <div data-testid="ai-meeting-loading" className="py-6 text-center">
            <Spin />
            <div className="mt-2 text-gray-500">正在总结会议…</div>
          </div>
        ) : null}
        {summary ? (
          <>
            <section data-testid="ai-meeting-decisions" className="flex flex-col gap-1">
              <strong>决策（{summary.decisions.length}）</strong>
              {summary.decisions.length === 0 ? (
                <span className="text-gray-400">（没有）</span>
              ) : (
                summary.decisions.map((item) => (
                  <div key={item.key} className="text-sm">
                    · {item.text}
                    {item.owner ? (
                      <Tag className="ml-2">负责人 {item.owner}</Tag>
                    ) : null}
                    {item.due ? <Tag>时间 {item.due}</Tag> : null}
                  </div>
                ))
              )}
            </section>
            <section data-testid="ai-meeting-actions" className="flex flex-col gap-1">
              <strong>行动项（{actions.length}）</strong>
              {actions.length === 0 ? (
                <span className="text-gray-400">（没有）</span>
              ) : (
                actions.map((item, index) => (
                  <Space key={item.key} align="start">
                    <Checkbox
                      data-testid="ai-meeting-action-check"
                      checked={actionSelected[index] ?? false}
                      onChange={(event) =>
                        setActionSelected((previous) => {
                          const next = [...previous];
                          next[index] = event.target.checked;
                          return next;
                        })
                      }
                    />
                    <Input
                      data-testid="ai-meeting-action-text"
                      value={item.text}
                      onChange={(event) =>
                        patchAction(index, { text: event.target.value })
                      }
                    />
                  </Space>
                ))
              )}
            </section>
            <section data-testid="ai-meeting-risks" className="flex flex-col gap-1">
              <strong>风险（{riskRows.length}）</strong>
              {riskRows.length === 0 ? (
                <span className="text-gray-400">（没有）</span>
              ) : (
                riskRows.map((row) => {
                  const categoryCode = resolveRowCategoryCode(
                    row,
                    categoryOptions,
                  );
                  return (
                    <div
                      key={row.key}
                      data-testid="ai-meeting-risk-row"
                      className="flex flex-col gap-2 rounded border border-gray-200 p-2"
                    >
                      <Space align="start">
                        <Checkbox
                          data-testid="ai-meeting-risk-check"
                          checked={row.selected}
                          onChange={(event) =>
                            patchRisk(row.key, { selected: event.target.checked })
                          }
                        />
                        <Input
                          data-testid="ai-meeting-risk-title"
                          value={row.title}
                          onChange={(event) =>
                            patchRisk(row.key, { title: event.target.value })
                          }
                        />
                      </Space>
                      <Space wrap>
                        <Select
                          data-testid="ai-meeting-risk-category"
                          value={categoryCode ?? undefined}
                          placeholder="分类"
                          style={{ width: 160 }}
                          options={categoryOptions.map((option) => ({
                            label: option.label,
                            value: option.value,
                          }))}
                          onChange={(value) =>
                            patchRisk(row.key, { categoryCode: value })
                          }
                        />
                        <Select
                          data-testid="ai-meeting-risk-probability"
                          value={row.probability}
                          style={{ width: 120 }}
                          options={SCALE_OPTIONS}
                          onChange={(value) =>
                            patchRisk(row.key, { probability: value })
                          }
                        />
                        <Select
                          data-testid="ai-meeting-risk-impact"
                          value={row.impact}
                          style={{ width: 120 }}
                          options={SCALE_OPTIONS}
                          onChange={(value) =>
                            patchRisk(row.key, { impact: value })
                          }
                        />
                      </Space>
                    </div>
                  );
                })
              )}
            </section>
            <section data-testid="ai-meeting-questions" className="flex flex-col gap-1">
              <strong>待决问题（{summary.questions.length}）</strong>
              {summary.questions.length === 0 ? (
                <span className="text-gray-400">（没有）</span>
              ) : (
                summary.questions.map((item) => (
                  <div key={item.key} className="text-sm">
                    · {item.text}
                  </div>
                ))
              )}
            </section>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

export default AiMeetingSummaryModal;
