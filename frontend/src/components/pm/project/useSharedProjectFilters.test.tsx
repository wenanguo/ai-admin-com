import { describe, expect, it, vi } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import type { ReactNode } from 'react';
import type { ProjectOut } from '@/services/api/pm/project';
import {
  SharedProjectFiltersProvider,
  useSharedProjectFilters,
} from './useSharedProjectFilters';

/**
 * **项目两个视图共享的筛选状态**（issue #433）的单测。
 *
 * 钉死四件事：
 * 1. Provider 给的**初始条件**直接生效（从 URL 解析出来的）；
 * 2. **已生效**条件变化时回调 `onAppliedChange`（草稿变化不回调）；
 * 3. `filterProjects` 是**绑定好的那一个** ⇒ 列表视图与卡片视图
 *    用**同一份条件** + **同一份数据集** ⇒ 结果必然相同；
 * 4. 没有 Provider 时（视图被单独渲染）⇒ 兜底一份本地的，不崩。
 */
describe('useSharedProjectFilters（两个视图共享的筛选状态）', () => {
  /** 三条项目 */
  const projects = [
    { id: 1, name: '部署服务', code: 'DEPLOY', status_code: 'doing' },
    { id: 2, name: '写文档', code: 'DOC', status_code: 'todo' },
    { id: 3, name: '部署脚本', code: 'SCRIPT', status_code: 'done' },
  ] as unknown as ProjectOut[];

  it('初始条件直接生效（从 URL 解析出来的）', async () => {
    const { result } = await renderHook(() => useSharedProjectFilters(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SharedProjectFiltersProvider
          initial={{
            keyword: '部署',
            applied: { status_code: 'doing' },
          }}
        >
          {children}
        </SharedProjectFiltersProvider>
      ),
    });

    expect(result.current.filters.keyword).toBe('部署');
    expect(result.current.filters.applied).toEqual({ status_code: 'doing' });
    // 草稿也一起初始化 ⇒ 打开筛选面板看到的就是当前生效的条件
    expect(result.current.filters.draft).toEqual({ status_code: 'doing' });
    expect(result.current.params).toMatchObject({
      keyword: '部署',
      status_code: 'doing',
    });
  });

  it('已生效条件变化时回调（草稿变化不回调）', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() => useSharedProjectFilters(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SharedProjectFiltersProvider onAppliedChange={onAppliedChange}>
          {children}
        </SharedProjectFiltersProvider>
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

  it('filterProjects 绑定的是共享条件 ⇒ 两个视图的结果必然相同', async () => {
    const { result, act } = await renderHook(() => useSharedProjectFilters(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SharedProjectFiltersProvider>
          {children}
        </SharedProjectFiltersProvider>
      ),
    });

    // 未筛选 ⇒ 全部
    expect(result.current.filterProjects(projects)).toHaveLength(3);

    await act(async () => {
      result.current.filters.setDraft({ status_code: 'doing' });
    });
    await act(async () => {
      result.current.filters.apply();
    });

    const filtered = result.current.filterProjects(projects);
    expect(filtered.map((project) => project.id)).toEqual([1]);
    expect(result.current.params).toMatchObject({ status_code: 'doing' });
  });

  /**
   * **关键词口径以列表视图的并集为准**（issue #433）——
   * 命中「名称」**或**「编码」都算命中（`filterProjects` 两次调用取并集）。
   */
  it('关键词命中名称或编码都算命中（并集口径 · 卡片视图不再自己那套）', async () => {
    const { result, act } = await renderHook(() => useSharedProjectFilters(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SharedProjectFiltersProvider>
          {children}
        </SharedProjectFiltersProvider>
      ),
    });

    await act(async () => {
      result.current.filters.setKeyword('部署');
    });
    await act(async () => {
      result.current.filters.query();
    });
    expect(result.current.filterProjects(projects).map((p) => p.id)).toEqual([
      1, 3,
    ]);

    // 命中**编码**也算
    await act(async () => {
      result.current.filters.setKeyword('SCRIPT');
    });
    await act(async () => {
      result.current.filters.query();
    });
    expect(result.current.filterProjects(projects).map((p) => p.id)).toEqual([3]);
  });

  it('没有 Provider 时兜底一份本地的（视图能单独渲染）', async () => {
    const { result } = await renderHook(() => useSharedProjectFilters());

    expect(result.current.filters.applied).toEqual({});
    expect(result.current.filterProjects(projects)).toHaveLength(3);
  });
});
