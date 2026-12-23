import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { waitForApp, waitForStableWidth } from './helpers';

/**
 * 顶部横栏高度 44px（issue #550）。
 *
 * 规格：
 * 1. ProLayout header 的**实际渲染高度** = 44px（量 bounding box，不看源码）；
 * 2. 横栏里的 logo / 标题「AiAdmin」不截断、不溢出，垂直居中；
 * 3. 其它布局不受影响：侧边栏仍 `siderWidth: 200`（默认收缩 64px）、
 *    页面与内容区没有新的横向溢出。
 */

/** ProLayout 顶栏目标高度（issue #550）。 */
const HEADER_HEIGHT = 44;

/** `app.tsx` 里的 `siderWidth`（不许被这次改顶栏带歪）。 */
const SIDER_WIDTH = 200;

/** antd Sider 的收缩宽度（ProLayout 固定 64）。 */
const COLLAPSED_SIDER_WIDTH = 64;

/** 包装一个受控的岗位页：登录态 + 菜单树 + 空列表，不碰真实后端。 */
async function openPositionPage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('remember_me', 'true');
    localStorage.setItem('access_token', 'e2e-mock-access-token');
    localStorage.setItem('refresh_token', 'e2e-mock-refresh-token');
  });

  await page.route('**/api/v1/system/user/current/info', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        msg: '获取当前用户信息成功',
        data: {
          id: 1,
          username: 'admin',
          name: '管理员',
          status: 0,
          is_superuser: true,
          role_ids: [1],
          roles: [],
          menus: [
            {
              id: 2,
              parent_id: null,
              name: '系统管理',
              type: 1,
              order: 1,
              route_path: '/system',
              title: '系统管理',
              permission: null,
              status: 0,
              hidden: false,
              children: [
                {
                  id: 3,
                  parent_id: 2,
                  name: '岗位管理',
                  type: 2,
                  order: 1,
                  route_path: 'position',
                  title: '岗位管理',
                  permission: null,
                  status: 0,
                  hidden: false,
                  children: null,
                },
              ],
            },
          ],
        },
        status_code: 200,
        success: true,
      }),
    }),
  );
  await page.route('**/api/v1/system/position/list**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ code: 0, data: { items: [], total: 0 } }),
    }),
  );

  await page.goto('/system/position');
  await waitForApp(page);
  await page
    .locator('.ant-pro-sider')
    .first()
    .waitFor({ state: 'attached', timeout: 30_000 });
}

