import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * **里程碑工作台**（issue #433）—— 筛选条件落在 URL 上。
 *
 * 钉死三件事：
 * 1. URL 上的筛选参数被解析成**初始条件**（刷新后条件还在）；
 * 2. **已生效**条件变化 ⇒ 写回 URL（**草稿不写**）；
 * 3. ⚠️ **写回时保留别的参数**（`view` 等）⇒ 不把别的参数弄丢。
 */

const mocks = vi.hoisted(() => ({
  searchParams: new URLSearchParams('view=list'),
  setSearchParams: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: () => true }),
  useSearchParams: () => [mocks.searchParams, mocks.setSearchParams],
}));

/** 列表视图的壳：把收到的 props 摊在 DOM 上（好断言） */
vi.mock('./MilestoneListView', async () => {
  // ⚠️ **真实取筛选状态** —— 这个壳能点「应用条件」⇒ 用例能验「已生效条件变化 ⇒ 写回 URL」。
  const { useMilestoneFilters } = await import('./useMilestoneFilters');
  return {
    MilestoneListView: (props: {
      initialFilters?: { keyword?: string; applied?: { status_code?: string } };
      onAppliedChange?: (next: {
        keyword: string;
        applied: { status_code?: string };
      }) => void;
    }) => {
      const filters = useMilestoneFilters({
        initial: props.initialFilters,
        onAppliedChange: props.onAppliedChange,
      });
      return (
        <div data-testid="milestone-list">
          里程碑列表
          <button
            type="button"
            data-testid="draft-filter"
            onClick={() => filters.setDraft({ status_code: 'in_progress' })}
          >
            改草稿
          </button>
          <button
            type="button"
            data-testid="apply-filter"
            onClick={() => filters.apply()}
          >
            应用条件
          </button>
        </div>
      );
    },
  };
});

import { MilestoneWorkspace } from './MilestoneWorkspace';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.searchParams = new URLSearchParams('view=list');
});

describe('MilestoneWorkspace 把筛选条件落在 URL 上（issue #433）', () => {
  it('已生效条件变化 ⇒ 写回 URL，且**保留别的参数**', async () => {
    const { getByTestId } = await render(<MilestoneWorkspace />);
    await expect.element(getByTestId('milestone-list')).toBeVisible();

    await getByTestId('draft-filter').click();
    await getByTestId('apply-filter').click();

    await vi.waitFor(() => {
      expect(mocks.setSearchParams).toHaveBeenCalled();
    });
    const [params, options] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    expect(params?.get('status_code')).toBe('in_progress');
    // ⚠️ `view` 还在 ⇒ 写筛选条件不许把别的参数抹掉
    expect(params?.get('view')).toBe('list');
    // `replace` ⇒ 不往浏览器历史里塞垃圾
    expect(options).toEqual({ replace: true });
  });

  it('URL 上的筛选参数被解析成初始条件（刷新后条件还在）', async () => {
    mocks.searchParams = new URLSearchParams(
      'view=list&name=上线&status_code=in_progress',
    );

    const { getByTestId } = await render(<MilestoneWorkspace />);
    await expect.element(getByTestId('milestone-list')).toBeVisible();

    // 点「改草稿」→「应用条件」⇒ 写回的 URL 里**带着**从 URL 解析出来的那个条件
    await getByTestId('draft-filter').click();
    await getByTestId('apply-filter').click();
    await vi.waitFor(() => {
      expect(mocks.setSearchParams).toHaveBeenCalled();
    });
    const [params] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    expect(params?.get('name')).toBe('上线');
    expect(params?.get('status_code')).toBe('in_progress');
  });

  it('草稿变化**不**写 URL（URL 上只有「真的在筛」的东西）', async () => {
    const { getByTestId } = await render(<MilestoneWorkspace />);
    await expect.element(getByTestId('milestone-list')).toBeVisible();

    await getByTestId('draft-filter').click();

    expect(mocks.setSearchParams).not.toHaveBeenCalled();
  });
});
