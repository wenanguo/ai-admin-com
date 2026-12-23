import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ConfigProvider } from 'antd';

const mocks = vi.hoisted(() => ({ listUsers: vi.fn() }));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { ProjectFilterPopover, searchOwnerOptions } from './ProjectFilterPopover';

const baseProps = {
  draft: {},
  onDraftChange: () => {},
  onApply: () => {},
  onReset: () => {},
  statusValueEnum: { planning: { text: '规划中' }, active: { text: '进行中' } },
  priorityValueEnum: { P1: { text: '高' } },
};

type FilterPopoverProps = ComponentProps<typeof ProjectFilterPopover>;

/**
 * 渲染「项目筛选面板」。
 *
 * ⛔ **必须关掉 antd 的动效**（`theme.token.motion = false`）—— issue #519 的修法。
 *
 * ## 为什么（根因 · 详见 `docs/notes/v3/2026-12-23-project-filter-popover-flaky.md`）
 *
 * 面板是 antd 的 `Popover` ⇒ 弹层带 **`zoom-big` 入场动效**（CSS animation）。
 * 实测（同一份代码，采样每帧）：弹层挂载后**从 `0×0` 一点点长到 `304×320`**，
 * 大约 **230ms** 才停：
 *
 * ```
 *   1ms:12,38,0x0     43ms:2,43,243x256    141ms:0,44,298x313    234ms:0,44,304x320
 * ```
 *
 * ⇒ **面板里那两个按钮（「重置」/「确定」）在这 230ms 里一直在动**
 * ⇒ ⇒ Playwright 的 `click()` 会**先算好点击坐标、再把鼠标事件发出去**，
 *   两者之间隔了几毫秒 ⇒ **弹层还在长大 ⇒ 事件落在旧坐标上 ⇒ 点空**
 *   ⇒ ⇒ 按钮的 `onClick` **根本没被触发**。
 *
 * ⇒ **现场证据**（CI 的真实失败，同族文件 `MilestoneFilterPopover.test.tsx`）：
 *
 * ```
 * FAIL  src/components/pm/milestone/MilestoneFilterPopover.test.tsx > 点「确定」会调 onApply 并收起面板
 * AssertionError: expected "vi.fn()" to be called 1 times, but got 0 times
 * ```
 *
 * ⇒ 机器越慢（CI 并行跑 / 整仓连跑），这个窗口越容易被打中 ⇒ **随机红**；
 *   再糟一点（动画时钟停摆）就变成 **`testTimeout(15s)` 被打满**（issue #519 记的症状）。
 *
 * ⇒ 关掉动效后，弹层**一挂载就是最终位置与最终尺寸**（不再从 0 长起来）
 * ⇒ ⇒ 点击不再有「落空」的窗口 ⇒ **不再随机红**。
 *
 * ⛔ **组件（`ProjectFilterPopover.tsx`）一个字没改**（动效是产品行为，不许改）；
 * ⛔ **既有断言的期望值一个字没动**；⛔ 没有 skip / retry / 加长超时。
 */
function renderFilterPopover(props: Partial<FilterPopoverProps> = {}) {
  return render(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <ProjectFilterPopover {...baseProps} {...props} />
    </ConfigProvider>,
  );
}

/**
 * 等「筛选面板」就位（**已经在 DOM 里** + **盒子已经不是 0×0**）。
 *
 * - 为什么要等：弹层是 portal 里的另一个 DOM ⇒ 「点按钮」之前得先确认它已经挂载好；
 * - 预算沿用**仓库既有惯例** `{ timeout: 10_000 }`（`TaskModalForm` / `ProjectModalForm`
 *   / `ProjectTransitionModal` 的同一族修法 · issue #453）；
 * - 这是**条件式等待**（不是 sleep、不是 retry）。
 */
async function waitForPanelReady(): Promise<void> {
  await vi.waitFor(
    () => {
      const panel = document.querySelector('.ant-popover');
      expect(panel, '筛选面板还没挂载').toBeTruthy();
      const rect = panel?.getBoundingClientRect();
      expect(rect?.width ?? 0, '筛选面板还没有尺寸').toBeGreaterThan(0);
    },
    { timeout: 10_000 },
  );
}

/**
 * 点一下（**`force: true`**）。
 *
 * ## 为什么
 *
 * Playwright 的 `click()` 默认要过三道「actionability」关卡：
 * 「可见 / 可用 / **稳定** / **能收到事件**」——其中「**稳定**」是**拿两帧（rAF）比盒子**判的。
 * ⇒ **浏览器不出帧时**（后台标签页 · CI 里整仓并行跑 · 机器忙 ⇒ rAF 被节流），
 *   这一关**永远过不去** ⇒ 点击一直挂着 ⇒ 用例以
 *   **`TimeoutError: locator.click: Timeout 14799ms exceeded`**（= `testTimeout(15s)` 被打满）
 *   收场 —— 这正是 issue #519 记的症状。
 *
 * ⇒ `force: true` **只跳过 actionability**（那几道靠 rAF / 靠布局的检查），
 *   点击本身**还是真的鼠标点击**（照样按坐标派发事件）⇒ 按钮的处理函数照样会跑
 *   ⇒ 既有的 `expect(onApply).toHaveBeenCalledTimes(1)` 照样能钉住它。
 *
 * ⇒ 与 issue #517（`PermissionModal`）**同一个手法、同一份理由**。
 *
 * ⚠️ 因此**点之前一定要先 `waitForPanelReady()`**：弹层刚挂载时是 `0×0`
 *   ⇒ 里面的按钮没有盒子 ⇒ 连 `force` 点不了。
 */
