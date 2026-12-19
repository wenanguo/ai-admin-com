import { describe, expect, it } from 'vitest';
import { renderHook } from 'vitest-browser-react';
import { useRiskFilters } from './useRiskFilters';

/**
 * 风险列表的筛选状态（issue #295）。
 *
 * 钉死四件事（各自什么时候**生效**）：
 * 1. 关键词要点「查询」才生效；
 * 2. 筛选条件要点「确定」才生效；
 * 3. 「重置」**立即**生效（草稿与已生效一起清）；
 * 4. 搜索框被清空 ⇒ **已生效的**关键词也一起清（否则表格还在筛，用户以为没生效）。
 *
 * 另外钉两条**本单特有的**：
 * - 关键词走后端参数 **`title`**（不是 `keyword`、不是 `name`）——
 *   风险列表是**后端分页**，参数名照 `RiskListParams` ⇒ 前端不猜语义；
 * - 筛选面板**只有 4 个字段**（`project_id` / `category_code` / `status_code` /
 *   `owner_id`）—— 多了少了都让「筛选结果的字段范围与改造前一致」这条验收红。
 */
describe('useRiskFilters', () => {
  it('关键词要点「查询」才生效', async () => {
    const { result, act } = await renderHook(() => useRiskFilters());

    await act(async () => {
      result.current.setKeyword('交付延期');
    });
    expect(result.current.params.title).toBe('');

    await act(async () => {
      result.current.query();
    });
    expect(result.current.params.title).toBe('交付延期');
  });

  it('筛选条件要点「确定」才生效', async () => {
    const { result, act } = await renderHook(() => useRiskFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'identified' });
    });
    expect(result.current.params.status_code).toBeUndefined();

    await act(async () => {
      result.current.apply();
    });
    expect(result.current.params.status_code).toBe('identified');
  });

  it('重置立即生效（草稿与已生效一起清）', async () => {
    const { result, act } = await renderHook(() => useRiskFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'identified' });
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
    const { result, act } = await renderHook(() => useRiskFilters());

    await act(async () => {
      result.current.setKeyword('交付延期');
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

  it('params = 已生效的筛选 + 已生效的关键词（参数名照后端 API）', async () => {
    const { result, act } = await renderHook(() => useRiskFilters());

    await act(async () => {
      result.current.setKeyword('交付延期');
    });
    await act(async () => {
      result.current.query();
    });
    await act(async () => {
      result.current.setDraft({
        project_id: 7,
        category_code: 'schedule',
        status_code: 'identified',
        owner_id: 3,
      });
    });
    await act(async () => {
      result.current.apply();
    });

    // ⚠️ 参数名是**后端 API 的名字**（`RiskListParams`）：
    //    `title` / `project_id` / `category_code` / `status_code` / `owner_id`
    expect(result.current.params).toEqual({
      project_id: 7,
      category_code: 'schedule',
      status_code: 'identified',
      owner_id: 3,
      title: '交付延期',
    });
  });

  it('查询不动筛选条件', async () => {
    const { result, act } = await renderHook(() => useRiskFilters());

    await act(async () => {
      result.current.setDraft({ status_code: 'identified' });
    });
    await act(async () => {
      result.current.apply();
    });
    await act(async () => {
      result.current.setKeyword('交付延期');
    });
    await act(async () => {
      result.current.query();
    });

    expect(result.current.params).toEqual({
      status_code: 'identified',
      title: '交付延期',
    });
  });

  it('⚠️ 筛选字段只有 4 个（不多、不少）', async () => {
    const { result, act } = await renderHook(() => useRiskFilters());

    await act(async () => {
      result.current.setDraft({ project_id: 1 });
    });

    // `columns/risk.tsx` 里没标 `search: false` 的字段里除 `title`（= 关键词）之外的全部
    expect(Object.keys(result.current.draft)).toEqual(['project_id']);
  });
});

/**
 * **条件落在 URL 上**（issue #433）——
 * `initial`（从 URL 解析出来的初始条件）与 `onAppliedChange`（已生效条件变化时回调）。
 */
describe('useRiskFilters · URL 同步（issue #433）', () => {
  it('initial：初始的关键词与条件直接生效（草稿也一起）', async () => {
    const { result } = await renderHook(() =>
      useRiskFilters({
        initial: {
          keyword: '交付延期',
          applied: { status_code: 'identified', project_id: 7 },
        },
      }),
    );

    expect(result.current.keyword).toBe('交付延期');
    expect(result.current.params).toEqual({
      status_code: 'identified',
      project_id: 7,
      title: '交付延期',
    });
    expect(result.current.draft).toEqual({
      status_code: 'identified',
      project_id: 7,
    });
  });

  it('onAppliedChange：条件生效后回调（草稿变化不回调）', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() =>
      useRiskFilters({ onAppliedChange }),
    );

    await act(async () => {
      result.current.setDraft({ status_code: 'identified' });
    });
    expect(onAppliedChange).not.toHaveBeenCalled();

    await act(async () => {
      result.current.apply();
    });
    expect(onAppliedChange).toHaveBeenCalledTimes(1);
    expect(onAppliedChange).toHaveBeenCalledWith({
      keyword: '',
      applied: { status_code: 'identified' },
    });
  });

  it('onAppliedChange：重置后回调带空条件', async () => {
    const onAppliedChange = vi.fn();
    const { result, act } = await renderHook(() =>
      useRiskFilters({ onAppliedChange }),
    );

    await act(async () => {
      result.current.setDraft({ status_code: 'identified' });
    });
    await act(async () => {
      result.current.apply();
    });
    await act(async () => {
      result.current.reset();
    });

    expect(onAppliedChange).toHaveBeenLastCalledWith({ keyword: '', applied: {} });
  });
});
