import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { TaskOut } from '@/services/api/pm/task';

/**
 * **任务详情抽屉（只读）** 的断言 —— issue #359。
 *
 * 钉死四件事：
 * 1. **只读**：抽屉里**一个可编辑控件都没有**（输入框数为 0）⇒ 它不是第二个编辑弹窗；
 * 2. **数据来自列表行**：打开抽屉**不请求** detail 接口（`getTaskDetail` 不许被调用）；
 * 3. 顶部**不再有**那条讲数据来源的提示框（issue #580 删掉了它 ⇒ 不许复活）；
 * 4. 字段与 `TaskModalForm` 对得上（标题 / 项目 / 里程碑 / 父任务 / 类型 / 状态 / 优先级 /
 *    负责人 / 报告人 / 计划起止 / 实际起止 / 工时 / 评审人 / 标签 / 阻塞原因 / 描述）。
 *
 * ⚠️ **为什么是「浏览器模式」的测试**（同 `TaskModalForm.test.tsx`）：
 *    antd 的 `Drawer` 是 portal 渲染的 ⇒ 只有真浏览器里量得到实际 DOM。
 */

const mocks = vi.hoisted(() => ({
  getDictDataByType: vi.fn(),
  getTaskDetail: vi.fn(),
  /** issue #584：抽屉里的评论列表 */
  listComments: vi.fn(),
  /** issue #584：评论输入框的 @ 候选人（人员远程搜索） */
  listUsers: vi.fn(),
  /**
   * 权限白名单（**null = 全给**）。
   *
   * ⚠️ **默认 null** ⇒ 既有用例的行为一个字没变（全部有权限）。
   *    只有要验「没权限时那个按钮**不出现**」的用例才把它设成集合。
   */
  grantedPerms: null as null | Set<string>,
}));

/**
 * ⚠️ 抽屉现在要问权限（「刷新」按钮按 `…:detail` 门控 ⇒ issue #370）
 *    ⇒ 这里把 `useAccess` 换成可控的假实现。
 */
