import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * 风险列表的**接线**测试（真实组件 + 真实 ProTable + 假后端）（issue #295）。
 *
 * ⚠️ **风险的筛选在后端跑**（`request={requestRisks}` 是后端分页）
 *    ⇒ 本测试断言的是「**参数有没有按后端 API 的名字送到后端**」，
 *      而不是「表格有没有被本地过滤掉」⇒ 假后端按收到的参数过滤，
 *      行数的变化就成了「参数名对了」的证据。
 *
 * 钉死七件事：
 * 1. 工具栏上有「搜索框（**右侧放大镜按钮**）+ 筛选」（**没有**独立的「查询」按钮 —— issue #342）；
 * 2. **ProTable 自带的查询表单没了**（搜索与筛选收进工具栏了）；
 * 3. 打字**不**发请求；点右侧放大镜后才发，且带上 `title`；
 * 4. 筛选「确定」才应用 ⇒ 请求带上 `category_code` / `project_id`；
 * 5. 搜索框的「×」**立刻**清掉已生效的关键词；
 * 6. ⚠️ **页签限定的 `project_id` 不许丢**（丢了就会显示全部项目的风险）；
 * 7. ⚠️ **热力图格子的过滤不许丢**（`probability` / `impact`）。
 */

const mocks = vi.hoisted(() => ({
  listRisks: vi.fn(),
  getDictDataByType: vi.fn(),
  listProjects: vi.fn(),
  listUsers: vi.fn(),
  /** 批量删除调它（issue #472）—— 入参是**裸数组** */
  deleteRisks: vi.fn(),
  /** 权限判断（可控 ⇒ 能验「没权限时那个按钮**不出现**」） */
  hasPermission: vi.fn<(code: string) => boolean>(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
  useModel: () => ({ initialState: {}, setInitialState: vi.fn() }),
}));

vi.mock('@/services/api/pm/risk', () => ({
  listRisks: mocks.listRisks,
  // ⚠️ 详情抽屉的「刷新」按钮会调它（issue #433）—— 本用例不点那个按钮
  getRiskDetail: vi.fn(),
  createRisk: vi.fn(),
  updateRisk: vi.fn(),
  deleteRisks: mocks.deleteRisks,
  /** 导入导出（issue #434）—— 这些用例不碰它们 */
  exportRisks: vi.fn(),
  importRisks: vi.fn(),
  downloadRiskTemplate: vi.fn(),
}));

vi.mock('@/services/api/pm/project', () => ({
  listProjects: mocks.listProjects,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { RiskListView } from './RiskListView';

/** 两条风险：分类/状态/负责人/项目各不相同（筛选参数一改就能看出差别）。 */
const RISKS = [
  {
    id: 1,
    title: '第三方接口交付延期',
    project_id: 1,
    category_code: 'schedule',
    status_code: 'identified',
    owner_id: 1,
    probability: 3,
    impact: 5,
    score: 15,
  },
  {
    id: 2,
    title: '合规审计不通过',
    project_id: 2,
    category_code: 'compliance',
    status_code: 'mitigating',
    owner_id: 2,
    probability: 2,
    impact: 2,
    score: 4,
  },
];

/** 侧载的项目列表（列里显示项目名 + 筛选面板的「所属项目」候选都来自它） */
const PROJECTS = [
  { id: 1, name: 'AIPM 核心项目' },
  { id: 2, name: 'AIPM 扩展项目' },
];

function setup() {
  // ⚠️ 默认**全部有权限**（issue #433 的「没权限」用例会自己改）
  mocks.hasPermission.mockReturnValue(true);
  mocks.deleteRisks.mockReset();
  mocks.deleteRisks.mockResolvedValue({ data: null, success: true });
  /*
    假后端：按**收到的参数**过滤 ⇒ 行数的变化就是「参数名对了」的证据。
    ⚠️ 关键词按「包含」过滤（后端 `title` 是 LIKE）· 其余按「相等」过滤。
    ⚠️ 这个 mock **同时**服务两处调用：
       - 表格的请求（`page_size` = 10）
       - 热力图的全量侧载（`page_size` = 100）
  */
  mocks.listRisks.mockImplementation(
    async (params: {
      title?: string;
      project_id?: number;
      category_code?: string;
      status_code?: string;
      owner_id?: number;
      probability?: number;
      impact?: number;
    }) => {
      const items = RISKS.filter((risk) => {
        if (params.title && !risk.title.includes(params.title)) return false;
        if (params.project_id && risk.project_id !== params.project_id)
          return false;
        if (params.category_code && risk.category_code !== params.category_code)
          return false;
        if (params.status_code && risk.status_code !== params.status_code)
          return false;
        if (params.owner_id && risk.owner_id !== params.owner_id) return false;
        if (params.probability && risk.probability !== params.probability)
          return false;
        if (params.impact && risk.impact !== params.impact) return false;
        return true;
      });
      return { code: 0, data: { items, total: items.length } };
    },
  );
  mocks.listProjects.mockImplementation(async () => ({
    code: 0,
    data: { items: PROJECTS, total: PROJECTS.length },
  }));
  mocks.listUsers.mockResolvedValue({
    code: 0,
    data: {
      items: [
        { id: 1, name: '张三', username: 'zhangsan' },
        { id: 2, name: '李四', username: 'lisi' },
      ],
      total: 2,
    },
  });
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_risk_category'
        ? [
            { dict_value: 'schedule', dict_label: '进度', list_class: 'primary' },
            {
              dict_value: 'compliance',
              dict_label: '合规',
              list_class: 'danger',
            },
          ]
        : dictType === 'module_pm_risk_status'
          ? [
              {
                dict_value: 'identified',
                dict_label: '已识别',
                list_class: 'info',
              },
              {
                dict_value: 'mitigating',
                dict_label: '缓解中',
                list_class: 'warning',
              },
            ]
          : [],
  }));
  // 字典缓存是模块级且**没有 TTL** ⇒ 不清的话前一个用例的空结果会毒化后一个
  clearDictOptionsCache();
}

async function renderList(props?: { projectId?: number; embedded?: boolean }) {
  return render(<RiskListView {...props} />);
}

/** 当前表格里的**数据行**（antd 的表头行不算） */
function dataRows(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll('.ant-table-tbody tr.ant-table-row'),
  );
}

