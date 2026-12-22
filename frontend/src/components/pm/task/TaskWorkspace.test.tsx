import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * 任务工作台（issue #272 · #282）。
 *
 * 「任务管理」标题挪到了**表格上方那一行**（列表视图 = ProTable 的 `headerTitle`）
 * ⇒ 工作台自己**不再**写这个标题 ⇒ 同一个标题只出现一次。
 *
 * #282：**视图切换器**（列表 / 看板 / 甘特）也从工作台**挪进了各个视图**
 * （列表 = 工具栏行末尾；看板 / 甘特 = 卡片标题行右侧）
 * ⇒ 工作台上**不该再有**切换器 ⇒ 页面上只有一个切换器。
 *
 * ⚠️ 三个视图组件在这里被 mock 掉 ⇒ 这个用例只盯**工作台自己那部分**
 *    （切换器落在哪由各视图的用例 + playwright 的真浏览器用例盯）。
 */

const mocks = vi.hoisted(() => ({
  searchParams: new URLSearchParams('view=list'),
  setSearchParams: vi.fn(),
  /** 视图组件收到的 `onViewChange`（好让用例能「点一下切换器」） */
  onViewChange: undefined as ((next: string) => void) | undefined,
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: () => true }),
  useSearchParams: () => [mocks.searchParams, mocks.setSearchParams],
}));

/** 三个视图的壳：把收到的 props 摊在 DOM 上（好断言） */
vi.mock('./TaskListView', async () => {
  // ⚠️ **真实取共享筛选状态**（issue #418）——
  //    这个壳能点「应用条件」⇒ 用例能验「已生效条件变化 ⇒ 写回 URL」。
  const { useSharedTaskFilters } = await import('./useSharedTaskFilters');
  return {
    TaskListView: (props: {
      view: string;
      onViewChange: (next: string) => void;
      embedded?: boolean;
      focusTaskId?: number | null;
    }) => {
      mocks.onViewChange = props.onViewChange;
      const { filters } = useSharedTaskFilters();
      return (
        <div
          data-testid="view-list"
          data-view={props.view}
          data-embedded={String(props.embedded)}
          data-focus-task-id={String(props.focusTaskId ?? '')}
        >
          列表
          <button
            type="button"
            data-testid="draft-shared-filter"
            onClick={() => filters.setDraft({ status_code: 'in_progress' })}
          >
            改草稿
          </button>
          <button
            type="button"
            data-testid="apply-shared-filter"
            onClick={() => filters.apply()}
          >
            应用条件
          </button>
        </div>
      );
    },
  };
});

vi.mock('./TaskBoard', () => ({
  TaskBoard: (props: {
    view: string;
    onViewChange: (next: string) => void;
    embedded?: boolean;
  }) => {
    mocks.onViewChange = props.onViewChange;
    return (
      <div
        data-testid="view-board"
        data-view={props.view}
        data-embedded={String(props.embedded)}
      >
        看板
      </div>
    );
  },
}));

vi.mock('./TaskGantt', () => ({
  TaskGantt: (props: {
    view: string;
    onViewChange: (next: string) => void;
    embedded?: boolean;
  }) => {
    mocks.onViewChange = props.onViewChange;
    return (
      <div
        data-testid="view-gantt"
        data-view={props.view}
        data-embedded={String(props.embedded)}
      >
        甘特
      </div>
    );
  },
}));

/**
 * **树视图**（issue #492）—— 这里只关心工作台把它接上（渲染本身由
 * `TaskTreeView.test.tsx` 把守）⇒ 换成空壳。
 */
vi.mock('./TaskTreeView', () => ({
  TaskTreeView: (props: {
    view: string;
    onViewChange: (next: string) => void;
    embedded?: boolean;
  }) => {
    mocks.onViewChange = props.onViewChange;
    return (
      <div
        data-testid="view-tree"
        data-view={props.view}
        data-embedded={String(props.embedded)}
      >
        树
      </div>
    );
  },
}));