vi.mock('@umijs/max', () => ({
  useAccess: () => ({
    hasPermission: (perm: string) =>
      mocks.grantedPerms === null ? true : mocks.grantedPerms.has(perm),
  }),
  // ⚠️ issue #584：抽屉里内嵌了评论面板 ⇒ 它要 `useModel('@@initialState')`
  useModel: () => ({ initialState: { currentUser: { id: 99 } } }),
  // service 层要它（不打桩就会报「request is not a function」）
  request: vi.fn(),
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

/*
  ⚠️ 抽屉**打开时**不许用 `getTaskDetail` ⇒ 这里把整个 service 模块换成
  「会记账的假实现」⇒ 万一有人在挂载时就写了 `getTaskDetail(...)`，
  下面那条断言就会红。
  （issue #370 起，**点「刷新」**才会调它 —— 见下面那个 describe。）
*/
vi.mock('@/services/api/pm/task', () => ({
  getTaskDetail: mocks.getTaskDetail,
  // issue #522：AI 拆任务弹窗创建任务时走现有 createTask（本文件不点开弹窗）
  createTask: vi.fn(),
}));

/*
  ⚠️ **issue #584**：抽屉里内嵌了**评论面板** ⇒ ⇒ 评论 service 必须打桩
    （不打桩 ⇒ 会走真的 request 层 ⇒ 401 ⇒ 整个抽屉炸掉）。
*/
vi.mock('@/services/api/pm/comment', () => ({
  listComments: mocks.listComments,
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComments: vi.fn(),
}));

/* ⚠️ 评论输入框的 @ 候选人（人员远程搜索）—— 打桩。 */
vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { TaskDetailDrawer } from './TaskDetailDrawer';

/** 一条完整的任务行（形状对齐后端 `TaskOut`） */
const ROW: TaskOut = {
  id: 21,
  project_id: 1,
  milestone_id: 2,
  parent_id: 3,
  title: '部署服务',
  description: '把服务部署到生产环境',
  type_code: 'feature',
  status_code: 'doing',
  priority_code: 'P1',
  estimate_hours: 8,
  actual_hours: 6.5,
  assignee_id: 7,
  assignee_by: { id: 7, name: '张三' },
  reporter_id: 8,
  reporter_by: { id: 8, name: '李四' },
  reviewers: '3,5',
  labels: '["财务","合规"]',
  start_date: '2026-01-01',
  due_date: '2026-01-10',
  actual_start_date: '2026-01-02',
  actual_end_date: '2026-01-09',
  blocked_reason: '等第三方接口',
};

/** 侧载的名字映射（项目 / 里程碑）与数据集里的任务标题 */
const PROJECT_NAMES = new Map([[1, '项目一']]);
const MILESTONE_NAMES = new Map([[2, '里程碑一']]);
const TASK_TITLES = new Map([[3, '父任务标题']]);

/** 抽屉里的那块内容（portal 渲染 ⇒ 从 document 里找） */
function drawerBody(): HTMLElement {
  const node = document.querySelector<HTMLElement>(
    '[data-testid="task-detail-drawer"]',
  );
  expect(node, '抽屉没渲染出来').toBeTruthy();
  return node as HTMLElement;
}

async function renderDrawer(row: TaskOut | undefined = ROW) {
  return render(
    <TaskDetailDrawer
      open
      record={row}
      onClose={() => {}}
      projectNames={PROJECT_NAMES}
      milestoneNames={MILESTONE_NAMES}
      taskTitles={TASK_TITLES}
    />,
  );
}

beforeEach(() => {
  mocks.getTaskDetail.mockReset();
  // ⚠️ issue #584：评论列表与候选人（默认空列表）
  mocks.listComments.mockResolvedValue({ data: { items: [] } });
  mocks.listUsers.mockResolvedValue({ data: { items: [] } });
  // ⚠️ 权限白名单**每个用例都复位** ⇒ 上一个用例的「没权限」不会毒化下一个
  mocks.grantedPerms = null;
  mocks.getDictDataByType.mockImplementation(async (dictType: string) => ({
    data:
      dictType === 'module_pm_task_status'
        ? [{ dict_value: 'doing', dict_label: '进行中', list_class: 'blue' }]
        : dictType === 'module_pm_task_type'
          ? [{ dict_value: 'feature', dict_label: '功能' }]
          : dictType === 'module_pm_priority'
            ? [{ dict_value: 'P1', dict_label: '高' }]
            : [],
  }));
  // 字典缓存是模块级且**没有 TTL** ⇒ 不清的话前一个用例的结果会毒化后一个
  clearDictOptionsCache();
});

describe('TaskDetailDrawer（issue #359）', () => {
  it('渲染列表行里的字段：标题 / 项目 / 里程碑 / 父任务 / 状态 / 工时 / 描述', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    const body = drawerBody();
    const text = body.textContent ?? '';

    // 标题 / 项目名 / 里程碑名 / 父任务标题
    expect(text).toContain('部署服务');
    expect(text).toContain('项目一');
    expect(text).toContain('里程碑一');
    expect(text).toContain('父任务标题');
    // 状态走 DictTag ⇒ 显示的是**字典标签**（不是线上码）
    expect(text).toContain('进行中');
    // 负责人 / 报告人（后端随行返回的 *_by）
    expect(text).toContain('张三');
    expect(text).toContain('李四');
    // 计划起止 / 实际起止 / 工时
    expect(text).toContain('2026-01-01 ~ 2026-01-10');
    expect(text).toContain('2026-01-02 ~ 2026-01-09');
    expect(text).toContain('8');
    expect(text).toContain('6.5');
    // 评审人（逗号分隔的 id）· 标签（JSON 数组）· 阻塞原因 · 描述
    expect(text).toContain('3、5');
    expect(text).toContain('财务');
    expect(text).toContain('合规');
    expect(text).toContain('等第三方接口');
    expect(text).toContain('把服务部署到生产环境');
  });

  it('顶部**不再有**那条讲数据来源的提示框（issue #580 删掉了它）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    // ⛔ issue #580：人不要那条提示框 ⇒ **钉住「不存在」**（不是删掉断言）
    expect(drawerBody().textContent ?? '').not.toContain('数据来自当前视图快照');
    expect(drawerBody().textContent ?? '').not.toContain('已按最新数据刷新');
    // 也不许有那条蓝色（info）的提示框
    expect(
      drawerBody().querySelector('.ant-alert-info'),
      '那条讲数据来源的 info 提示框又回来了',
    ).toBeFalsy();
  });

  it('**详情区只读**：详情区里一个可编辑控件都没有（输入框数为 0）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    // ⭐ issue #584：评论并进抽屉 ⇒ 「只读」这条**收窄到详情区**
    //    ⇒ 详情区（`task-detail-details`）里仍然一个可编辑控件都没有
    const details = drawerBody().querySelector<HTMLElement>(
      '[data-testid="task-detail-details"]',
    );
    expect(details, '详情区没渲染').toBeTruthy();
    expect(
      details?.querySelectorAll('input').length,
      '详情区里不该有输入框（它不是第二个编辑弹窗）',
    ).toBe(0);
    expect(details?.querySelectorAll('textarea').length).toBe(0);
    expect(details?.querySelectorAll('select').length).toBe(0);
  });

  it('⭐ 整个抽屉里**唯一的**可编辑控件是那个评论输入框（issue #584）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    const body = drawerBody();
    // 输入框（`input`）仍然是 0 —— `Mentions` 用的是 `textarea`
    expect(body.querySelectorAll('input').length).toBe(0);
    expect(body.querySelectorAll('select').length).toBe(0);
    // ⇒ 只有一个 `textarea` ⇒ 就是底部那个评论输入框
    expect(
      body.querySelectorAll('textarea').length,
      '抽屉里不止一个可编辑控件 ⇒ 评论输入框重复了',
    ).toBe(1);
    expect(
      body.querySelector('[data-testid="task-comment-input"] textarea'),
      '评论输入框没渲染出来',
    ).toBeTruthy();
  });

  it('⭐ 评论**并进抽屉**了：面板 · 列表 · 输入框都在抽屉里（issue #584）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      drawerBody().querySelector('[data-testid="task-comments-panel"]'),
      '抽屉里没有评论面板 ⇒ 评论没并进来',
    ).toBeTruthy();
    expect(
      drawerBody().querySelector('[data-testid="task-comment-editor"]'),
      '抽屉里没有评论输入区',
    ).toBeTruthy();
  });

  it('⛔ 没有评论 query 权限 ⇒ 抽屉里**不渲染**评论那一段（issue #584）', async () => {
    mocks.grantedPerms = new Set(['module_pm_project:pm_task:query']);

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      drawerBody().querySelector('[data-testid="task-detail-comments"]'),
      '没评论权限却渲染了评论区',
    ).toBeFalsy();
  });

  it('打开抽屉**不请求** detail 接口（数据来自列表行）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(mocks.getTaskDetail).not.toHaveBeenCalled();
  });
});