/** 在搜索框里填一个关键词（antd 受控输入 ⇒ 得走原生 setter） */
async function typeKeyword(
  input: HTMLInputElement,
  text: string,
): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )?.set;
  setter?.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * **表格**的请求参数（最近一次）。
 *
 * ⚠️ `listRisks` 被调了两次：一次是热力图的全量侧载（`page_size` = 100），
 *    一次是表格的请求（`page_size` = 10）⇒ 只认后者。
 */
function lastRequest(): Record<string, unknown> {
  const calls = mocks.listRisks.mock.calls.filter(
    (call) => (call[0] as { page_size?: number })?.page_size === 10,
  );
  return (calls[calls.length - 1]?.[0] ?? {}) as Record<string, unknown>;
}

/** 在筛选面板的某个下拉里选一个候选（面板在 portal 里 ⇒ 按文案找选项） */
async function pickFilterOption(
  fieldTestId: string,
  optionText: string,
): Promise<void> {
  const combo = document.querySelector(
    `[data-testid="${fieldTestId}"] input[role="combobox"]`,
  );
  expect(combo, `筛选面板里没有 ${fieldTestId} 的下拉`).toBeTruthy();
  combo?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await vi.waitFor(() => {
    expect(document.querySelector('.ant-select-dropdown')).toBeTruthy();
  });

  const dropdown = document.querySelector('.ant-select-dropdown');
  const option = Array.from(
    dropdown?.querySelectorAll('.ant-select-item-option') ?? [],
  ).find((item) => item.textContent?.trim() === optionText);
  expect(option, `下拉里没有「${optionText}」`).toBeTruthy();
  option?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

/**
 * 搜索框里那个真正的 `<input>`。
 *
 * ⚠️ **issue #342**：`Input.Search` 会把 `data-*` 属性放到**根节点**上
 *    （antd 的 `pickAttrs(restProps, { data: true })`）⇒ `getByTestId` 拿到的是
 *    外层那个 `div` ⇒ 要往里找一层才是输入框。
 */
function searchInput(root: Element): HTMLInputElement {
  const input = root.querySelector('input');
  if (!input) throw new Error('搜索框里没有 input');
  return input as HTMLInputElement;
}

describe('RiskListView 的工具栏', () => {
  it('有搜索框（右侧放大镜）与筛选、没有独立的「查询」按钮；ProTable 自带的查询表单不见了', async () => {
    setup();
    const { getByTestId } = await renderList();

    await expect.element(getByTestId('risk-search-input')).toBeVisible();
    // ⚠️ issue #342：独立的「查询」按钮没了 ⇒ 职责由**右侧那个放大镜**接管
    await expect.element(getByTestId('risk-search-button')).toBeVisible();
    expect(
      document.querySelector('[data-testid="risk-query-button"]'),
    ).toBeNull();
    await expect.element(getByTestId('risk-filter-button')).toBeVisible();

    // ⚠️ 查询表单（ProTable 自带的那一整块）不该在了
    expect(document.querySelector('.ant-pro-query-filter')).toBeNull();
  });

  it('「新增」按钮仍在工具栏的右侧，权限判断没变', async () => {
    setup();
    const { getByTestId, getByText } = await renderList();

    const createButton = getByText('新增').element();
    const search = getByTestId('risk-search-input').element();

    // 两者在**同一行**（ProTable 工具栏行的右半边）⇒ 找共同的祖先
    const row = search.closest('.ant-pro-table-list-toolbar-right');
    expect(row, '表格上方没有工具栏行的右半边').toBeTruthy();
    expect(row?.contains(createButton)).toBe(true);

    // 「新增」在搜索框**之后**（= 右侧）
    expect(
      Boolean(
        search.compareDocumentPosition(createButton) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });

  it('打字不发请求；点右侧放大镜后才发，且带上 title', async () => {
    setup();
    const { getByTestId } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });
    const callsBefore = mocks.listRisks.mock.calls.length;

    const input = searchInput(getByTestId('risk-search-input').element());
    await typeKeyword(input, '交付延期');

    // ⚠️ 打字过程中**不**生效（还没点右侧的放大镜）⇒ 一个请求都不该多
    expect(mocks.listRisks.mock.calls.length).toBe(callsBefore);

    await getByTestId('risk-search-button').click();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(1);
    });
    expect(dataRows()[0].textContent).toContain('第三方接口交付延期');
    // 参数名照后端 API（`RiskListParams.title`）
    expect(lastRequest().title).toBe('交付延期');
  });

  it('搜索框的「×」立刻清掉已生效的关键词', async () => {
    setup();
    const { getByTestId } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    const input = searchInput(getByTestId('risk-search-input').element());
    await typeKeyword(input, '交付延期');
    await getByTestId('risk-search-button').click();
    await vi.waitFor(() => {
      expect(dataRows().length).toBe(1);
    });

    // ⚠️ antd 的清除按钮有值时才可见；用 class 定位（aria-label 是本地化的）
    const clearIcon = document.querySelector('.ant-input-clear-icon');
    expect(clearIcon, '搜索框没有清除按钮').toBeTruthy();
    clearIcon?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // **立刻**恢复全部（不只是清空输入框）
    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });
    expect(lastRequest().title).toBeUndefined();
  });

  it('筛选面板：选分类点「确定」才带上 category_code', async () => {
    setup();
    const { getByTestId } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    await getByTestId('risk-filter-button').click();
    await expect.element(getByTestId('risk-filter-category')).toBeVisible();

    await pickFilterOption('risk-filter-category', '合规');

    // ⚠️ 还没点「确定」⇒ 请求参数里**不该**有 category_code
    expect(lastRequest().category_code).toBeUndefined();

    await getByTestId('risk-filter-apply').click();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(1);
    });
    expect(dataRows()[0].textContent).toContain('合规审计不通过');
    expect(lastRequest().category_code).toBe('compliance');
  });

  it('筛选面板：选「所属项目」点「确定」才带上 project_id', async () => {
    setup();
    const { getByTestId } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    await getByTestId('risk-filter-button').click();
    await pickFilterOption('risk-filter-project', 'AIPM 扩展项目');

    expect(lastRequest().project_id).toBeUndefined();

    await getByTestId('risk-filter-apply').click();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(1);
    });
    expect(dataRows()[0].textContent).toContain('合规审计不通过');
    expect(lastRequest().project_id).toBe(2);
  });

  it('⚠️ 页签限定的 project_id 不许丢（丢了会显示全部项目的风险）', async () => {
    setup();
    await renderList({ projectId: 7 });

    // ⚠️ 假后端按 project_id 过滤 ⇒ 项目 7 名下**没有**风险 ⇒ 表格是空的
    //    （这本身就是「页签限定生效了」的证据：丢了 project_id 就会是 2 行）
    await vi.waitFor(() => {
      expect(lastRequest().project_id).toBe(7);
    });
    expect(dataRows().length).toBe(0);
  });

  it('⚠️ 页签限定的 project_id 不许被筛选面板顶掉', async () => {
    setup();
    const { getByTestId } = await renderList({ projectId: 7 });

    await vi.waitFor(() => {
      expect(lastRequest().project_id).toBe(7);
    });

    await getByTestId('risk-filter-button').click();
    await pickFilterOption('risk-filter-project', 'AIPM 扩展项目');
    await getByTestId('risk-filter-apply').click();

    // ⚠️ 页签限定**优先** ⇒ 请求里仍然是 7（不是筛选面板选的 2）
    await vi.waitFor(() => {
      expect(lastRequest().project_id).toBe(7);
    });
  });

  it('⚠️ 热力图格子的过滤不许丢（probability / impact）', async () => {
    setup();
    await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    // 点「概率 3 × 影响 5」那一格
    const cell = document.querySelector('[data-risk-cell="3-5"]');
    expect(cell, '热力图上没有 3-5 那一格').toBeTruthy();
    cell?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(1);
    });
    expect(lastRequest().probability).toBe(3);
    expect(lastRequest().impact).toBe(5);
  });
});

