import { describe, expect, it } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import { useProjectFilters } from './useProjectFilters';

/**
 * 项目列表的筛选状态（issue #293）。
 *
 * 钉死四件事（各自什么时候**生效**）：
 * 1. 关键词要点「查询」才生效；
 * 2. 筛选条件要点「确定」才生效；
 * 3. 「重置」**立即**生效（草稿与已生效一起清）；
 * 4. 搜索框被清空 ⇒ **已生效的**关键词也一起清（否则表格还在筛，用户以为没生效）。
 *
 * 另外钉一条**本单特有的**：关键词走自己的参数 key（`keyword`），
 * **不与**筛选面板里的 `code` 条件打架（两个都叫 `code` 的话，后写的把先写的顶掉）。
 */
describe('useProjectFilters', () => {
  it('关键词要点「查询」才生效', async () => {
    const { result, act } = await renderHook(() => useProjectFilters());

    await act(async () => {
      result.current.setKeyword('AIPM');
    });
    expect(result.current.params.keyword).toBe('');

    await act(async () => {
      result.current.query();
    });
    expect(result.current.params.keyword).toBe('AIPM');
  });

  it('筛选条件要点「确定」才生效', async () => {
    const { result, act } = await renderHook(() => useProjectFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'planning' });
    });
    expect(result.current.params.status_code).toBeUndefined();

    await act(async () => {
      result.current.apply();
    });
    expect(result.current.params.status_code).toBe('planning');
  });

  it('重置立即生效（草稿与已生效一起清）', async () => {
    const { result, act } = await renderHook(() => useProjectFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'planning' });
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
    const { result, act } = await renderHook(() => useProjectFilters());

    await act(async () => {
      result.current.setKeyword('AIPM');
    });
    await act(async () => {
      result.current.query();
    });
    await act(async () => {
      result.current.clearKeyword();
    });

    expect(result.current.keyword).toBe('');
    expect(result.current.params.keyword).toBe('');
  });

  it('params = 已生效的筛选 + 已生效的关键词', async () => {
    const { result, act } = await renderHook(() => useProjectFilters());

    await act(async () => {
      result.current.setKeyword('AIPM');
    });
    await act(async () => {
      result.current.query();
    });
    await act(async () => {
      result.current.setDraft({ owner_id: 7 });
    });
    await act(async () => {
      result.current.apply();
    });

    expect(result.current.params).toEqual({ keyword: 'AIPM', owner_id: 7 });
  });

  it('查询不动筛选条件', async () => {
    const { result, act } = await renderHook(() => useProjectFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'planning' });
    });
    await act(async () => {
      result.current.apply();
    });
    await act(async () => {
      result.current.setKeyword('AIPM');
    });
    await act(async () => {
      result.current.query();
    });

    expect(result.current.params).toEqual({
      keyword: 'AIPM',
      status_code: 'planning',
    });
  });

  it('关键词不与面板里的「编码」条件打架（各走各的参数 key）', async () => {
    const { result, act } = await renderHook(() => useProjectFilters());

    await act(async () => {
      result.current.setKeyword('AIPM');
    });
    await act(async () => {
      result.current.query();
    });
    await act(async () => {
      result.current.setDraft({ code: 'CORE' });
    });
    await act(async () => {
      result.current.apply();
    });

    // ⚠️ 两个都在，**互不覆盖**（共用一个 key 的话，后写的把先写的顶掉）
    expect(result.current.params.keyword).toBe('AIPM');
    expect(result.current.params.code).toBe('CORE');
  });
});

/**
 * **条件落在 URL 上 · 两个视图共用一份**（issue #433）。
 */
describe('useProjectFilters · URL 同步与共用（issue #433）', () => {
  it('initial：初始的关键词与条件直接生效（草稿也一起）', async () => {
    const { result } = await renderHook(() =>
      useProjectFilters({
        initial: {
          keyword: 'AIPM',
          applied: { status_code: 'doing', owner_id: 7 },
        },
      }),
    );

    expect(result.current.keyword).toBe('AIPM');
    expect(result.current.params).toEqual({
      keyword: 'AIPM',
      status_code: 'doing',
      owner_id: 7,
    });
    expect(result.current.draft).toEqual({
      status_code: 'doing',
      owner_id: 7,
    });
  });

  it('onAppliedChange：条件生效后回调（草稿变化不回调）', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() =>
      useProjectFilters({ onAppliedChange }),
    );

    await act(async () => {
      result.current.setDraft({ status_code: 'doing' });
    });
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

  it('applyValues：直接应用一份条件（草稿与已生效一起换 ⇒ 立即生效）', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() =>
      useProjectFilters({ onAppliedChange }),
    );

    await act(async () => {
      result.current.applyValues({ status_code: 'done', priority_code: 'P0' });
    });

    expect(result.current.applied).toEqual({
      status_code: 'done',
      priority_code: 'P0',
    });
    expect(result.current.draft).toEqual({
      status_code: 'done',
      priority_code: 'P0',
    });
    expect(result.current.params.status_code).toBe('done');
    expect(onAppliedChange).toHaveBeenCalledWith({
      keyword: '',
      applied: { status_code: 'done', priority_code: 'P0' },
    });
  });
});