import { TaskWorkspace } from './TaskWorkspace';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('TaskWorkspace 的顶部那一行', () => {
  it('工作台自己不写「任务管理」标题，也不渲染切换器', async () => {
    const { container, getByTestId } = await render(<TaskWorkspace />);

    // 视图还在（列表/看板/甘特）
    await expect.element(getByTestId('view-list')).toBeVisible();

    // ⚠️ **工作台自己不再有标题** ⇒ 标题挪到表格上方那一行了
    //    （同一个标题出现两次 = 用户看到两个「任务管理」）
    expect(container.textContent).not.toContain('任务管理');

    // ⚠️ **工作台也不再渲染切换器**（#282：它搬进各个视图了）
    //    ⇒ 页面上两个切换器 = 用户不知道该点哪个
    expect(container.querySelector('.ant-segmented')).toBeFalsy();
  });
});

/**
 * 工作台现在只管两件事：**当前是哪个视图** + **切视图**。
 *
 * ⇒ 视图组件得拿到 `view`（切换器要知道选中的是哪一项）
 *   与 `onViewChange`（点了要能切）。
 */
describe('TaskWorkspace 把视图状态传给视图组件', () => {
  it('当前视图传下去了（切换器知道选中的是哪一项）', async () => {
    const { getByTestId } = await render(<TaskWorkspace />);

    await expect.element(getByTestId('view-list')).toBeVisible();
    // `?view=list` ⇒ 列表视图拿到的就是 list
    expect(getByTestId('view-list').element().getAttribute('data-view')).toBe(
      'list',
    );
  });

  it('切视图只改 URL（replace）⇒ 不重新取数', async () => {
    const { getByTestId } = await render(<TaskWorkspace />);
    await expect.element(getByTestId('view-list')).toBeVisible();

    // 模拟「切换器点了看板」⇒ 工作台把它接到了 `changeView`
    mocks.onViewChange?.('board');

    expect(mocks.setSearchParams).toHaveBeenCalledTimes(1);
    const [params, options] = mocks.setSearchParams.mock.calls[0];
    expect(params.get('view')).toBe('board');
    // ⚠️ `replace` ⇒ 切视图不往浏览器历史里塞垃圾
    expect(options).toEqual({ replace: true });
  });
});

/**
 * **「嵌在详情页页签里」这个标记要传给三个视图**（issue #336）。
 *
 * ⚠️ **判据是显式的 `embedded` prop**（不是「有没有 projectId」）
 *    ⇒ 工作台必须把它**原样传下去**⇒ 视图才知道该不该套白卡。
 */
describe('TaskWorkspace 把「嵌在页签里」传给视图', () => {
  it('embedded 传下去了（详情页里三个视图都不套白卡）', async () => {
    const { getByTestId } = await render(<TaskWorkspace embedded />);

    await expect.element(getByTestId('view-list')).toBeVisible();
    expect(
      getByTestId('view-list').element().getAttribute('data-embedded'),
    ).toBe('true');
  });

  it('不传 embedded 时是 undefined（独立页保持现状·仍有白卡）', async () => {
    const { getByTestId } = await render(<TaskWorkspace />);

    await expect.element(getByTestId('view-list')).toBeVisible();
    expect(
      getByTestId('view-list').element().getAttribute('data-embedded'),
    ).toBe('undefined');
  });
});

/**
 * **筛选条件落在 URL 上**（issue #418）—— 工作台这一层负责。
 *
 * 钉死三件事：
 * 1. URL 上的筛选参数被解析成**初始条件**（刷新后条件还在）；
 * 2. **已生效**条件变化 ⇒ 写回 URL；
 * 3. ⚠️ **写回时保留 `view`**（否则切视图就把筛选条件弄丢了）。
 */