/**
 * **详情页的页签里不套白卡**（issue #336 · 人拍板的方案「乙」）。
 *
 * ⚠️ **判据是显式的 `embedded` prop**（不是「有没有 projectId」）：
 *    详情页里三个视图**都不套白卡** ⇒ 三个视图**一致**；
 *    独立页**保持现状**（仍有白卡）。
 */
describe('RiskListView · 详情页的页签（issue #336）', () => {
  it('embedded：ProTable 不再包那张 ProCard（没有白卡）', async () => {
    setup();
    const { container } = await renderList({ embedded: true });

    expect(
      container.querySelector('.ant-pro-card'),
      '详情页的页签里不该有白卡（否则三个视图不一致）',
    ).toBeFalsy();
  });

  it('不传 embedded：仍有白卡（独立页保持现状）', async () => {
    setup();
    const { container } = await renderList();

    expect(
      container.querySelector('.ant-pro-card'),
      '独立页的白卡被这次改动波及了',
    ).toBeTruthy();
  });
});

/**
 * **「详情」按钮与只读抽屉**（issue #433）。
 *
 * 钉死两件事：
 * 1. 有 `module_pm_risk:pm_risk:detail` 权限 ⇒ 操作列有「详情」按钮
 *    ⇒ 点它打开**只读**抽屉（一个可编辑控件都没有）；
 * 2. **没权限 ⇒ 整个按钮不渲染**（不是 disabled）。
 */