test.describe('顶部横栏高度 44px（issue #550）', () => {
  test('ProLayout header 实际渲染高度 = 44px', async ({ page }) => {
    await openPositionPage(page);

    const header = page.locator('[data-testid="pro-layout-header"]');
    await expect(header).toBeVisible();

    const headerBox = await header.boundingBox();
    expect(headerBox?.height).toBe(HEADER_HEIGHT);

    // 横栏外层的 antd Layout.Header（透明占位那条）也应同步到 44px
    const layoutHeader = page.locator('.ant-pro-layout-header');
    await expect(layoutHeader).toHaveCSS('height', `${HEADER_HEIGHT}px`);

    // 内层 global-header 同样 44px
    const globalHeader = page.locator('[data-testid="pro-layout-global-header"]');
    const globalBox = await globalHeader.boundingBox();
    expect(globalBox?.height).toBe(HEADER_HEIGHT);
  });

  test('横栏内 logo / 标题「AiAdmin」不截断不溢出且垂直居中', async ({
    page,
  }) => {
    await openPositionPage(page);

    const metrics = await page.evaluate(() => {
      const header = document.querySelector(
        '[data-testid="pro-layout-header"]',
      ) as HTMLElement | null;
      const logo = document.querySelector(
        '.ant-pro-global-header-logo',
      ) as HTMLElement | null;
      if (!header || !logo) {
        throw new Error('量不到顶栏或 logo 容器');
      }
      const title = logo.querySelector('h1') as HTMLElement | null;
      const img = logo.querySelector('img') as HTMLImageElement | null;
      if (!title || !img) {
        throw new Error('量不到标题或 logo 图片');
      }

      const headerRect = header.getBoundingClientRect();
      const headerCenterY = headerRect.top + headerRect.height / 2;

      const measure = (el: HTMLElement) => {
        const rect = el.getBoundingClientRect();
        return {
          text: el.textContent ?? '',
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight,
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          top: rect.top,
          bottom: rect.bottom,
          centerY: rect.top + rect.height / 2,
        };
      };

      const headerTextOverflow: string[] = [];
      for (const el of header.querySelectorAll<HTMLElement>(
        'h1, .ant-menu-title-content',
      )) {
        if (el.scrollHeight > el.clientHeight) {
          headerTextOverflow.push(
            `纵向截断: ${el.textContent ?? el.className}`,
          );
        }
        if (el.scrollWidth > el.clientWidth) {
          headerTextOverflow.push(
            `横向截断: ${el.textContent ?? el.className}`,
          );
        }
      }

      return {
        headerTop: headerRect.top,
        headerBottom: headerRect.bottom,
        headerCenterY,
        logo: measure(logo),
        title: measure(title),
        img: measure(img),
        headerTextOverflow,
      };
    });

    expect(metrics.title.text).toBe('AiAdmin');
    expect(metrics.headerTextOverflow).toEqual([]);

    for (const [name, box] of [
      ['logo', metrics.logo],
      ['title', metrics.title],
      ['img', metrics.img],
    ] as const) {
      // 不截断 / 不溢出
      expect(box.scrollHeight, `${name} 纵向被截断`).toBeLessThanOrEqual(
        box.clientHeight,
      );
      expect(box.scrollWidth, `${name} 横向被截断`).toBeLessThanOrEqual(
        box.clientWidth,
      );
      // 完整落在顶栏里
      expect(box.top, `${name} 顶部溢出顶栏`).toBeGreaterThanOrEqual(
        metrics.headerTop - 0.5,
      );
      expect(box.bottom, `${name} 底部溢出顶栏`).toBeLessThanOrEqual(
        metrics.headerBottom + 0.5,
      );
      // 垂直居中（留 1px 像素取整余量）
      expect(
        Math.abs(box.centerY - metrics.headerCenterY),
        `${name} 没有垂直居中`,
      ).toBeLessThanOrEqual(1);
    }
  });

  test('侧边栏仍 200px（默认收缩）且页面 / 内容区无横向溢出', async ({
    page,
  }) => {
    await openPositionPage(page);

    const sider = page.locator('.ant-pro-sider').first();
    // 默认收缩
    await expect(sider).toHaveClass(/ant-layout-sider-collapsed/);
    const collapsedBox = await sider.boundingBox();
    expect(collapsedBox?.width).toBe(COLLAPSED_SIDER_WIDTH);

    // 展开后仍是 siderWidth: 200
    await page.locator('.ant-pro-sider-collapsed-button').click();
    await page
      .locator('.ant-pro-sider:not(.ant-layout-sider-collapsed)')
      .first()
      .waitFor({ state: 'visible', timeout: 30_000 });
    await waitForStableWidth(page);

    const expandedBox = await sider.boundingBox();
    expect(expandedBox?.width).toBe(SIDER_WIDTH);

    // 顶部一级菜单文字：本应用是 mix 布局（菜单在侧栏，不在横栏里）⇒
    // 就地在侧栏断言一级菜单文字可见、不截断、在菜单行内垂直居中。
    const menuTitle = page
      .locator('.ant-pro-sider .ant-menu-title-content')
      .filter({ hasText: '岗位管理' })
      .first();
    await expect(menuTitle).toBeVisible();
    const menuMetrics = await menuTitle.evaluate((el) => {
      const row = el.closest('.ant-menu-item, .ant-menu-submenu-title');
      if (!row) {
        throw new Error('找不到一级菜单行');
      }
      const titleRect = el.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      return {
        text: el.textContent ?? '',
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        titleCenterY: titleRect.top + titleRect.height / 2,
        rowCenterY: rowRect.top + rowRect.height / 2,
      };
    });
    expect(menuMetrics.text).toContain('岗位管理');
    expect(menuMetrics.scrollHeight).toBeLessThanOrEqual(
      menuMetrics.clientHeight,
    );
    expect(menuMetrics.scrollWidth).toBeLessThanOrEqual(menuMetrics.clientWidth);
    expect(
      Math.abs(menuMetrics.titleCenterY - menuMetrics.rowCenterY),
      '一级菜单文字没有在菜单行内垂直居中',
    ).toBeLessThanOrEqual(1.5);

    // 页面与内容区都没有横向溢出
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      const body = document.body;
      const content = document.querySelector(
        '.ant-pro-layout-content',
      ) as HTMLElement | null;
      return {
        documentOverflowX: doc.scrollWidth - doc.clientWidth,
        bodyOverflowX: body.scrollWidth - body.clientWidth,
        contentOverflowX: content
          ? content.scrollWidth - content.clientWidth
          : 0,
      };
    });
    expect(overflow.documentOverflowX).toBeLessThanOrEqual(1);
    expect(overflow.bodyOverflowX).toBeLessThanOrEqual(1);
    expect(overflow.contentOverflowX).toBeLessThanOrEqual(1);
  });
});
