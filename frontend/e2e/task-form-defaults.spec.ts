import { expect, test } from '@playwright/test';
import {
  buildCurrentUserResponse,
  gotoModulePage,
  modalFormItem,
} from './helpers';
import { setupTaskPage } from './task-layout-fixture';

/**
 * 任务弹窗的**默认值**（issue #365）—— **页面级**的验收。
 *
 * 人 2026-12-14 的原话：
 * 「新增任务 里面加入默认值，所属项目为当前项目，类型默认为功能，状态默认为 待办，
 *   优先级默认为低，负责人默认为当前登录用户，预估工时不用手工填写……
 *   评审人不要显示这个字段」
 *
 * ## ① 那条断言后来被 issue #621 改了，又被 issue #659 改了第二次
 *
 * 「所属项目为当前项目」这条，在**项目详情页的页签**里
 * 先是「**不渲染这个下拉框**」（issue #621）⇒ 后又改成
 * 「**渲染出来但不可操作**」（issue #659：原先「不渲染」⇒ 下面的输入框
 * 顶上来占掉「所属项目」那一行 ⇒ 行位置不固定 ⇒ 人要求「显示但不可操作」）。
 * ⇒ ⇒ 本文件第一条断言改成「**有**「所属项目」这一项，且是 disabled」
 * （原来断的是「显示成 AIPM 核心项目」，再后来断的是「没有这一项」）。
 * ⇒ 类型 / 状态 / 优先级 / 负责人 / 预估工时 / 评审人那几条**一个字没动**。
 *
 * ## 这里为什么用 `task-layout-fixture.ts`（而不是 `pm-task.spec.ts` 那套夹具）
 *
 * 因为「所属项目 = **当前项目**」这件事**只在项目详情页的页签里成立**
 * ⇒ 得进 `/pm/project/1` 的「任务」页签才验得到（独立任务页没有「当前项目」
 * ⇒ 那条在 `pm-task.spec.ts` 里单独验）。
 *
 * ## 断言的是**值**，不是中文
 *
 * ⚠️ 这个夹具的**字典是空的** ⇒ 下拉里没有候选项 ⇒ 框里显示的就是**线上码本身**
 *    （`feature` / `todo` / `P3`）⇒ 正好符合验收标准第 1 条
 *    「断言**值**（`feature` / `todo` / `P3` / 当前用户 id），**不是**断言中文」。
 */

/** 当前用户信息（那个夹具装的版本**没有按钮权限节点** ⇒ 「新增」是禁用的）。 */
const CURRENT_USER_URL = '**/api/v1/system/user/current/info';

test.describe('任务弹窗的默认值（issue #365）', () => {
  test('项目详情页的「任务」页签：「所属项目」显示但不可操作，其余默认值铺好了', async ({
    page,
  }) => {
    await setupTaskPage(page);

    // ⚠️ 夹具的菜单树里**没有按钮权限节点** ⇒ 「新增」是禁用的
    //    ⇒ 这里换一份**带 create 权限**的菜单树（只换 current/info，别动别的夹具）
    await page.unroute(CURRENT_USER_URL);
    await page.route(CURRENT_USER_URL, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          buildCurrentUserResponse(
            [
              {
                title: '项目列表',
                routePath: 'project',
                permission: 'module_pm_project:pm_project:query',
              },
              {
                title: '任务管理',
                routePath: 'task',
                permission: 'module_pm_project:pm_task:query',
                buttons: [
                  {
                    title: '新增任务',
                    permission: 'module_pm_project:pm_task:create',
                  },
                ],
              },
            ],
            { routePath: '/pm', title: '项目管理' },
          ),
        ),
      }),
    );

    await gotoModulePage(
      page,
      '/pm/project/1',
      page.getByText('AIPM 核心项目'),
    );
    await page.getByRole('tab', { name: '任务' }).click();
    await expect(page.locator('.ant-table-body')).toBeVisible();

    await page.getByRole('button', { name: '新增' }).click();
    await expect(page.locator('.ant-modal')).toBeVisible();

    // ① 所属项目：项目详情页的页签里**渲染出来但不可操作**（issue #659）
    //    —— 默认就是当前项目 ⇒ 显示当前项目名 · disabled（点不开、搜不了）
    //    ⇒ 行位置与菜单页一致（下面的输入框不会顶上来）
    await expect(modalFormItem(page, '所属项目')).toHaveCount(1);
    await expect(
      modalFormItem(page, '所属项目').locator('.ant-select-disabled'),
    ).toHaveCount(1);
    await expect(
      modalFormItem(page, '所属项目').locator('.ant-select-content'),
    ).toContainText('AIPM 核心项目');

    // ② 类型/状态/优先级：默认值是**线上码**（不是中文）
    await expect(
      modalFormItem(page, '类型').locator('.ant-select-content'),
    ).toContainText('feature');
    await expect(
      modalFormItem(page, '状态').locator('.ant-select-content'),
    ).toContainText('todo');
    await expect(
      modalFormItem(page, '优先级').locator('.ant-select-content'),
    ).toContainText('P3');

    // ③ 负责人：默认当前登录用户（不是占位提示）
    await expect(
      modalFormItem(page, '负责人').locator('.ant-select-content'),
    ).not.toContainText('输入姓名搜索');

    // ④ 预估工时：**只读** + 还没填日期 ⇒ 空（自动算，值来自「计划起止」）
    const estimate = modalFormItem(page, '预估工时').locator('input');
    await expect(estimate).toHaveJSProperty('readOnly', true);
    await expect(estimate).toHaveValue('');

    // ⑤ 弹窗里**没有**「评审人」这个字段（连 label 都没有）
    await expect(modalFormItem(page, '评审人')).toHaveCount(0);
  });
});