describe('RiskListView 的「详情」按钮（issue #433）', () => {
  /** 操作列里的「详情」按钮（可能有好几个 · 一行一个） */
  function detailButtons(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll('button')).filter(
      (button) => button.textContent?.trim() === '详情',
    );
  }

  it('有 `…:detail` 权限 ⇒ 有「详情」按钮 ⇒ 点开是**只读**抽屉', async () => {
    setup();
    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    const buttons = detailButtons(container);
    expect(buttons.length, '操作列里没有「详情」按钮').toBeGreaterThan(0);

    buttons[0].click();

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="risk-detail-drawer"]'),
        '点了「详情」却没打开抽屉',
      ).toBeTruthy();
    });

    // ⚠️ **只读** ⇒ **详情区**里一个可编辑控件都没有
    //    （⭐ issue #591：评论并进抽屉 ⇒ 抽屉里多了一个评论输入框）
    const drawer = document.querySelector<HTMLElement>(
      '[data-testid="risk-detail-drawer"]',
    );
    const details = drawer?.querySelector<HTMLElement>(
      '[data-testid="risk-detail-details"]',
    );
    expect(details?.querySelectorAll('input').length).toBe(0);
    expect(details?.querySelectorAll('textarea').length).toBe(0);
    expect(details?.querySelectorAll('select').length).toBe(0);
  });

  it('没有 `…:detail` 权限 ⇒ 整个按钮**不渲染**（不是 disabled）', async () => {
    setup();
    // 只给别的权限（**不给** detail）⇒ 典型的「有 update 没 detail」那种角色
    mocks.hasPermission.mockImplementation(
      (code) => code !== 'module_pm_risk:pm_risk:detail',
    );

    const { container } = await renderList();

    await vi.waitFor(() => {
      expect(dataRows().length).toBe(2);
    });

    expect(
      detailButtons(container).length,
      '没 `…:detail` 权限却出现了「详情」按钮 ⇒ 点了就报错',
    ).toBe(0);
    expect(document.querySelector('[data-testid="risk-detail-drawer"]')).toBeNull();
  });
});

