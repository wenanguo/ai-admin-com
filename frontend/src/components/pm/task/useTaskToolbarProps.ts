import type { DictOption } from '@/components/pm/useDictOptions';
import { toValueEnum } from '@/components/pm/toValueEnum';
import type { ProjectOption } from '@/components/pm/useProjectNames';
import type { TaskToolbarProps } from './TaskToolbar';
import type { UseTaskFilters } from './useTaskFilters';

/**
 * **任务工具栏的 props**（issue #418）—— 列表 / 看板 / 甘特**共用同一份**。
 *
 * ## 为什么抽出来
 *
 * 三个视图都要挂**同一个** `TaskToolbar`（搜索框 + 筛选面板）
 * ⇒ 若每个视图各写一遍「把筛选状态接到工具栏上」，
 * 迟早有一处漏接（那个视图就搜不了）⇒ 抽成一个 hook ⇒ **只可能接错一次**。
 *
 * ⚠️ **`filters` 由调用方传**（而不是 hook 内部去取）：
 *    一个视图里**只能有一份**筛选状态（工具栏的操作与数据过滤必须是同一份）
 *    ⇒ 视图自己从共享 hook 取一次，再传进来。
 *
 * ⚠️ **选项（字典 / 项目）也由调用方给** —— 各视图的数据来源不同
 *    （列表自己取字典 + 侧载项目；甘特从 `useGanttTasks` 拿项目选项；
 *    看板从 `useProjectNames` 拿）⇒ 但**面板本身是同一个组件**。
 */
export function useTaskToolbarProps(options: {
  /** 共享的筛选状态（工具栏的操作对象） */
  filters: UseTaskFilters;
  /** 状态字典选项 */
  statusOptions: DictOption[];
  /** 优先级字典选项 */
  priorityOptions: DictOption[];
  /** 任务类型字典选项 */
  typeOptions: DictOption[];
  /** 项目下拉选项（侧载） */
  projectOptions: ProjectOption[];
}): TaskToolbarProps {
  const { filters, statusOptions, priorityOptions, typeOptions, projectOptions } =
    options;

  return {
    keyword: filters.keyword,
    onKeywordChange: filters.setKeyword,
    onQuery: filters.query,
    onClearKeyword: filters.clearKeyword,
    draft: filters.draft,
    onDraftChange: filters.setDraft,
    onApplyFilters: filters.apply,
    onResetFilters: filters.reset,
    statusValueEnum: toValueEnum(statusOptions),
    priorityValueEnum: toValueEnum(priorityOptions),
    typeValueEnum: toValueEnum(typeOptions),
    projectOptions,
  };
}
