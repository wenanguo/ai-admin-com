import { beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { RiskOut } from '@/services/api/pm/risk';

/**
 * **风险详情抽屉（只读）** 的断言 —— issue #433。
 *
 * 钉死五件事（口径照抄 `../task/TaskDetailDrawer.test.tsx`）：
 * 1. **只读**（输入框数为 0）；
 * 2. 打开抽屉**不请求** detail 接口；
 * 3. 有 `module_pm_risk:pm_risk:detail` 权限才有「刷新」按钮 ⇒ 点它**只更新抽屉**；
 * 4. **没权限 ⇒ 「刷新」按钮整个不渲染**；
 * 5. 刷新失败 ⇒ 有错误提示，**其余内容仍可看**。
 */

const mocks = vi.hoisted(() => ({
  getDictDataByType: vi.fn(),
  getRiskDetail: vi.fn(),
  grantedPerms: null as null | Set<string>,
  /** 评论列表（issue #493 的评论入口） */
  listComments: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({
    hasPermission: (perm: string) =>
      mocks.grantedPerms === null ? true : mocks.grantedPerms.has(perm),
  }),
  // 评论面板（issue #493）要拿当前用户 ⇒ 判「是不是自己的评论」
  useModel: () => ({
    initialState: { currentUser: { id: 1, name: '管理员' } },
  }),
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

// 评论 service（issue #493）—— 打桩才能断言**请求体**
vi.mock('@/services/api/pm/comment', () => ({
  listComments: mocks.listComments,
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComments: vi.fn(),
}));

vi.mock('@/services/api/pm/risk', () => ({
  getRiskDetail: mocks.getRiskDetail,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { RiskDetailDrawer } from './RiskDetailDrawer';

/** 一条完整的风险行（形状对齐后端 `RiskOut`） */
const ROW: RiskOut = {
  id: 9,
  project_id: 1,
  title: '交付延期',
  description: '第三方接口不稳定',
  category_code: 'tech',
  probability: 4,
  impact: 4,
  score: 16,
  status_code: 'identified',
  owner_id: 7,
  owner_by: { id: 7, name: '张三', username: 'zhangsan' },
  mitigation_plan: '提前压测',
  contingency_plan: '启用备用通道',
  due_date: '2026-02-01',
  trigger_date: '2026-02-10 09:00:00',
  created_via_code: 'manual',
};

/** 侧载的项目名映射 */
const PROJECT_NAMES = new Map([[1, '项目一']]);

/** 抽屉里的那块内容（portal 渲染 ⇒ 从 document 里找） */
function drawerBody(): HTMLElement {
  const node = document.querySelector<HTMLElement>(
    '[data-testid="risk-detail-drawer"]',
  );
  expect(node, '抽屉没渲染出来').toBeTruthy();
  return node as HTMLElement;
}

/** 抽屉里的「刷新」按钮（没权限时是 null） */
function refreshButton(): HTMLElement | null {
  return drawerBody().querySelector<HTMLElement>(
    '[data-testid="risk-detail-refresh"]',
  );
}

async function renderDrawer(row: RiskOut | undefined = ROW) {
  return render(
    <RiskDetailDrawer
      open
      record={row}
      onClose={() => {}}
      projectNames={PROJECT_NAMES}
    />,
  );
}

beforeEach(() => {
  mocks.getRiskDetail.mockReset();
  mocks.listComments.mockReset();
  mocks.listComments.mockResolvedValue({ data: { items: [] } });
  mocks.grantedPerms = null;
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_risk_status'
        ? [{ dict_value: 'identified', dict_label: '已识别', list_class: 'orange' }]
        : dictType === 'module_pm_risk_category'
          ? [{ dict_value: 'tech', dict_label: '技术风险' }]
          : [],
  }));
  clearDictOptionsCache();
});

describe('RiskDetailDrawer（issue #433）', () => {
  it('渲染列表行里的字段：标题 / 项目 / 分类 / 概率 / 影响 / 等级 / 状态 / 负责人 / 措施', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    const text = drawerBody().textContent ?? '';
    expect(text).toContain('交付延期');
    expect(text).toContain('项目一');
    expect(text).toContain('技术风险');
    expect(text).toContain('已识别');
    expect(text).toContain('张三');
    // 等级是**派生量**（score=16 ⇒ 严重）
    expect(text).toContain('严重');
    expect(text).toContain('提前压测');
    expect(text).toContain('启用备用通道');
    expect(text).toContain('第三方接口不稳定');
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
    const details = body.querySelector<HTMLElement>(
      '[data-testid="risk-detail-details"]',
    );
    expect(
      details?.querySelectorAll('input').length,
      '详情区里不该有输入框（它不是第二个编辑弹窗）',
    ).toBe(0);
    expect(details?.querySelectorAll('textarea').length).toBe(0);
    expect(details?.querySelectorAll('select').length).toBe(0);
  });

  it('打开抽屉**不请求** detail 接口（数据来自列表行）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(mocks.getRiskDetail).not.toHaveBeenCalled();
  });
});

describe('RiskDetailDrawer 的「刷新」按钮（issue #433）', () => {
  it('有 `…:detail` 权限 ⇒ 显示「刷新」按钮；点它 ⇒ 请求 detail 接口 ⇒ 内容变最新', async () => {
    mocks.getRiskDetail.mockResolvedValue({
      data: { ...ROW, title: '交付延期（已刷新）' },
    });

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(refreshButton(), '有 `…:detail` 权限却看不到「刷新」按钮').toBeTruthy();
    refreshButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.getRiskDetail).toHaveBeenCalledWith(ROW.id);
    });
    await vi.waitFor(() => {
      expect(drawerBody().textContent ?? '').toContain('交付延期（已刷新）');
    });
    expect(drawerBody().textContent ?? '').toContain('已按最新数据刷新');
  });

  it('没有 `…:detail` 权限 ⇒ 按钮**不出现**（抽屉其余功能完全不受影响）', async () => {
    mocks.grantedPerms = new Set(['module_pm_risk:pm_risk:query']);

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      refreshButton(),
      '没 `…:detail` 权限却出现了「刷新」按钮 ⇒ 点了就报错',
    ).toBeFalsy();
    expect(drawerBody().textContent ?? '').toContain('交付延期');
    expect(mocks.getRiskDetail).not.toHaveBeenCalled();
  });

  it('刷新失败 ⇒ 抽屉里有错误提示，其余内容**仍可看**', async () => {
    mocks.getRiskDetail.mockRejectedValue(new Error('权限不足'));

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    refreshButton()?.click();

    await vi.waitFor(() => {
      expect(
        drawerBody().querySelector('[data-testid="risk-detail-refresh-error"]'),
        '刷新失败却没有错误提示 ⇒ 用户只看到「点了没反应」',
      ).toBeTruthy();
    });
    expect(drawerBody().textContent ?? '').toContain('权限不足');
    expect(
      drawerBody().querySelector('[data-testid="risk-detail-descriptions"]'),
    ).toBeTruthy();
    expect(drawerBody().textContent ?? '').toContain('交付延期');
  });
});

