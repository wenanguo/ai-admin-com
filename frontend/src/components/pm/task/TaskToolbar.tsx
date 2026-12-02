import { SearchOutlined } from '@ant-design/icons';
import { Button, Input, Space } from 'antd';
import { TaskFilterPopover } from './TaskFilterPopover';
import type { TaskFilterValues } from './useTaskFilters';

/**
 * 任务列表的工具栏：**搜索框 + 查询 + 筛选**。
 *
 * ⚠️ **为什么搜索与筛选分成两个按钮**：
 * - 「查询」只管**标题关键词**（点按钮或回车才生效）；
 * - 「筛选」管**其它条件**（点开面板 → 选 → 点「确定」才生效）。
 * 两类条件的生效时机不同 ⇒ 不揉成一个「搜索」按钮（揉在一起 ⇒ 用户不知道
 * 改的是关键词还是条件 ⇒ 「查出来的结果不对」）。
 */
export interface TaskToolbarProps {
  /** 搜索框里的草稿关键词（还没生效） */
  keyword: string;
  onKeywordChange(next: string): void;
  /** 点「查询」/ 回车 ⇒ 把关键词应用上去 */
  onQuery(): void;
  /** 点搜索框的「×」⇒ 草稿与已生效的关键词一起清 */
  onClearKeyword(): void;
  /** 筛选面板里的草稿条件（还没生效） */
  draft: TaskFilterValues;
  onDraftChange(next: TaskFilterValues): void;
  /** 点「确定」⇒ 把筛选条件应用上去 */
  onApplyFilters(): void;
  /** 点「重置」⇒ 草稿与已生效一起清（立即生效） */
  onResetFilters(): void;
  statusValueEnum: Record<string, { text: string }>;
  priorityValueEnum: Record<string, { text: string }>;
  typeValueEnum: Record<string, { text: string }>;
  projectOptions: { label: string; value: number }[];
}

export function TaskToolbar(props: TaskToolbarProps) {
  const {
    keyword,
    onKeywordChange,
    onQuery,
    onClearKeyword,
    draft,
    onDraftChange,
    onApplyFilters,
    onResetFilters,
    statusValueEnum,
    priorityValueEnum,
    typeValueEnum,
    projectOptions,
  } = props;

  return (
    <Space size={8}>
      <Input
        data-testid="task-search-input"
        allowClear
        prefix={<SearchOutlined />}
        placeholder="搜索任务标题"
        style={{ width: 220 }}
        value={keyword}
        onChange={(event) => onKeywordChange(event.target.value)}
        onPressEnter={onQuery}
        onClear={onClearKeyword}
      />
      <Button data-testid="task-query-button" type="primary" onClick={onQuery}>
        查询
      </Button>
      <TaskFilterPopover
        draft={draft}
        onDraftChange={onDraftChange}
        onApply={onApplyFilters}
        onReset={onResetFilters}
        statusValueEnum={statusValueEnum}
        priorityValueEnum={priorityValueEnum}
        typeValueEnum={typeValueEnum}
        projectOptions={projectOptions}
      />
    </Space>
  );
}
