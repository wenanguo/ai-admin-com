import { SearchOutlined } from '@ant-design/icons';
import { Button, Input, Space } from 'antd';
import { MilestoneFilterPopover } from './MilestoneFilterPopover';
import type { MilestoneFilterValues } from './useMilestoneFilters';

/**
 * 里程碑列表的工具栏：**搜索框 + 查询 + 筛选**。
 *
 * ⚠️ **这是从任务列表复制来的**（`../task/TaskToolbar.tsx`）——改动前先看那份。
 *
 * ⚠️ **为什么搜索与筛选分成两个按钮**（与任务列表同一口径）：
 * - 「查询」只管**关键词**（点按钮或回车才生效）；
 * - 「筛选」管**其它条件**（点开面板 → 选 → 点「确定」才生效）。
 * 两类条件的生效时机不同 ⇒ 不揉成一个「搜索」按钮（揉在一起 ⇒ 用户不知道
 * 改的是关键词还是条件 ⇒ 「查出来的结果不对」）。
 */
export interface MilestoneToolbarProps {
  /** 搜索框里的草稿关键词（还没生效） */
  keyword: string;
  onKeywordChange(next: string): void;
  /** 点「查询」/ 回车 ⇒ 把关键词应用上去 */
  onQuery(): void;
  /** 点搜索框的「×」⇒ 草稿与已生效的关键词一起清 */
  onClearKeyword(): void;
  /** 筛选面板里的草稿条件（还没生效） */
  draft: MilestoneFilterValues;
  onDraftChange(next: MilestoneFilterValues): void;
  /** 点「确定」⇒ 把筛选条件应用上去 */
  onApplyFilters(): void;
  /** 点「重置」⇒ 草稿与已生效一起清（立即生效） */
  onResetFilters(): void;
  statusValueEnum: Record<string, { text: string }>;
}

export function MilestoneToolbar(props: MilestoneToolbarProps) {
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
  } = props;

  return (
    <Space size={8}>
      <Input
        data-testid="milestone-search-input"
        allowClear
        prefix={<SearchOutlined />}
        placeholder="搜索里程碑名称"
        aria-label="搜索里程碑名称"
        style={{ width: 220 }}
        value={keyword}
        onChange={(event) => onKeywordChange(event.target.value)}
        onPressEnter={onQuery}
        onClear={onClearKeyword}
      />
      <Button data-testid="milestone-query-button" type="primary" onClick={onQuery}>
        查询
      </Button>
      <MilestoneFilterPopover
        draft={draft}
        onDraftChange={onDraftChange}
        onApply={onApplyFilters}
        onReset={onResetFilters}
        statusValueEnum={statusValueEnum}
      />
    </Space>
  );
}
