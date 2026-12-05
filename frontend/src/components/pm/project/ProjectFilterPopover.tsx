import { FilterOutlined } from '@ant-design/icons';
import { Button, Form, Input, Popover, Select, Space } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssigneeOption } from '../columns/assigneeOptions';
import { loadAssigneeOptions } from '../columns/assigneeOptions';
import type { ProjectFilterValues } from './useProjectFilters';

/**
 * 项目列表的筛选面板（工具栏上的「筛选」按钮点开的那一列字段）。
 *
 * ⚠️ **这是从任务列表复制来的**（`../task/TaskFilterPopover.tsx`）——改动前先看那份。
 *
 * ## 字段：**只有 4 个**（状态 / 优先级 / 负责人 / 编码）
 *
 * ⚠️ **不多不少**（issue #293 的验收第 5 条）：这 4 个就是 `filterProjects.ts`
 *    白名单里**除 `name` 之外**的全部字段 ⇒ 加一个少一个都会让筛选范围与改造前不一致。
 *    `name` 由**关键词**覆盖（关键词命中名称**或**编码）⇒ 不在面板里。
 *
 * ⚠️ **面板是草稿态**：改字段只动 `draft`，点「确定」才真正生效（父级调 `apply`）。
 *    点「重置」则**立即**清空草稿与已生效（父级调 `reset`）。
 *
 * ⚠️ **选项不许复制**：状态/优先级用现有的 valueEnum；负责人用远程搜索
 *    （与任务列表的「处理人」同一套 `loadAssigneeOptions`）。
 */
export interface ProjectFilterPopoverProps {
  /** 面板里的草稿条件（还没生效） */
  draft: ProjectFilterValues;
  onDraftChange(next: ProjectFilterValues): void;
  /** 点「确定」⇒ 把草稿变成已生效 */
  onApply(): void;
  /** 点「重置」⇒ 草稿与已生效一起清（立即生效） */
  onReset(): void;
  statusValueEnum: Record<string, { text: string }>;
  priorityValueEnum: Record<string, { text: string }>;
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

export function ProjectFilterPopover(props: ProjectFilterPopoverProps) {
  const {
    draft,
    onDraftChange,
    onApply,
    onReset,
    statusValueEnum,
    priorityValueEnum,
  } = props;

  const [open, setOpen] = useState(false);
  const [ownerOptions, setOwnerOptions] = useState<AssigneeOption[]>([]);
  const [ownerLoading, setOwnerLoading] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const setField = useCallback(
    <K extends keyof ProjectFilterValues>(
      key: K,
      value: ProjectFilterValues[K],
    ) => {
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
        <div data-testid="project-filter-status">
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

        <div data-testid="project-filter-priority">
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

        <div data-testid="project-filter-owner">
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

        {/*
          编码：**文本框**（不是下拉）——
          ⚠️ `code` 在 `filterProjects.ts` 里属于 LIKE 字段 ⇒ 语义是「包含」
             ⇒ 用文本框才表达得出来（下拉只能选一个现成的值）。
        */}
        <div data-testid="project-filter-code">
          <Form.Item label="编码" style={{ marginBottom: 12 }}>
            <Input
              allowClear
              placeholder="按编码包含"
              value={draft.code}
              onChange={(event) => setField('code', event.target.value)}
            />
          </Form.Item>
        </div>

        <Space>
          <Button data-testid="project-filter-reset" onClick={onReset}>
            重置
          </Button>
          <Button
            data-testid="project-filter-apply"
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
      <Button data-testid="project-filter-button" icon={<FilterOutlined />}>
        筛选
      </Button>
    </Popover>
  );
}