/**
 * **「刷新」按钮**（issue #370）。
 *
 * 钉死四件事：
 * 1. **有 `module_pm_project:pm_task:detail` 权限** ⇒ 按钮**显示**
 *    ⇒ 点它 ⇒ 请求 `getTaskDetail` ⇒ 抽屉内容变最新 + 标注变「已按最新数据刷新」；
 * 2. **没有**该权限 ⇒ 按钮**不出现**（不是 disabled）⇒ 抽屉其余功能**完全不受影响**；
 * 3. 刷新失败 ⇒ 抽屉里有**错误提示**，**其余内容仍可看**（不是整页错误）；
 * 4. 「刷新」是**按钮**不是输入控件 ⇒ 「只读」这条性质**没被破坏**。
 */
describe('TaskDetailDrawer 的「刷新」按钮（issue #370）', () => {
  /** 抽屉里的「刷新」按钮（没权限时是 null） */
  function refreshButton(): HTMLElement | null {
    return drawerBody().querySelector<HTMLElement>(
      '[data-testid="task-detail-refresh"]',
    );
  }

  it('有 `…:detail` 权限 ⇒ 显示「刷新」按钮；点它 ⇒ 请求 detail 接口 ⇒ 内容变最新', async () => {
    mocks.getTaskDetail.mockResolvedValue({
      data: { ...ROW, title: '部署服务（已刷新）' },
    });

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    const button = refreshButton();
    expect(button, '有 `…:detail` 权限却看不到「刷新」按钮').toBeTruthy();

    button?.click();

    await vi.waitFor(() => {
      expect(mocks.getTaskDetail).toHaveBeenCalledWith(ROW.id);
    });
    // 内容换成最新数据
    await vi.waitFor(() => {
      expect(drawerBody().textContent ?? '').toContain('部署服务（已刷新）');
    });
    // ⛔ issue #580：顶部**不再有**那条讲数据来源的提示框
    //    ⇒ 刷新后也**不许**冒出另一条提示（数据新不新，看抽屉里的字段）
    expect(drawerBody().textContent ?? '').not.toContain('已按最新数据刷新');
    expect(drawerBody().textContent ?? '').not.toContain('数据来自当前视图快照');
  });

  it('没有 `…:detail` 权限 ⇒ 按钮**不出现**（抽屉其余功能完全不受影响）', async () => {
    // 只给 query（**不给** detail）⇒ 典型的「有 update 没 detail」那种角色
    mocks.grantedPerms = new Set(['module_pm_project:pm_task:query']);

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      refreshButton(),
      '没 `…:detail` 权限却出现了「刷新」按钮 ⇒ 点了就报错',
    ).toBeFalsy();
    // 抽屉**照常能用**（列表快照看得见）
    expect(drawerBody().textContent ?? '').toContain('部署服务');
    // ⛔ issue #580：顶部没有那条讲数据来源的提示框（不管有没有刷新权限）
    expect(drawerBody().textContent ?? '').not.toContain('数据来自当前视图快照');
    // 也没请求 detail 接口
    expect(mocks.getTaskDetail).not.toHaveBeenCalled();
  });

  it('刷新失败 ⇒ 抽屉里有错误提示，其余内容**仍可看**（不是整页错误）', async () => {
    mocks.getTaskDetail.mockRejectedValue(new Error('权限不足'));

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    refreshButton()?.click();

    await vi.waitFor(() => {
      expect(
        drawerBody().querySelector('[data-testid="task-detail-refresh-error"]'),
        '刷新失败却没有错误提示 ⇒ 用户只看到「点了没反应」',
      ).toBeTruthy();
    });
    expect(drawerBody().textContent ?? '').toContain('权限不足');
    // ⚠️ **其余内容仍可看**（不是把整个抽屉变成错误页）
    expect(
      drawerBody().querySelector('[data-testid="task-detail-descriptions"]'),
      '刷新失败把抽屉内容也弄没了 ⇒ 应该是「一条提示 + 内容照常」',
    ).toBeTruthy();
    expect(drawerBody().textContent ?? '').toContain('部署服务');
  });

  it('有 `…:create` 权限 ⇒ 显示「AI 拆任务」入口按钮（issue #522）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      drawerBody().querySelector('[data-testid="task-ai-split-button"]'),
      '有 `…:create` 权限却没有「AI 拆任务」入口',
    ).toBeTruthy();
  });

  it('没有 `…:create` 权限 ⇒ 「AI 拆任务」入口**不出现**（不是 disabled）', async () => {
    mocks.grantedPerms = new Set(['module_pm_project:pm_task:detail']);

    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    expect(
      drawerBody().querySelector('[data-testid="task-ai-split-button"]'),
      '没 `…:create` 权限却出现了「AI 拆任务」入口 ⇒ 点了就报错',
    ).toBeFalsy();
  });

  it('「刷新」是**按钮**不是输入控件 ⇒ 「详情区只读」这条性质没被破坏', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });

    const details = drawerBody().querySelector<HTMLElement>(
      '[data-testid="task-detail-details"]',
    );
    expect(details?.querySelectorAll('input').length).toBe(0);
    expect(details?.querySelectorAll('textarea').length).toBe(0);
    expect(details?.querySelectorAll('select').length).toBe(0);
  });
});

