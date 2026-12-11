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
vi.mock('./TaskListView', () => ({
  TaskListView: (props: {
    view: string;
    onViewChange: (next: string) => void;
    embedded?: boolean;
  }) => {
    mocks.onViewChange = props.onViewChange;
    return (
      <div
        data-testid="view-list"
        data-view={props.view}
        data-embedded={String(props.embedded)}
      >
        列表
      </div>
    );
  },
}));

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
