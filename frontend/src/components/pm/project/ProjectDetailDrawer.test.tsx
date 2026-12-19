import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import type { ProjectOut } from '@/services/api/pm/project';

/**
 * **项目详情抽屉（只读）** 的断言 —— issue #433。
 *
 * 钉死五件事（口径照抄 `../task/TaskDetailDrawer.test.tsx`）：
 * 1. **只读**（输入框数为 0）；
 * 2. 打开抽屉**不请求** detail 接口；
 * 3. 有 `module_pm_project:pm_project:detail` 权限才有「刷新」按钮
 *    ⇒ 点它**只更新抽屉**；
 * 4. **没权限 ⇒ 「刷新」按钮整个不渲染**；
 * 5. 刷新失败 ⇒ 有错误提示，**其余内容仍可看**。
 */

const mocks = vi.hoisted(() => ({
  getDictDataByType: vi.fn(),
  getProjectDetail: vi.fn(),
  grantedPerms: null as null | Set<string>,
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({
    hasPermission: (perm: string) =>
      mocks.grantedPerms === null ? true : mocks.grantedPerms.has(perm),
  }),
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

vi.mock('@/services/api/pm/project', () => ({
  getProjectDetail: mocks.getProjectDetail,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { ProjectDetailDrawer } from './ProjectDetailDrawer';

/** 一条完整的项目行（形状对齐后端 `ProjectOut`） */
const ROW: ProjectOut = {
  id: 3,
  code: 'AIPM',
  name: 'AIPM 核心项目',
  description: '核心平台',
  owner_id: 7,
  owner_by: { id: 7, name: '张三', username: 'zhangsan' },
  status_code: 'doing',
  priority_code: 'P0',
  start_date: '2026-01-01',
  due_date: '2026-12-31',
  visibility_code: 'tenant',
  tags: '["财务","合规"]',
};

/** 抽屉里的那块内容（portal 渲染 ⇒ 从 document 里找） */
function drawerBody(): HTMLElement {
  const node = document.querySelector<HTMLElement>(
    '[data-testid="project-detail-drawer"]',
  );
  expect(node, '抽屉没渲染出来').toBeTruthy();
  return node as HTMLElement;
}

/** 抽屉里的「刷新」按钮（没权限时是 null） */
function refreshButton(): HTMLElement | null {
  return drawerBody().querySelector<HTMLElement>(
    '[data-testid="project-detail-refresh"]',
  );
}

async function renderDrawer(row: ProjectOut | undefined = ROW) {
  return render(
    <ProjectDetailDrawer open record={row} onClose={() => {}} />,
  );
}

beforeEach(() => {
  mocks.getProjectDetail.mockReset();
  mocks.grantedPerms = null;
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_project_status'
        ? [{ dict_value: 'doing', dict_label: '进行中', list_class: 'primary' }]
        : dictType === 'module_pm_priority'
          ? [{ dict_value: 'P0', dict_label: '高', list_class: 'red' }]
          : [],
  }));
  clearDictOptionsCache();
});

describe('ProjectDetailDrawer（issue #433）', () => {
  it('渲染列表行里的字段：名称 / 编码 / 状态 / 优先级 / 负责人 / 计划区间 / 标签', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    const text = drawerBody().textContent ?? '';
    expect(text).toContain('AIPM 核心项目');
    expect(text).toContain('AIPM');
    expect(text).toContain('进行中');
    expect(text).toContain('高');
    expect(text).toContain('张三');
    expect(text).toContain('2026-01-01 ~ 2026-12-31');
    expect(text).toContain('财务');
    expect(text).toContain('合规');
    expect(text).toContain('核心平台');
  });

  it('顶部标注「数据来自当前视图快照」（不静默给旧数据）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(drawerBody().textContent ?? '').toContain('数据来自当前视图快照');
  });

  it('**只读**：抽屉里一个可编辑控件都没有（输入框数为 0）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    const body = drawerBody();
    expect(
      body.querySelectorAll('input').length,
      '抽屉里不该有输入框（它不是第二个编辑弹窗）',
    ).toBe(0);
    expect(body.querySelectorAll('textarea').length).toBe(0);
    expect(body.querySelectorAll('select').length).toBe(0);
  });

  it('打开抽屉**不请求** detail 接口（数据来自列表行）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(mocks.getProjectDetail).not.toHaveBeenCalled();
  });
});

describe('ProjectDetailDrawer 的「刷新」按钮（issue #433）', () => {
  it('有 `…:detail` 权限 ⇒ 显示「刷新」按钮；点它 ⇒ 请求 detail 接口 ⇒ 内容变最新', async () => {
    mocks.getProjectDetail.mockResolvedValue({
      data: { ...ROW, name: 'AIPM 核心项目（已刷新）' },
    });

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(refreshButton(), '有 `…:detail` 权限却看不到「刷新」按钮').toBeTruthy();
    refreshButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.getProjectDetail).toHaveBeenCalledWith(ROW.id);
    });
    await vi.waitFor(() => {
      expect(drawerBody().textContent ?? '').toContain('AIPM 核心项目（已刷新）');
    });
    expect(drawerBody().textContent ?? '').toContain('已按最新数据刷新');
  });

  it('没有 `…:detail` 权限 ⇒ 按钮**不出现**（抽屉其余功能完全不受影响）', async () => {
    mocks.grantedPerms = new Set(['module_pm_project:pm_project:query']);

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      refreshButton(),
      '没 `…:detail` 权限却出现了「刷新」按钮 ⇒ 点了就报错',
    ).toBeFalsy();
    expect(drawerBody().textContent ?? '').toContain('AIPM 核心项目');
    expect(mocks.getProjectDetail).not.toHaveBeenCalled();
  });

  it('刷新失败 ⇒ 抽屉里有错误提示，其余内容**仍可看**', async () => {
    mocks.getProjectDetail.mockRejectedValue(new Error('权限不足'));

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    refreshButton()?.click();

    await vi.waitFor(() => {
      expect(
        drawerBody().querySelector(
          '[data-testid="project-detail-refresh-error"]',
        ),
        '刷新失败却没有错误提示 ⇒ 用户只看到「点了没反应」',
      ).toBeTruthy();
    });
    expect(drawerBody().textContent ?? '').toContain('权限不足');
    expect(
      drawerBody().querySelector('[data-testid="project-detail-descriptions"]'),
    ).toBeTruthy();
    expect(drawerBody().textContent ?? '').toContain('AIPM 核心项目');
  });
});
