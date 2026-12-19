import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * **风险工作台**（issue #433）—— 筛选条件落在 URL 上。
 *
 * 钉死三件事：
 * 1. URL 上的筛选参数被解析成**初始条件**（刷新后条件还在）；
 * 2. **已生效**条件变化 ⇒ 写回 URL（**草稿不写**）；
 * 3. ⚠️ **写回时保留别的参数**。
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
vi.mock('./RiskListView', async () => {
  const { useRiskFilters } = await import('./useRiskFilters');
  return {
    RiskListView: (props: {
      initialFilters?: { keyword?: string; applied?: { status_code?: string } };
      onAppliedChange?: (next: {
        keyword: string;
        applied: { status_code?: string };
      }) => void;
    }) => {
      const filters = useRiskFilters({
        initial: props.initialFilters,
        onAppliedChange: props.onAppliedChange,
      });
      return (
        <div data-testid="risk-list">
          风险列表
          <button
            type="button"
            data-testid="draft-filter"
            onClick={() => filters.setDraft({ status_code: 'identified' })}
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

import { RiskWorkspace } from './RiskWorkspace';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.searchParams = new URLSearchParams('view=list');
});

describe('RiskWorkspace 把筛选条件落在 URL 上（issue #433）', () => {
  it('已生效条件变化 ⇒ 写回 URL，且**保留别的参数**', async () => {
    const { getByTestId } = await render(<RiskWorkspace />);
    await expect.element(getByTestId('risk-list')).toBeVisible();

    await getByTestId('draft-filter').click();
    await getByTestId('apply-filter').click();

    await vi.waitFor(() => {
      expect(mocks.setSearchParams).toHaveBeenCalled();
    });
    const [params, options] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    expect(params?.get('status_code')).toBe('identified');
    expect(params?.get('view')).toBe('list');
    expect(options).toEqual({ replace: true });
  });

  it('URL 上的筛选参数被解析成初始条件（刷新后条件还在）', async () => {
    mocks.searchParams = new URLSearchParams(
      'view=list&title=交付延期&status_code=identified',
    );

    const { getByTestId } = await render(<RiskWorkspace />);
    await expect.element(getByTestId('risk-list')).toBeVisible();

    await getByTestId('draft-filter').click();
    await getByTestId('apply-filter').click();
    await vi.waitFor(() => {
      expect(mocks.setSearchParams).toHaveBeenCalled();
    });
    const [params] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    expect(params?.get('title')).toBe('交付延期');
    expect(params?.get('status_code')).toBe('identified');
  });

  it('草稿变化**不**写 URL', async () => {
    const { getByTestId } = await render(<RiskWorkspace />);
    await expect.element(getByTestId('risk-list')).toBeVisible();

    await getByTestId('draft-filter').click();

    expect(mocks.setSearchParams).not.toHaveBeenCalled();
  });
});
