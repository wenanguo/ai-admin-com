import { describe, expect, it, vi } from 'vitest';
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

  /**
   * **初始值**（issue #418）：条件从 URL 解析出来 ⇒ 首次挂载就是「已生效」。
   *
   * ⚠️ 草稿也要跟着初始化 ⇒ 打开筛选面板时看到的**就是当前生效的条件**
   *    （否则面板里是空的、而表格已经在筛 ⇒ 用户以为没生效）。
   */
  it('initial：初始的关键词与条件直接生效（草稿也一起）', async () => {
    const { result } = await renderHook(() =>
      useTaskFilters({
        initial: {
          keyword: '需求',
          applied: { status_code: 'in_progress', project_id: 7 },
        },
      }),
    );

    expect(result.current.keyword).toBe('需求');
    expect(result.current.params.title).toBe('需求');
    expect(result.current.applied).toEqual({
      status_code: 'in_progress',
      project_id: 7,
    });
    expect(result.current.draft).toEqual({
      status_code: 'in_progress',
      project_id: 7,
    });
  });

  /**
   * **已生效条件变化时回调**（issue #418）⇒ 工作台据此把条件写回 URL。
   *
   * ⚠️ 只回调**已生效**的（草稿不回调）⇒ URL 上不写还没点「确定」的条件。
   */
  it('onAppliedChange：条件生效后回调（草稿变化不回调）', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() =>
      useTaskFilters({ onAppliedChange }),
    );

    await act(async () => {
      result.current.setDraft({ status_code: 'doing' });
    });
    // 草稿变了 ⇒ **不**回调
    expect(onAppliedChange).not.toHaveBeenCalled();

    await act(async () => {
      result.current.apply();
    });
    expect(onAppliedChange).toHaveBeenCalledTimes(1);
    expect(onAppliedChange).toHaveBeenCalledWith({
      keyword: '',
      applied: { status_code: 'doing' },
    });
  });

  it('onAppliedChange：查询关键词后回调带上新的关键词', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() =>
      useTaskFilters({ onAppliedChange }),
    );

    await act(async () => {
      result.current.setKeyword('部署');
    });
    await act(async () => {
      result.current.query();
    });

    expect(onAppliedChange).toHaveBeenCalledTimes(1);
    expect(onAppliedChange).toHaveBeenCalledWith({
      keyword: '部署',
      applied: {},
    });
  });

  it('onAppliedChange：重置后回调带空条件', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() =>
      useTaskFilters({ onAppliedChange }),
    );

    await act(async () => {
      result.current.setDraft({ status_code: 'doing' });
    });
    await act(async () => {
      result.current.apply();
    });
    await act(async () => {
      result.current.reset();
    });

    expect(onAppliedChange).toHaveBeenLastCalledWith({
      keyword: '',
      applied: {},
    });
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
