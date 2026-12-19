import { describe, expect, it } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import { useMilestoneFilters } from './useMilestoneFilters';

/**
 * 里程碑列表的筛选状态（issue #294）。
 *
 * 钉死四件事（各自什么时候**生效**）：
 * 1. 关键词要点「查询」才生效；
 * 2. 筛选条件要点「确定」才生效；
 * 3. 「重置」**立即**生效（草稿与已生效一起清）；
 * 4. 搜索框被清空 ⇒ **已生效的**关键词也一起清（否则表格还在筛，用户以为没生效）。
 *
 * 另外钉一条**本单特有的**：关键词走后端参数 **`name`**（不是 `title`、不是 `keyword`）
 * —— 里程碑列表是**后端分页**，参数名照 `MilestoneListParams` ⇒ 前端不猜语义。
 */
describe('useMilestoneFilters', () => {
  it('关键词要点「查询」才生效', async () => {
    const { result, act } = await renderHook(() => useMilestoneFilters());

    await act(async () => {
      result.current.setKeyword('上线');
    });
    expect(result.current.params.name).toBe('');

    await act(async () => {
      result.current.query();
    });
    expect(result.current.params.name).toBe('上线');
  });

  it('筛选条件要点「确定」才生效', async () => {
    const { result, act } = await renderHook(() => useMilestoneFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'in_progress' });
    });
    expect(result.current.params.status_code).toBeUndefined();

    await act(async () => {
      result.current.apply();
    });
    expect(result.current.params.status_code).toBe('in_progress');
  });

  it('重置立即生效（草稿与已生效一起清）', async () => {
    const { result, act } = await renderHook(() => useMilestoneFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'in_progress' });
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
    const { result, act } = await renderHook(() => useMilestoneFilters());

    await act(async () => {
      result.current.setKeyword('上线');
    });
    await act(async () => {
      result.current.query();
    });
    await act(async () => {
      result.current.clearKeyword();
    });

    expect(result.current.keyword).toBe('');
    expect(result.current.params.name).toBe('');
  });

  it('params = 已生效的筛选 + 已生效的关键词（参数名照后端 API）', async () => {
    const { result, act } = await renderHook(() => useMilestoneFilters());

    await act(async () => {
      result.current.setKeyword('上线');
    });
    await act(async () => {
      result.current.query();
    });
    await act(async () => {
      result.current.setDraft({ status_code: 'done' });
    });
    await act(async () => {
      result.current.apply();
    });

    // ⚠️ 参数名是**后端 API 的名字**（`MilestoneListParams`）：`name` / `status_code`
    expect(result.current.params).toEqual({
      status_code: 'done',
      name: '上线',
    });
  });

  it('查询不动筛选条件', async () => {
    const { result, act } = await renderHook(() => useMilestoneFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'in_progress' });
    });
    await act(async () => {
      result.current.apply();
    });
    await act(async () => {
      result.current.setKeyword('上线');
    });
    await act(async () => {
      result.current.query();
    });

    expect(result.current.params).toEqual({
      status_code: 'in_progress',
      name: '上线',
    });
  });
});

/**
 * **条件落在 URL 上**（issue #433）——
 * `initial`（从 URL 解析出来的初始条件）与 `onAppliedChange`（已生效条件变化时回调）。
 */
describe('useMilestoneFilters · URL 同步（issue #433）', () => {
  it('initial：初始的关键词与条件直接生效（草稿也一起）', async () => {
    const { result } = await renderHook(() =>
      useMilestoneFilters({
        initial: { keyword: '上线', applied: { status_code: 'in_progress' } },
      }),
    );

    expect(result.current.keyword).toBe('上线');
    expect(result.current.params).toEqual({
      status_code: 'in_progress',
      name: '上线',
    });
    expect(result.current.draft).toEqual({ status_code: 'in_progress' });
  });

  it('onAppliedChange：条件生效后回调（草稿变化不回调）', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() =>
      useMilestoneFilters({ onAppliedChange }),
    );

    await act(async () => {
      result.current.setDraft({ status_code: 'in_progress' });
    });
    expect(onAppliedChange).not.toHaveBeenCalled();

    await act(async () => {
      result.current.apply();
    });
    expect(onAppliedChange).toHaveBeenCalledTimes(1);
    expect(onAppliedChange).toHaveBeenCalledWith({
      keyword: '',
      applied: { status_code: 'in_progress' },
    });
  });

  it('onAppliedChange：查询关键词后回调带上新的关键词', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() =>
      useMilestoneFilters({ onAppliedChange }),
    );

    await act(async () => {
      result.current.setKeyword('上线');
    });
    await act(async () => {
      result.current.query();
    });

    expect(onAppliedChange).toHaveBeenCalledWith({ keyword: '上线', applied: {} });
  });
});