/**
 * **批量删除**（issue #472）。
 *
 * 风险列表是**后端分页** ⇒ 批量删除后要**刷新列表**；
 * 删完还要**重拉热力图**（热力图统计的是全量风险）。
 */
describe('RiskListView 的批量删除（issue #472）', () => {
  /** 表头的「全选」勾选框 */
  function selectAllCheckbox(): HTMLInputElement | null {
    return document.querySelector<HTMLInputElement>(
      '.ant-table-thead .ant-checkbox-input',
    );
  }

  /** 二次确认弹层里的「删除」按钮（别与行内的「删除」链接按钮混淆） */
  function popconfirmOkButton(): HTMLButtonElement | undefined {
    const pop = document.querySelector('.ant-popconfirm');
    return Array.from(pop?.querySelectorAll('button') ?? []).find(
      (button) => button.textContent?.replace(/\s/g, '') === '删除',
    );
  }

  async function waitForRows(count: number) {
    await vi.waitFor(() => {
      expect(dataRows().length).toBe(count);
    });
  }

  it('未勾选时按钮不出现；勾选后出现且确认文案带数量', async () => {
    setup();
    const { getByText } = await renderList();
    await waitForRows(2);

    expect(
      Array.from(document.querySelectorAll('button')).some(
        (button) => button.textContent?.replace(/\s/g, '') === '批量删除',
      ),
    ).toBe(false);

    selectAllCheckbox()?.click();

    const batchButton = await getByText('批量删除');
    await expect.element(batchButton).toBeVisible();

    await batchButton.click();
    await vi.waitFor(() => {
      const pop = document.querySelector('.ant-popconfirm');
      expect(pop?.textContent ?? '').toContain('确认删除选中的 2 条风险');
    });
  });

  it('确认 ⇒ 调 deleteRisks(裸数组) + 列表刷新 + 勾选清空', async () => {
    setup();
    const { getByText } = await renderList();
    await waitForRows(2);

    const callsBefore = mocks.listRisks.mock.calls.length;

    selectAllCheckbox()?.click();
    await getByText('批量删除').click();
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-popconfirm')).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.deleteRisks).toHaveBeenCalledWith([1, 2]);
    });
    await vi.waitFor(() => {
      expect(mocks.listRisks.mock.calls.length).toBeGreaterThan(callsBefore);
    });
    await vi.waitFor(() => {
      expect(
        Array.from(document.querySelectorAll('button')).some(
          (button) => button.textContent?.trim() === '批量删除',
        ),
      ).toBe(false);
    });
  });

  it('没有 `:delete` 权限 ⇒ 「批量删除」按钮不渲染', async () => {
    setup();
    mocks.hasPermission.mockImplementation(
      (code: string) => code !== 'module_pm_risk:pm_risk:delete',
    );
    await renderList();
    await waitForRows(2);

    selectAllCheckbox()?.click();

    await vi.waitFor(() => {
      expect(
        Array.from(document.querySelectorAll('button')).some(
          (button) => button.textContent?.trim() === '批量删除',
        ),
      ).toBe(false);
    });
    expect(
      Array.from(document.querySelectorAll('button')).some(
        (button) => button.textContent?.replace(/\s/g, '') === '批量删除',
      ),
    ).toBe(false);
  });
});