/**
 * ⭐ **详情区的排版**（issue #599）。
 *
 * 人 2026-12-24 原话：「显示任务详情的部分只有一列，请优化这个界面，
 * 把任务详情做成两列或者三列展示，比如类型，优先级这种比较小的字段可以展示一行三列，
 * 任务描述这种比较长的，展示一行一列」
 *
 * 钉死三件事：
 * 1. 宽屏下详情区是**三列**（不是一列）；
 * 2. **长字段独占一行**（标题 / 描述 / 阻塞原因 / 标签 ⇒ 整行的 `colSpan`）；
 * 3. ⛔ **字段内容一个字没改**（既有那批字段断言全部保持通过）。
 */
describe('TaskDetailDrawer · ⭐ 详情区响应式多列（issue #599）', () => {
  beforeAll(async () => {
    // 抽屉是 760px 宽 ⇒ 用桌面宽的视口量（窄视口下 antd 会按断点变一列）
    await page.viewport(1440, 900);
  });

  afterAll(async () => {
    await page.viewport(414, 896);
  });

  /** 详情区里的每一行（antd Descriptions 的行） */
  function rows(): HTMLElement[] {
    return Array.from(
      drawerBody().querySelectorAll<HTMLElement>('.ant-descriptions-row'),
    );
  }

  it('宽屏下详情区是**三列**（类型 / 状态 / 优先级 那种小字段一行三个）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });
    await vi.waitFor(() => {
      expect(rows().length, '详情区没渲染出任何一行').toBeGreaterThan(0);
    });

    // ⇒ 至少有一行是**三格**（三列并排）
    const threeCellRow = rows().find((row) => row.querySelectorAll('td').length === 3);
    expect(
      threeCellRow,
      '没有一行是三格 ⇒ 详情区还是一列',
    ).toBeTruthy();
  });

  it('**长字段独占一行**（标题 / 描述 / 阻塞原因 / 标签 整行）', async () => {
    await renderDrawer();

    await vi.waitFor(() => {
      expect(drawerBody()).toBeTruthy();
    });
    await vi.waitFor(() => {
      expect(rows().length).toBeGreaterThan(0);
    });

    // 整行的格子 ⇒ 一个 `td` 跨满三列
    const fullRow = rows().find((row) => {
      const cells = row.querySelectorAll('td');
      return cells.length === 1 && (cells[0] as HTMLTableCellElement).colSpan === 3;
    });
    expect(fullRow, '没有整行的字段 ⇒ 长字段没独占一行').toBeTruthy();

    // 标题那一行就是整行（它是最靠前的长字段）
    const firstRow = rows()[0];
    expect(firstRow.textContent ?? '').toContain('任务标题');
    expect(
      (firstRow.querySelector('td') as HTMLTableCellElement).colSpan,
      '任务标题没有独占整行',
    ).toBe(3);
  });
});
