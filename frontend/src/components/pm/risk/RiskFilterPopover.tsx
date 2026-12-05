import { FilterOutlined } from '@ant-design/icons';
import { Button, Form, Popover, Select, Space } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssigneeOption } from '../columns/assigneeOptions';
import { loadAssigneeOptions } from '../columns/assigneeOptions';
import type { RiskFilterValues } from './useRiskFilters';

/**
 * 风险列表的筛选面板（工具栏上的「筛选」按钮点开的那一列字段）。
 *
 * ⚠️ **这是从任务列表复制来的**（`../task/TaskFilterPopover.tsx`）——改动前先看那份。
 *
 * ## 字段：**只有 4 个**（所属项目 / 分类 / 状态 / 负责人）
 *
 * ⚠️ **不多不少**（issue #295 的验收第 5 条）：这 4 个就是 `columns/risk.tsx`
 *    里**没有**标 `search: false` 的字段里除 `title`（= 关键词）之外的全部
 *    ⇒ `title` 由**关键词**覆盖（不在面板里）。
 *
 * ⚠️ **不许加**「后端能筛但前端没列」的字段（`probability` / `impact` / `score` /
 *    `due_date` / `mitigation_plan` / `contingency_plan` / `trigger_date` /
 *    `created_via_code` …）⇒ 加了就与改造前不一致。
 *
 * ⚠️ **面板是草稿态**：改字段只动 `draft`，点「确定」才真正生效（父级调 `apply`）。
 *    点「重置」则**立即**清空草稿与已生效（父级调 `reset`）。
 *
 * ⚠️ **选项不许复制**：分类/状态用现有的 valueEnum（字典），所属项目用现有的
 *    `projectOptions`（侧载的项目列表），负责人用**远程搜索**
 *    （与任务列表的 `loadAssigneeOptions` 同一套做法）。
 */
export interface RiskFilterPopoverProps {
  /** 面板里的草稿条件（还没生效） */
  draft: RiskFilterValues;
  onDraftChange(next: RiskFilterValues): void;
  /** 点「确定」⇒ 把草稿变成已生效 */
  onApply(): void;
  /** 点「重置」⇒ 草稿与已生效一起清（立即生效） */
  onReset(): void;
  /** 所属项目的候选（侧载的项目列表） */
  projectOptions: { label: string; value: number }[];
  /** 分类的字典枚举（`module_pm_risk_category`） */
  categoryValueEnum: Record<string, { text: string }>;
  /** 状态的字典枚举（`module_pm_risk_status`） */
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

/**
 * 负责人的远程搜索。**失败时返回空候选**（例如后端没有
 * `module_system:user:query` 权限）⇒ 界面不崩，只是没有候选。
 */
export async function searchOwnerOptions(
  keyword?: string,
): Promise<AssigneeOption[]> {
  try {
    return await loadAssigneeOptions({ keyWords: keyword });
  } catch {
    return [];
  }
}

export function RiskFilterPopover(props: RiskFilterPopoverProps) {
  const {
    draft,
    onDraftChange,
    onApply,
    onReset,
    projectOptions,
    categoryValueEnum,
    statusValueEnum,
  } = props;

  const [open, setOpen] = useState(false);
  const [ownerOptions, setOwnerOptions] = useState<AssigneeOption[]>([]);
  const [ownerLoading, setOwnerLoading] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const setField = useCallback(
    <K extends keyof RiskFilterValues>(key: K, value: RiskFilterValues[K]) => {
      onDraftChange({ ...draft, [key]: value });
    },
    [draft, onDraftChange],
  );

  const loadOwners = useCallback(async (keyword?: string) => {
    setOwnerLoading(true);
    try {
      setOwnerOptions(await searchOwnerOptions(keyword));
    } finally {
      setOwnerLoading(false);
    }
  }, []);

  // 打开面板时先拉一批负责人（远程搜索的同一套候选）
  useEffect(() => {
    if (open && ownerOptions.length === 0) {
      void loadOwners();
    }
  }, [open, ownerOptions.length, loadOwners]);

  const onOwnerSearch = useCallback(
    (keyword: string) => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(() => {
        void loadOwners(keyword);
      }, 300);
    },
    [loadOwners],
  );

  const panel = (
    <div style={{ width: 280 }}>
      <Form layout="vertical" size="small">
        <div data-testid="risk-filter-project">
          <Form.Item label="所属项目" style={{ marginBottom: 12 }}>
            <Select
              allowClear
              showSearch
              placeholder="全部项目"
              value={draft.project_id}
              options={projectOptions}
              onChange={(value) => setField('project_id', value)}
            />
          </Form.Item>
        </div>

        <div data-testid="risk-filter-category">
          <Form.Item label="分类" style={{ marginBottom: 12 }}>
            <Select
              allowClear
              placeholder="全部分类"
              value={draft.category_code}
              options={enumToOptions(categoryValueEnum)}
              onChange={(value) => setField('category_code', value)}
            />
          </Form.Item>
        </div>

        <div data-testid="risk-filter-status">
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

        <div data-testid="risk-filter-owner">
          <Form.Item label="负责人" style={{ marginBottom: 12 }}>
            <Select
              allowClear
              showSearch
              filterOption={false}
              placeholder="全部负责人"
              loading={ownerLoading}
              value={draft.owner_id}
              options={ownerOptions}
              onSearch={onOwnerSearch}
              onChange={(value) => setField('owner_id', value)}
            />
          </Form.Item>
        </div>

        <Space>
          <Button data-testid="risk-filter-reset" onClick={onReset}>
            重置
          </Button>
          <Button
            data-testid="risk-filter-apply"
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
      <Button data-testid="risk-filter-button" icon={<FilterOutlined />}>
        筛选
      </Button>
    </Popover>
  );
}
