import { FilterOutlined } from '@ant-design/icons';
import { Button, Form, Popover, Select, Space } from 'antd';
import { useCallback, useState } from 'react';
import type { MilestoneFilterValues } from './useMilestoneFilters';

/**
 * 里程碑列表的筛选面板（工具栏上的「筛选」按钮点开的那一列字段）。
 *
 * ⚠️ **这是从任务列表复制来的**（`../task/TaskFilterPopover.tsx`）——改动前先看那份。
 *
 * ## 字段：**只有 1 个**（状态 `status_code`）
 *
 * ⚠️ **不多不少**（issue #294 的验收第 5 条）：`columns/milestone.tsx` 里
 *    **没有**标 `search: false` 的字段只有 `name` 与 `status_code` ⇒
 *    `name` 由**关键词**覆盖（不在面板里）⇒ 面板里就只剩状态这一个。
 *
 * ⚠️ **不许加**「后端能筛但前端没列」的字段（`project_id` / `start_date` /
 *    `actual_start_date` / `health_score` / `sort_order` …）⇒ 加了就与改造前不一致。
 *
 * ⚠️ **面板是草稿态**：改字段只动 `draft`，点「确定」才真正生效（父级调 `apply`）。
 *    点「重置」则**立即**清空草稿与已生效（父级调 `reset`）。
 *
 * ⚠️ **选项不许复制**：状态用现有的 valueEnum（`module_pm_milestone_status` 字典）。
 */
export interface MilestoneFilterPopoverProps {
  /** 面板里的草稿条件（还没生效） */
  draft: MilestoneFilterValues;
  onDraftChange(next: MilestoneFilterValues): void;
  /** 点「确定」⇒ 把草稿变成已生效 */
  onApply(): void;
  /** 点「重置」⇒ 草稿与已生效一起清（立即生效） */
  onReset(): void;
  statusValueEnum: Record<string, { text: string }>;
}

/** 字典 valueEnum → Select 的 options */
function enumToOptions(
  valueEnum: Record<string, { text: string }>,
): { label: string; value: string }[] {
  return Object.entries(valueEnum).map(([value, item]) => ({
    label: item.text,
    value,
  }));
}

export function MilestoneFilterPopover(props: MilestoneFilterPopoverProps) {
  const { draft, onDraftChange, onApply, onReset, statusValueEnum } = props;

  const [open, setOpen] = useState(false);

  const setField = useCallback(
    <K extends keyof MilestoneFilterValues>(
      key: K,
      value: MilestoneFilterValues[K],
    ) => {
      onDraftChange({ ...draft, [key]: value });
    },
    [draft, onDraftChange],
  );

  const panel = (
    <div style={{ width: 280 }}>
      <Form layout="vertical" size="small">
        <div data-testid="milestone-filter-status">
          <Form.Item label="状态" style={{ marginBottom: 12 }}>
            <Select
              allowClear
              placeholder="全部状态"
              value={draft.status_code}
              options={enumToOptions(statusValueEnum)}
              onChange={(value) => setField('status_code', value)}
            />
          </Form.Item>
        </div>

        <Space>
          <Button data-testid="milestone-filter-reset" onClick={onReset}>
            重置
          </Button>
          <Button
            data-testid="milestone-filter-apply"
            type="primary"
            onClick={() => {
              onApply();
              setOpen(false);
            }}
          >
            确定
          </Button>
        </Space>
      </Form>
    </div>
  );

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="bottomRight"
      content={panel}
    >
      <Button data-testid="milestone-filter-button" icon={<FilterOutlined />}>
        筛选
      </Button>
    </Popover>
  );
}
