import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * **项目工作台**（issue #433）—— 两个视图共享筛选 + 筛选条件落在 URL 上。
 *
 * 钉死四件事：
 * 1. 两个视图**共用同一份**筛选条件（在列表里改的，卡片视图里也在）；
 * 2. **已生效**条件变化 ⇒ 写回 URL（**草稿不写**）；
 * 3. ⚠️ **写回时保留 `view` 参数**（切视图不丢筛选条件）；
 * 4. URL 上的筛选参数被解析成**初始条件**（刷新后条件还在）。
 */

const mocks = vi.hoisted(() => ({
  searchParams: new URLSearchParams('view=list'),
  setSearchParams: vi.fn(),
}));

vi.mock('@umijs/max', async () => {
  // ⚠️ **有状态的** `useSearchParams` 假实现 ⇒ 切视图真的会换视图
  //    （否则用例只能验「URL 被改了」，验不了「切视图条件不丢」）。
  const React = await import('react');
  return {
    useAccess: () => ({ hasPermission: () => true }),
    useSearchParams: () => {
      const [params, setParams] = React.useState(() =>
        new URLSearchParams(mocks.searchParams.toString()),
      );
      const set = (
        next: URLSearchParams,
        options?: { replace?: boolean },
      ) => {
        mocks.setSearchParams(next, options);
        setParams(new URLSearchParams(next.toString()));
      };
      return [params, set] as const;
    },
  };
});

/**
 * 两个视图的壳：**真实取共享筛选状态** ⇒ 用例能验「两个视图拿到的是同一份」。
 */
vi.mock('./ProjectListView', async () => {
  const { useSharedProjectFilters } = await import('./useSharedProjectFilters');
  return {
    ProjectListView: () => {
      const { filters } = useSharedProjectFilters();
      return (
        <div data-testid="view-list">
          列表
          <span data-testid="list-keyword">{filters.keyword}</span>
          <button
            type="button"
            data-testid="list-set-keyword"
            onClick={() => filters.setKeyword('核心')}
          >
            设关键词
          </button>
          <button
            type="button"
            data-testid="list-query"
            onClick={() => filters.query()}
          >
            查询
          </button>
          <button
            type="button"
            data-testid="list-apply"
            onClick={() => filters.apply()}
          >
            应用条件
          </button>
        </div>
      );
    },
  };
});

vi.mock('./ProjectCardView', async () => {
  const { useSharedProjectFilters } = await import('./useSharedProjectFilters');
  return {
    ProjectCardView: () => {
      const { filters } = useSharedProjectFilters();
      return (
        <div data-testid="view-card">
          卡片
          <span data-testid="card-keyword">{filters.keyword}</span>
          <button
            type="button"
            data-testid="card-query"
            onClick={() => filters.query()}
          >
            查询
          </button>
        </div>
      );
    },
  };
});

import { ProjectWorkspace } from './ProjectWorkspace';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.searchParams = new URLSearchParams('view=list');
});

describe('ProjectWorkspace · 两个视图共享筛选（issue #433）', () => {
  it('在列表里搜的关键词 ⇒ **切到卡片视图还在**（同一份条件）', async () => {
    const { getByTestId, getByText } = await render(<ProjectWorkspace />);
    await expect.element(getByTestId('view-list')).toBeVisible();

    await getByTestId('list-set-keyword').click();
    await getByTestId('list-query').click();
    expect(getByTestId('list-keyword').element().textContent).toBe('核心');

    // 切到卡片视图（点工作台上的 Segmented）
    await getByText('卡片').click();

    await expect.element(getByTestId('view-card')).toBeVisible();
    // ⚠️ 切视图**不丢条件**（Provider 常驻 ⇒ 状态没被卸载）
    expect(getByTestId('card-keyword').element().textContent).toBe('核心');
  });

  it('已生效条件变化 ⇒ 写回 URL，且**保留 view 参数**', async () => {
    const { getByTestId } = await render(<ProjectWorkspace />);
    await expect.element(getByTestId('view-list')).toBeVisible();

    await getByTestId('list-set-keyword').click();
    await getByTestId('list-query').click();
    await getByTestId('list-apply').click();

    await vi.waitFor(() => {
      expect(mocks.setSearchParams).toHaveBeenCalled();
    });
    const [params, options] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    expect(params?.get('keyword')).toBe('核心');
    // ⚠️ `view` 还在 ⇒ 写筛选条件不许把视图参数抹掉
    expect(params?.get('view')).toBe('list');
    expect(options).toEqual({ replace: true });
  });

  it('URL 上的筛选参数被解析成初始条件（刷新后条件还在）', async () => {
    mocks.searchParams = new URLSearchParams(
      'view=list&keyword=核心&status_code=doing',
    );

    const { getByTestId } = await render(<ProjectWorkspace />);
    await expect.element(getByTestId('view-list')).toBeVisible();

    expect(getByTestId('list-keyword').element().textContent).toBe('核心');

    await getByTestId('list-apply').click();
    await vi.waitFor(() => {
      expect(mocks.setSearchParams).toHaveBeenCalled();
    });
    const [params] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    expect(params?.get('keyword')).toBe('核心');
    expect(params?.get('status_code')).toBe('doing');
  });
});
