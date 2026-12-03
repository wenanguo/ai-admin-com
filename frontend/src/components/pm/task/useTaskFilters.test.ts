import { describe, expect, it } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import { useTaskFilters } from './useTaskFilters';

/**
 * 任务列表的筛选状态。
 *
 * 钉死四件事（各自什么时候**生效**）：
 * 1. 关键词要点「查询」才生效；
 * 2. 筛选条件要点「确定」才生效；
 * 3. 「重置」**立即**生效（草稿与已生效一起清）；
 * 4. 搜索框被清空 ⇒ **已生效的**关键词也一起清（否则表格还在筛，用户以为没生效）。
 */
describe('useTaskFilters', () => {
  it('关键词要点「查询」才生效', async () => {
    const { result, act } = await renderHook(() => useTaskFilters());

    await act(async () => {
      result.current.setKeyword('部署');
    });
    expect(result.current.params.title).toBe('');

    await act(async () => {
      result.current.query();
    });
    expect(result.current.params.title).toBe('部署');
  });

  it('筛选条件要点「确定」才生效', async () => {
    const { result, act } = await renderHook(() => useTaskFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'doing' });
    });
    expect(result.current.params.status_code).toBeUndefined();

    await act(async () => {
      result.current.apply();
    });
    expect(result.current.params.status_code).toBe('doing');
  });

  it('重置立即生效（草稿与已生效一起清）', async () => {
    const { result, act } = await renderHook(() => useTaskFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'doing' });
    });
    await act(async () => {
      result.current.apply();
    });
    await act(async () => {
      result.current.reset();
    });

    expect(result.current.draft).toEqual({});
    expect(result.current.applied).toEqual({});
    expect(result.current.params.status_code).toBeUndefined();
  });

  it('清空搜索框会同时清掉已生效的关键词', async () => {
    const { result, act } = await renderHook(() => useTaskFilters());

    await act(async () => {
      result.current.setKeyword('部署');
    });
    await act(async () => {
      result.current.query();
    });
    await act(async () => {
      result.current.clearKeyword();
    });

    expect(result.current.keyword).toBe('');
    expect(result.current.params.title).toBe('');
  });

  it('params = 已生效的筛选 + 已生效的关键词', async () => {
    const { result, act } = await renderHook(() => useTaskFilters());

    await act(async () => {
      result.current.setKeyword('x');
    });
    await act(async () => {
      result.current.query();
    });
    await act(async () => {
      result.current.setDraft({ assignee_id: 7 });
    });
    await act(async () => {
      result.current.apply();
    });

    expect(result.current.params).toEqual({ title: 'x', assignee_id: 7 });
  });

  it('查询不动筛选条件', async () => {
    const { result, act } = await renderHook(() => useTaskFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'doing' });
    });
    await act(async () => {
      result.current.apply();
    });
    await act(async () => {
      result.current.setKeyword('x');
    });
    await act(async () => {
      result.current.query();
    });

    expect(result.current.params).toEqual({ title: 'x', status_code: 'doing' });
  });
});