describe('TaskWorkspace 把筛选条件落在 URL 上（issue #418）', () => {
  it('已生效条件变化 ⇒ 写回 URL，且**保留 view 参数**', async () => {
    const { getByTestId } = await render(<TaskWorkspace />);
    await expect.element(getByTestId('view-list')).toBeVisible();

    // 点视图壳上的「改草稿」→「应用条件」⇒ 已生效条件变了
    await getByTestId('draft-shared-filter').click();
    await getByTestId('apply-shared-filter').click();

    await vi.waitFor(() => {
      expect(mocks.setSearchParams).toHaveBeenCalled();
    });
    const [params, options] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    // ⚠️ **view 还在**（验收口径：写回筛选条件不许把视图参数抹掉）
    expect(params?.get('view')).toBe('list');
    expect(params?.get('status_code')).toBe('in_progress');
    // `replace` ⇒ 不往浏览器历史里塞垃圾
    expect(options).toEqual({ replace: true });
  });

  it('URL 上的筛选参数被解析成初始条件（刷新后条件还在）', async () => {
    mocks.searchParams = new URLSearchParams(
      'view=list&title=需求&status_code=in_progress',
    );

    const { getByTestId } = await render(<TaskWorkspace />);
    await expect.element(getByTestId('view-list')).toBeVisible();

    // 点「改草稿」→「应用条件」⇒ 写回的 URL 里**带着**从 URL 解析出来的那个条件
    // ⇒ 说明初始条件真的进了共享状态（而不是被重置成空）
    await getByTestId('draft-shared-filter').click();
    await getByTestId('apply-shared-filter').click();
    await vi.waitFor(() => {
      expect(mocks.setSearchParams).toHaveBeenCalled();
    });
    const [params] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    expect(params?.get('title')).toBe('需求');
  });
});

/**
 * **通知跳转的落点**（issue #435）。
 *
 * 通知面板点一条「任务」类通知 ⇒ 跳到 `/pm/task?task_id=<id>`
 * ⇒ 工作台得把那个 id 读出来交给列表视图（让它自动打开那条任务的详情抽屉）。
 */
describe('TaskWorkspace 认 URL 上的 task_id（issue #435）', () => {
  it('URL 上的 task_id 传给了列表视图', async () => {
    mocks.searchParams = new URLSearchParams('view=list&task_id=12');

    const { getByTestId } = await render(<TaskWorkspace />);
    await expect.element(getByTestId('view-list')).toBeVisible();

    expect(
      getByTestId('view-list').element().getAttribute('data-focus-task-id'),
    ).toBe('12');
  });

  it('URL 上没有 task_id 时不自动开抽屉', async () => {
    mocks.searchParams = new URLSearchParams('view=list');

    const { getByTestId } = await render(<TaskWorkspace />);
    await expect.element(getByTestId('view-list')).toBeVisible();

    expect(
      getByTestId('view-list').element().getAttribute('data-focus-task-id'),
    ).toBe('');
  });
});

/**
 * **树视图**（issue #492）—— 第四个视图。
 *
 * 钉死两件事：
 * 1. **`?view=tree` 能打开树视图**（`parseTaskView` 认 `tree`）
 *    ⇒ 否则切到树视图后**刷新就退回列表**、`?view=tree` 深链接打不开；
 * 2. **embedded 标记也传下去**（详情页里不套白卡）。
 */
describe('TaskWorkspace 认 URL 上的 view=tree（issue #492）', () => {
  it('?view=tree ⇒ 挂的是树视图', async () => {
    mocks.searchParams = new URLSearchParams('view=tree');

    const { getByTestId } = await render(<TaskWorkspace />);
    await expect.element(getByTestId('view-tree')).toBeVisible();

    expect(getByTestId('view-tree').element().getAttribute('data-view')).toBe(
      'tree',
    );
  });

  it('?view=tree ⇒ embedded 也传下去（详情页里不套白卡）', async () => {
    mocks.searchParams = new URLSearchParams('view=tree');

    const { getByTestId } = await render(<TaskWorkspace embedded />);
    await expect.element(getByTestId('view-tree')).toBeVisible();

    expect(
      getByTestId('view-tree').element().getAttribute('data-embedded'),
    ).toBe('true');
  });

  it('认不出来的 view ⇒ 退回列表（别挂一个不存在的视图）', async () => {
    mocks.searchParams = new URLSearchParams('view=nope');

    const { getByTestId } = await render(<TaskWorkspace />);
    await expect.element(getByTestId('view-list')).toBeVisible();
  });
});
