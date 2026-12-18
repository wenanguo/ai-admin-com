import { describe, expect, it, vi } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import type { TaskOut } from '@/services/api/pm/task';
import type { ReactNode } from 'react';
import {
  SharedTaskFiltersProvider,
  useSharedTaskFilters,
} from './useSharedTaskFilters';

/**
 * **共享筛选状态**（issue #418）的单测。
 *
 * 钉死四件事：
 * 1. Provider 给的**初始条件**直接生效（从 URL 解析出来的）；
 * 2. **已生效**条件变化时回调 `onAppliedChange`（草稿变化不回调）；
 * 3. `filterTasks` 是**绑定好的那一个** ⇒ 用它过滤出来的结果
 *    与 `filterTasks(tasks, params)` **完全一致**
 *    （⇒ 三个视图的过滤口径必然相同）；
 * 4. 没有 Provider 时（视图被单独渲染）⇒ 兜底一份本地的，不崩。
 */
describe('useSharedTaskFilters（共享筛选状态）', () => {
  /** 三条任务 */
  const tasks = [
    { id: 1, title: '部署服务', status_code: 'doing', project_id: 1 },
    { id: 2, title: '写文档', status_code: 'todo', project_id: 1 },
    { id: 3, title: '部署脚本', status_code: 'done', project_id: 2 },
  ] as unknown as TaskOut[];

  it('初始条件直接生效（从 URL 解析出来的）', async () => {
    const { result } = await renderHook(() => useSharedTaskFilters(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SharedTaskFiltersProvider
          initial={{
            keyword: '需求',
            applied: { status_code: 'doing' },
          }}
        >
          {children}
        </SharedTaskFiltersProvider>
      ),
    });

    expect(result.current.filters.keyword).toBe('需求');
    expect(result.current.filters.applied).toEqual({ status_code: 'doing' });
    // 草稿也一起初始化 ⇒ 打开筛选面板看到的就是当前生效的条件
    expect(result.current.filters.draft).toEqual({ status_code: 'doing' });
    expect(result.current.params.title).toBe('需求');
  });

  it('已生效条件变化时回调（草稿变化不回调）', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() => useSharedTaskFilters(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SharedTaskFiltersProvider onAppliedChange={onAppliedChange}>
          {children}
        </SharedTaskFiltersProvider>
      ),
    });

    await act(async () => {
      result.current.filters.setDraft({ status_code: 'doing' });
    });
    // 草稿变了 ⇒ **不**回调（URL 上不写还没点「确定」的条件）
    expect(onAppliedChange).not.toHaveBeenCalled();

    await act(async () => {
      result.current.filters.apply();
    });
    expect(onAppliedChange).toHaveBeenCalledTimes(1);
    expect(onAppliedChange).toHaveBeenCalledWith({
      keyword: '',
      applied: { status_code: 'doing' },
    });
  });

  it('filterTasks 绑定的是共享条件 ⇒ 结果与条件一致', async () => {
    const { result, act } = await renderHook(() => useSharedTaskFilters(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SharedTaskFiltersProvider>
          {children}
        </SharedTaskFiltersProvider>
      ),
    });

    // 未筛选 ⇒ 全部
    expect(result.current.filterTasks(tasks)).toHaveLength(3);

    await act(async () => {
      result.current.filters.setDraft({ status_code: 'doing' });
    });
    await act(async () => {
      result.current.filters.apply();
    });

    const filtered = result.current.filterTasks(tasks);
    expect(filtered.map((task) => task.id)).toEqual([1]);
    // 与 params 一致（视图喂给 filterTasks 的就是这份条件）
    expect(result.current.params).toMatchObject({ status_code: 'doing' });
  });

  it('没有 Provider 时兜底一份本地的（视图能单独渲染）', async () => {
    const { result } = await renderHook(() => useSharedTaskFilters());

    expect(result.current.filters.applied).toEqual({});
    expect(result.current.filterTasks(tasks)).toHaveLength(3);
  });
});