async function clickIt(locator: {
  click(options?: { force?: boolean }): Promise<void>;
}): Promise<void> {
  await locator.click({ force: true });
}

describe('ProjectFilterPopover', () => {
  beforeEach(() => {
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
  });

  it('点「筛选」后弹出面板，**四个**筛选项都在（不多不少）', async () => {
    const { getByTestId } = await renderFilterPopover();

    await clickIt(getByTestId('project-filter-button'));
    await waitForPanelReady();

    await expect.element(getByTestId('project-filter-status')).toBeVisible();
    await expect.element(getByTestId('project-filter-priority')).toBeVisible();
    await expect.element(getByTestId('project-filter-owner')).toBeVisible();
    await expect.element(getByTestId('project-filter-code')).toBeVisible();
  });

  it('面板底部有「重置」与「确定」两个按钮', async () => {
    const { getByTestId } = await renderFilterPopover();

    await clickIt(getByTestId('project-filter-button'));
    await waitForPanelReady();

    await expect.element(getByTestId('project-filter-reset')).toBeVisible();
    await expect.element(getByTestId('project-filter-apply')).toBeVisible();
  });

  it('点「确定」会调 onApply 并收起面板', async () => {
    const onApply = vi.fn();
    const { getByTestId } = await renderFilterPopover({ onApply });

    await clickIt(getByTestId('project-filter-button'));
    await waitForPanelReady();
    await clickIt(getByTestId('project-filter-apply'));

    expect(onApply).toHaveBeenCalledTimes(1);
    await expect.element(getByTestId('project-filter-status')).not.toBeVisible();
  });

  it('点「重置」会调 onReset', async () => {
    const onReset = vi.fn();
    const { getByTestId } = await renderFilterPopover({ onReset });

    await clickIt(getByTestId('project-filter-button'));
    await waitForPanelReady();
    await clickIt(getByTestId('project-filter-reset'));

    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('改字段只动草稿（面板不自己生效）', async () => {
    const onDraftChange = vi.fn();
    const { getByTestId } = await renderFilterPopover({ onDraftChange });

    await clickIt(getByTestId('project-filter-button'));
    await waitForPanelReady();

    const input = document.querySelector(
      '[data-testid="project-filter-code"] input',
    ) as HTMLInputElement;
    expect(input, '筛选面板里没有「编码」的输入框').toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(input, 'CORE');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(() => {
      expect(onDraftChange).toHaveBeenCalledWith({ code: 'CORE' });
    });
  });
});

describe('面板不动 ⇒ 按钮点得准（issue #519 · 回归）', () => {
  beforeEach(() => {
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
  });

  /**
   * ⭐ **确定性复现**（入库成回归用例）。
   *
   * ## 修前必红 / 修后必绿
   *
   * - **修前**（旧写法：antd 动效开着）：弹层带 `zoom-big` 入场动效
   *   ⇒ 挂载后**从 `0×0` 长到 `304×320`（约 230ms）**
   *   ⇒ ⇒ 下面的采样必然看到**好几个不同的盒子** ⇒ `boxes.size > 1` ⇒ **红**；
   * - **修后**（本文件关掉动效）：弹层一挂载就是最终盒子 ⇒ 采样期间**一直不变**
   *   ⇒ `boxes.size === 1` ⇒ **绿**。
   *
   * ⇒ 这条用例把「**面板不许在点击前还在变形**」钉住
   *   ⇒ 下次谁把动效打开（或换回会动的弹层），它立刻红。
   */
  it('面板一打开就不再变形（没有入场缩放）⇒ 里面的按钮点得准', async () => {
    const onApply = vi.fn();
    const { getByTestId } = await renderFilterPopover({ onApply });

    await clickIt(getByTestId('project-filter-button'));
    // 先等面板挂载好（**别把「还没布局」当成「在变形」**）
    await waitForPanelReady();

    // 采样 400ms：面板的盒子必须**一直不变**
    const boxes = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const panel = document.querySelector('.ant-popover');
      const rect = panel?.getBoundingClientRect();
      boxes.add(
        rect
          ? `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)}x${Math.round(rect.height)}`
          : 'none',
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(boxes.size, '筛选面板在打开后还在变形 ⇒ 点击可能落空').toBe(1);

    // 并且：面板不动了，里面的按钮就点得准
    await clickIt(getByTestId('project-filter-apply'));
    expect(onApply).toHaveBeenCalledTimes(1);
  });
});

describe('searchOwnerOptions', () => {
  it('远程搜索失败时返回空候选（没有 module_system:user:query 权限的情形）', async () => {
    mocks.listUsers.mockRejectedValue(new Error('403'));

    await expect(searchOwnerOptions('张')).resolves.toEqual([]);
  });

  it('成功时返回 {label, value} 候选', async () => {
    mocks.listUsers.mockResolvedValue({
      data: { items: [{ id: 3, name: '李四' }] },
    });

    await expect(searchOwnerOptions('')).resolves.toEqual([
      { label: '李四', value: 3 },
    ]);
  });
});