/**
 * **「AI 给建议」入口**（issue #523）——
 *
 * ⭐ AI 要的是**一个项目**的上下文 ⇒ ⇒ 入口**只在项目详情页的页签**里出现
 * （独立页 `/pm/risk` · 全部项目 ⇒ 不给这个入口）。
 * ⛔ 没有 `…:create` 权限 ⇒ **整个按钮不渲染**（不是 disabled）。
 */
describe('RiskListView 的「AI 给建议」入口（issue #523）', () => {
  it('项目详情页的页签（传了 projectId）⇒ 工具栏有「AI 给建议」', async () => {
    setup();
    const { getByTestId } = await renderList({ projectId: 1, embedded: true });
    await expect
      .element(getByTestId('risk-ai-suggest-button'))
      .toBeVisible();
  });

  it('独立页（不传 projectId）⇒ 没有这个入口', async () => {
    setup();
    await renderList();
    expect(
      document.querySelector('[data-testid="risk-ai-suggest-button"]'),
    ).toBeNull();
  });

  it('没有 `…:create` 权限 ⇒ 按钮整个不渲染', async () => {
    setup();
    mocks.hasPermission.mockImplementation(
      (code: string) => code !== 'module_pm_risk:pm_risk:create',
    );
    await renderList({ projectId: 1, embedded: true });
    expect(
      document.querySelector('[data-testid="risk-ai-suggest-button"]'),
    ).toBeNull();
  });
});

/**
 * **「所属项目」列**（issue #683）——
 *
 * 人 2026-12-28 原话：「项目详情里面的 里程碑，任务，风险 这三个列表里面都有
 * 所属项目列，作为在当前项目下，这一列应该隐藏，只保留单独点击进去的列表界面」
 *
 * ⇒ **项目详情页签**（传了 `projectId`）里**没有**这一列；
 * ⇒ **独立列表页**（不传 `projectId`）**保留**。
 */
describe('RiskListView 的「所属项目」列（issue #683）', () => {
  /** 表头里的列名（按 DOM 顺序） */
  function headers(container: HTMLElement): string[] {
    return Array.from(container.querySelectorAll('.ant-table-thead th')).map(
      (th) => th.textContent?.trim() ?? '',
    );
  }

  it('项目详情模式（传了 projectId）：表头里**没有**「所属项目」', async () => {
    setup();
    const { container } = await renderList({ projectId: 7 });

    expect(
      headers(container).join('|'),
      '详情页签里不该有「所属项目」列（当前就在这个项目下 ⇒ 冗余）',
    ).not.toContain('所属项目');
  });

  it('独立页（不传 projectId）：表头里**有**「所属项目」', async () => {
    setup();
    const { container } = await renderList();

    expect(
      headers(container).join('|'),
      '独立页要保留「所属项目」列（那里能看到跨项目的行）',
    ).toContain('所属项目');
  });
});