/**
 * ⭐ **风险详情抽屉 · 评论并进抽屉**（issue #591）。
 *
 * 人 2026-12-24 原话：「每个评论都按照 任务 的评论进行修改，整合到详情页」
 * ⇒ ⇒ 评论**就在抽屉里**（不再有独立的「评论」入口按钮）。
 *
 * 钉死三件事：
 * 1. 抽屉里有**内嵌的评论面板** ⇒ 按 `target_type_code='risk'`
 *    + `target_id=风险 id` 取评论；
 * 2. ⛔ 抽屉里**没有**那个独立的「评论」入口按钮了；
 * 3. ⛔ 没有评论查询权限 ⇒ **整段不渲染**（不是 disabled）。
 */
describe('风险详情抽屉 · ⭐ 评论并进抽屉（issue #591）', () => {
  it('评论**就在抽屉里** ⇒ 按 target_type_code=risk + target_id 取评论', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      drawerBody().querySelector('[data-testid="risk-comments-panel"]'),
      '抽屉里没有评论面板 ⇒ 评论没并进来',
    ).toBeTruthy();

    await vi.waitFor(() => {
      expect(mocks.listComments).toHaveBeenCalled();
    });
    expect(mocks.listComments).toHaveBeenCalledWith({
      target_type_code: 'risk',
      target_id: 9,
      page_no: 1,
      page_size: 100,
    });
  });

  it('⛔ 不再有独立的「评论」入口按钮', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      document.querySelector('[data-testid="risk-comment-entry"]'),
    ).toBeNull();
  });

  it('⛔ 没有评论查询权限 ⇒ 评论那一段整个不渲染', async () => {
    mocks.grantedPerms = new Set(['module_pm_project:pm_risk:detail']);

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      drawerBody().querySelector('[data-testid="risk-comments-panel"]'),
    ).toBeNull();
  });
});
