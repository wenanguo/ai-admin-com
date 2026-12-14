import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * ⚠️ 必须 mock 掉用户 service：
 * `RiskFilterPopover` → `../columns/assigneeOptions` → 用户 service → `@umijs/max`
 * ⇒ 真实模块把 picomatch/readdirp 拖进浏览器包 ⇒ browser 模式下 `process is not defined`。
 */
const mocks = vi.hoisted(() => ({ listUsers: vi.fn() }));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { RiskToolbar } from './RiskToolbar';

const baseProps = {
  keyword: '',
  onKeywordChange: () => {},
  onQuery: () => {},
  onClearKeyword: () => {},
  draft: {},
  onDraftChange: () => {},
  onApplyFilters: () => {},
  onResetFilters: () => {},
  projectOptions: [{ label: 'AIPM 核心项目', value: 1 }],
  categoryValueEnum: { schedule: { text: '进度' } },
  statusValueEnum: { identified: { text: '已识别' } },
};

/**
 * 搜索框里那个真正的 `<input>`。
 *
 * ⚠️ **issue #342**：`Input.Search` 会把 `data-*` 属性放到**根节点**上
 *    （antd 的 `pickAttrs(restProps, { data: true })`）⇒ `getByTestId` 拿到的是
 *    外层那个 `div` ⇒ 要往里找一层才是输入框。
 */
function searchInput(root: HTMLElement): HTMLInputElement {
  const input = root.querySelector('input');
  if (!input) throw new Error('搜索框里没有 input');
  return input as HTMLInputElement;
}

/**
 * 风险列表的工具栏（issue #295 · #342）。
 *
 * 钉死工具栏的控件与它们的**生效时机**：
 * - **右侧的放大镜按钮** / 回车 ⇒ 走 `onQuery`（关键词这时才生效）；
 * - 搜索框的「×」⇒ 走 `onClearKeyword`（**连已生效的**关键词一起清），
 *   ⚠️ **且不触发查询**（antd 6 的 `onSearch` 在清空时也会触发 ⇒ 必须分流）；
 * - 「筛选」⇒ 弹出筛选面板。
 */
describe('RiskToolbar', () => {
  beforeEach(() => {
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
  });

  it('点右侧的放大镜按钮触发查询', async () => {
    const onQuery = vi.fn();
    const { getByTestId } = await render(
      <RiskToolbar {...baseProps} onQuery={onQuery} />,
    );

    await getByTestId('risk-search-button').click();

    expect(onQuery).toHaveBeenCalledTimes(1);
  });

  it('在搜索框里回车等同于点右侧的放大镜', async () => {
    const onQuery = vi.fn();
    const { getByTestId } = await render(
      <RiskToolbar {...baseProps} onQuery={onQuery} />,
    );

    const input = searchInput(getByTestId('risk-search-input').element());
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );

    await vi.waitFor(() => {
      expect(onQuery).toHaveBeenCalledTimes(1);
    });
  });

  it('点搜索框的「×」会清掉关键词（含已生效的），且**不**触发查询', async () => {
    const onClearKeyword = vi.fn();
    const onQuery = vi.fn();
    await render(
      <RiskToolbar
        {...baseProps}
        keyword="交付延期"
        onClearKeyword={onClearKeyword}
        onQuery={onQuery}
      />,
    );

    // ⚠️ **用 class 定位，不用 aria-label**：antd 清除按钮的 aria-label
    //    跟着界面语言走（en 是「Clear」、zh-CN 是「清除」）⇒ 写死文案会误伤。
    const clearIcon = document.querySelector('.ant-input-clear-icon');
    expect(clearIcon, '搜索框没有清除按钮').toBeTruthy();
    clearIcon?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      expect(onClearKeyword).toHaveBeenCalledTimes(1);
    });
    // ⭐ antd 6 的 `onSearch` 在「×」清空时**也会触发**（source === 'clear'）
    //    ⇒ 工具栏里必须按 source 分流 ⇒ 这里断言**没有**多出一次查询。
    expect(onQuery).not.toHaveBeenCalled();
  });

  it('是 Input.Search 形态：左侧没有放大镜图标，右侧有放大镜按钮，没有独立的「查询」按钮', async () => {
    const { getByTestId } = await render(<RiskToolbar {...baseProps} />);

    // 右侧那个放大镜按钮在
    await expect.element(getByTestId('risk-search-button')).toBeVisible();
    // ⚠️ 左侧**没有**图标（人 2026-12-11 的截图里没有）⇒ 输入框里不许有 prefix
    const wrapper = document.querySelector('.ant-input-affix-wrapper');
    expect(wrapper, '搜索框没有 affix wrapper').toBeTruthy();
    expect(wrapper?.querySelector('.ant-input-prefix')).toBeNull();
    // 独立的「查询」按钮**不见了**（职责被右侧放大镜接管）
    expect(
      document.querySelector('[data-testid="risk-query-button"]'),
    ).toBeNull();
    expect(
      Array.from(document.querySelectorAll('button')).some(
        (button) => button.textContent?.trim() === '查询',
      ),
      '工具栏里还有「查询」按钮',
    ).toBe(false);
  });

  it('输入区的可用宽度不比原来（220px 的框）窄', async () => {
    const { getByTestId } = await render(<RiskToolbar {...baseProps} />);

    /*
      ⚠️ **基线是量出来的**（issue #342）：
      - 改前：`Input` 宽 220 + 左侧 prefix 图标 ⇒ 真正能打字的 `<input>` 只有 **162px**；
      - 改后：`Input.Search` 宽 260 − 右侧按钮 32 ⇒ 输入区 **189px**（更宽 ✅）。
      ⇒ 验收标准 4「输入区可用宽度不许比现在更窄」⇒ 钉在 **162px** 这条基线上。
    */
    const input = searchInput(getByTestId('risk-search-input').element());
    expect(input.getBoundingClientRect().width).toBeGreaterThanOrEqual(162);
  });

  it('点「筛选」弹出筛选面板', async () => {
    const { getByTestId } = await render(<RiskToolbar {...baseProps} />);

    await getByTestId('risk-filter-button').click();

    await expect.element(getByTestId('risk-filter-status')).toBeVisible();
  });
});
