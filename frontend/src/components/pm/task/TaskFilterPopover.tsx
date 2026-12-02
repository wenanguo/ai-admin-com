import { FilterOutlined } from '@ant-design/icons';
import { Button, Form, Popover, Select, Space } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssigneeOption } from '../columns/assigneeOptions';
import { loadAssigneeOptions } from '../columns/assigneeOptions';
import type { ProjectOption } from '../useProjectNames';
import type { TaskFilterValues } from './useTaskFilters';

/**
 * 任务列表的筛选面板（工具栏上的「筛选」按钮点开的那一列字段）。
 *
 * ⚠️ **面板是草稿态**：改字段只动 `draft`，点「确定」才真正生效（父级调 `apply`）。
 * 点「重置」则**立即**清空草稿与已生效（父级调 `reset`）。
 *
 * ⚠️ **选项不许复制**：状态/优先级/类型用现有的 valueEnum，项目用现有的 projectOptions，
 * 处理人用远程搜索（与「负责人」列共用 `loadAssigneeOptions`）。
 */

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
 * 处理人的远程搜索。**失败时返回空候选**（例如后端没有
 * `module_system:user:query` 权限）⇒ 界面不崩，只是没有候选。
 */
export async function searchAssigneeOptions(
  keyword?: string,
): Promise<AssigneeOption[]> {
  try {
    return await loadAssigneeOptions({ keyWords: keyword });
  } catch {
    return [];
  }
}

export interface TaskFilterPopoverProps {
  /** 面板里的草稿条件（还没生效） */
  draft: TaskFilterValues;
  onDraftChange(next: TaskFilterValues): void;
  /** 点「确定」⇒ 把草稿变成已生效 */
  onApply(): void;
  /** 点「重置」⇒ 草稿与已生效一起清（立即生效） */
  onReset(): void;
  statusValueEnum: Record<string, { text: string }>;
  priorityValueEnum: Record<string, { text: string }>;
  typeValueEnum: Record<string, { text: string }>;
  projectOptions: ProjectOption[];
}

export function TaskFilterPopover(props: TaskFilterPopoverProps) {
  const {
    draft,
    onDraftChange,
    onApply,
    onReset,
    statusValueEnum,
    priorityValueEnum,
    typeValueEnum,
    projectOptions,
  } = props;

  const [open, setOpen] = useState(false);
  const [assigneeOptions, setAssigneeOptions] = useState<AssigneeOption[]>([]);
  const [assigneeLoading, setAssigneeLoading] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const setField = useCallback(
    <K extends keyof TaskFilterValues>(key: K, value: TaskFilterValues[K]) => {
      onDraftChange({ ...draft, [key]: value });
    },
    [draft, onDraftChange],
  );

  const loadAssignees = useCallback(async (keyword?: string) => {
    setAssigneeLoading(true);
    try {
      setAssigneeOptions(await searchAssigneeOptions(keyword));
    } finally {
      setAssigneeLoading(false);
    }
  }, []);

  // 打开面板时先拉一批处理人（与列的远程搜索同一套候选）
  useEffect(() => {
    if (open && assigneeOptions.length === 0) {
      void loadAssignees();
    }
  }, [open, assigneeOptions.length, loadAssignees]);

  const onAssigneeSearch = useCallback(
    (keyword: string) => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(() => {
        void loadAssignees(keyword);
      }, 300);
    },
    [loadAssignees],
  );

  const panel = (
    <div style={{ width: 280 }}>
      <Form layout="vertical" size="small">
        <div data-testid="filter-status">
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

        <div data-testid="filter-priority">
          <Form.Item label="优先级" style={{ marginBottom: 12 }}>
            <Select
              allowClear
              placeholder="全部优先级"
              value={draft.priority_code}
              options={enumToOptions(priorityValueEnum)}
              onChange={(value) => setField('priority_code', value)}
            />
          </Form.Item>
        </div>

        <div data-testid="filter-type">
          <Form.Item label="任务类型" style={{ marginBottom: 12 }}>
            <Select
              allowClear
              placeholder="全部类型"
              value={draft.type_code}
              options={enumToOptions(typeValueEnum)}
              onChange={(value) => setField('type_code', value)}
            />
          </Form.Item>
        </div>

        <div data-testid="filter-project">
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

        <div data-testid="filter-assignee">
          <Form.Item label="处理人" style={{ marginBottom: 12 }}>
            <Select
              allowClear
              showSearch
              filterOption={false}
              placeholder="全部处理人"
              loading={assigneeLoading}
              value={draft.assignee_id}
              options={assigneeOptions}
              onSearch={onAssigneeSearch}
              onChange={(value) => setField('assignee_id', value)}
            />
          </Form.Item>
        </div>

        <Space>
          <Button data-testid="filter-reset" onClick={onReset}>
            重置
          </Button>
          <Button
            data-testid="filter-apply"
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
      <Button data-testid="task-filter-button" icon={<FilterOutlined />}>
        筛选
      </Button>
    </Popover>
  );
}
