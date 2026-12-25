import { beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { MilestoneOut } from '@/services/api/pm/milestone';

/**
 * **里程碑详情抽屉（只读）** 的断言 —— issue #433。
 *
 * 钉死五件事（口径照抄 `../task/TaskDetailDrawer.test.tsx`）：
 * 1. **只读**：抽屉里**一个可编辑控件都没有**（输入框数为 0）；
 * 2. **数据来自列表行**：打开抽屉**不请求** detail 接口；
 * 3. 有 `module_pm_project:pm_milestone:detail` 权限才有「刷新」按钮
 *    ⇒ 点它请求 detail 接口 ⇒ **只更新抽屉**；
 * 4. **没权限 ⇒ 「刷新」按钮整个不渲染**（不是 disabled）；
 * 5. 刷新失败 ⇒ 抽屉里有错误提示，**其余内容仍可看**。
 */

const mocks = vi.hoisted(() => ({
  getDictDataByType: vi.fn(),
  getMilestoneDetail: vi.fn(),
  /**
   * 权限白名单（**null = 全给**）。
   *
   * ⚠️ **默认 null** ⇒ 既有用例的行为一个字没变。
   */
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

/*
  ⚠️ 抽屉**打开时**不许用 `getMilestoneDetail` ⇒ 这里把整个 service 模块换成
    「会记账的假实现」⇒ 万一有人在挂载时就写了 `getMilestoneDetail(...)`，
    下面那条断言就会红。
*/
vi.mock('@/services/api/pm/milestone', () => ({
  getMilestoneDetail: mocks.getMilestoneDetail,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { MilestoneDetailDrawer } from './MilestoneDetailDrawer';

/** 一条完整的里程碑行（形状对齐后端 `MilestoneOut`） */
const ROW: MilestoneOut = {
  id: 5,
  project_id: 1,
  name: '需求分析',
  description: '把需求摸清楚',
  start_date: '2026-01-01',
  due_date: '2026-01-10',
  actual_start_date: '2026-01-02',
  actual_end_date: '2026-01-09',
  status_code: 'in_progress',
  deliverables: { 需求文档: 'v1' },
  sort_order: 3,
  health_score: 80,
  progress: 40,
  project_by: { id: 1, name: '项目一', code: 'P1' },
  created_time: '2026-01-01 08:00:00',
};

/** 抽屉里的那块内容（portal 渲染 ⇒ 从 document 里找） */
function drawerBody(): HTMLElement {
  const node = document.querySelector<HTMLElement>(
    '[data-testid="milestone-detail-drawer"]',
  );
  expect(node, '抽屉没渲染出来').toBeTruthy();
  return node as HTMLElement;
}

/** 抽屉里的「刷新」按钮（没权限时是 null） */
function refreshButton(): HTMLElement | null {
  return drawerBody().querySelector<HTMLElement>(
    '[data-testid="milestone-detail-refresh"]',
  );
}

async function renderDrawer(row: MilestoneOut | undefined = ROW) {
  return render(
    <MilestoneDetailDrawer open record={row} onClose={() => {}} />,
  );
}

beforeEach(() => {
  mocks.getMilestoneDetail.mockReset();
  mocks.listComments.mockReset();
  mocks.listComments.mockResolvedValue({ data: { items: [] } });
  mocks.grantedPerms = null;
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_milestone_status'
        ? [{ dict_value: 'in_progress', dict_label: '进行中', list_class: 'primary' }]
        : [],
  }));
  clearDictOptionsCache();
});

describe('MilestoneDetailDrawer（issue #433）', () => {
  it('渲染列表行里的字段：名称 / 项目 / 状态 / 进度 / 健康度 / 区间 / 排序 / 描述', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    const text = drawerBody().textContent ?? '';
    expect(text).toContain('需求分析');
    expect(text).toContain('项目一');
    // 状态走 DictTag ⇒ 显示的是**字典标签**（不是线上码）
    expect(text).toContain('进行中');
    expect(text).toContain('40');
    expect(text).toContain('80');
    expect(text).toContain('2026-01-01 ~ 2026-01-10');
    expect(text).toContain('2026-01-02 ~ 2026-01-09');
    expect(text).toContain('3');
    expect(text).toContain('把需求摸清楚');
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
      '[data-testid="milestone-detail-details"]',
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

    expect(mocks.getMilestoneDetail).not.toHaveBeenCalled();
  });
});

describe('MilestoneDetailDrawer 的「刷新」按钮（issue #433）', () => {
  it('有 `…:detail` 权限 ⇒ 显示「刷新」按钮；点它 ⇒ 请求 detail 接口 ⇒ 内容变最新', async () => {
    mocks.getMilestoneDetail.mockResolvedValue({
      data: { ...ROW, name: '需求分析（已刷新）' },
    });

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    const button = refreshButton();
    expect(button, '有 `…:detail` 权限却看不到「刷新」按钮').toBeTruthy();

    button?.click();

    await vi.waitFor(() => {
      expect(mocks.getMilestoneDetail).toHaveBeenCalledWith(ROW.id);
    });
    await vi.waitFor(() => {
      expect(drawerBody().textContent ?? '').toContain('需求分析（已刷新）');
    });
    expect(drawerBody().textContent ?? '').toContain('已按最新数据刷新');
    expect(drawerBody().textContent ?? '').not.toContain('数据来自当前视图快照');
  });

  it('没有 `…:detail` 权限 ⇒ 按钮**不出现**（抽屉其余功能完全不受影响）', async () => {
    mocks.grantedPerms = new Set([
      'module_pm_project:pm_milestone:query',
    ]);

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      refreshButton(),
      '没 `…:detail` 权限却出现了「刷新」按钮 ⇒ 点了就报错',
    ).toBeFalsy();
    expect(drawerBody().textContent ?? '').toContain('需求分析');
    expect(drawerBody().textContent ?? '').toContain('数据来自当前视图快照');
    expect(mocks.getMilestoneDetail).not.toHaveBeenCalled();
  });

  it('刷新失败 ⇒ 抽屉里有错误提示，其余内容**仍可看**（不是整页错误）', async () => {
    mocks.getMilestoneDetail.mockRejectedValue(new Error('权限不足'));

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    refreshButton()?.click();

    await vi.waitFor(() => {
      expect(
        drawerBody().querySelector(
          '[data-testid="milestone-detail-refresh-error"]',
        ),
        '刷新失败却没有错误提示 ⇒ 用户只看到「点了没反应」',
      ).toBeTruthy();
    });
    expect(drawerBody().textContent ?? '').toContain('权限不足');
    expect(
      drawerBody().querySelector('[data-testid="milestone-detail-descriptions"]'),
      '刷新失败把抽屉内容也弄没了 ⇒ 应该是「一条提示 + 内容照常」',
    ).toBeTruthy();
    expect(drawerBody().textContent ?? '').toContain('需求分析');
  });
});

/**
 * ⭐ **里程碑详情抽屉 · 评论并进抽屉**（issue #591）。
 *
 * 人 2026-12-24 原话：「每个评论都按照 任务 的评论进行修改，整合到详情页」
 * ⇒ ⇒ 评论**就在抽屉里**（不再有独立的「评论」入口按钮）。
 *
 * 钉死三件事：
 * 1. 抽屉里有**内嵌的评论面板** ⇒ 按 `target_type_code='milestone'`
 *    + `target_id=里程碑 id` 取评论；
 * 2. ⛔ 抽屉里**没有**那个独立的「评论」入口按钮了；
 * 3. ⛔ 没有评论查询权限 ⇒ **整段不渲染**（不是 disabled）。
 */
describe('里程碑详情抽屉 · ⭐ 评论并进抽屉（issue #591）', () => {
  it('评论**就在抽屉里** ⇒ 按 target_type_code=milestone + target_id 取评论', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      drawerBody().querySelector('[data-testid="milestone-comments-panel"]'),
      '抽屉里没有评论面板 ⇒ 评论没并进来',
    ).toBeTruthy();

    await vi.waitFor(() => {
      expect(mocks.listComments).toHaveBeenCalled();
    });
    expect(mocks.listComments).toHaveBeenCalledWith({
      target_type_code: 'milestone',
      target_id: 5,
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
      document.querySelector('[data-testid="milestone-comment-entry"]'),
    ).toBeNull();
  });

  it('⛔ 没有评论查询权限 ⇒ 评论那一段整个不渲染', async () => {
    mocks.grantedPerms = new Set(['module_pm_project:pm_milestone:detail']);

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      drawerBody().querySelector('[data-testid="milestone-comments-panel"]'),
    ).toBeNull();
  });
});
