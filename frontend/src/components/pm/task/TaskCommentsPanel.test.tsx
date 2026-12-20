import { beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

/**
 * **任务评论面板**（issue #470）的断言。
 *
 * 钉死五件事：
 * 1. **列表渲染**：作者 / 内容 / 时间 / @ 了谁；
 * 2. **能发评论**：内容必填 ⇒ 发出去后立刻出现在列表里；
 * 3. **能 @ 人**：按姓名远程搜（复用 `listUsers`）⇒ 选中的人进 `mentions`（**对象**形状）；
 * 4. **权限门控**：没有 `…:create` ⇒ **不渲染输入框**（只读列表）；
 * 5. **自己的评论可改可删 · 别人的只读**（别人的评论上没有编辑/删除按钮）。
 *
 * ⚠️ **为什么是「浏览器模式」的测试**（同 `TaskDetailDrawer.test.tsx`）：
 *    antd 的 `Drawer` / `Select` 都是 portal 渲染的 ⇒ 只有真浏览器里量得到实际 DOM。
 */

const mocks = vi.hoisted(() => ({
  listComments: vi.fn(),
  createComment: vi.fn(),
  updateComment: vi.fn(),
  deleteComments: vi.fn(),
  listUsers: vi.fn(),
  /** 权限白名单（null = 全给） */
  grantedPerms: null as null | Set<string>,
  /** 当前登录用户 id */
  currentUserId: 1 as number | null,
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({
    hasPermission: (perm: string) =>
      mocks.grantedPerms === null ? true : mocks.grantedPerms.has(perm),
  }),
  useModel: () => ({
    initialState: {
      currentUser: {
        id: mocks.currentUserId,
        name: '管理员',
        username: 'admin',
      },
    },
  }),
}));

vi.mock('@/services/api/pm/comment', () => ({
  listComments: mocks.listComments,
  createComment: mocks.createComment,
  updateComment: mocks.updateComment,
  deleteComments: mocks.deleteComments,
}));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import type { CommentOut } from '@/services/api/pm/comment';
import type { TaskOut } from '@/services/api/pm/task';
import { TaskCommentsPanel } from './TaskCommentsPanel';

/** 被评论的任务 */
const TASK: TaskOut = { id: 12, title: '需求分析' };

/** 一条评论（自己的） */
const OWN_COMMENT: CommentOut = {
  id: 101,
  target_type_code: 'task',
  target_id: 12,
  content: '**加粗**的一段',
  mentions: { user_ids: [1], user_names: { '1': '管理员' } },
  created_id: 1,
  created_by: { id: 1, name: '管理员' },
  created_time: '2026-12-20T08:00:00',
};

/** 一条别人的评论 */
const OTHER_COMMENT: CommentOut = {
  id: 102,
  target_type_code: 'task',
  target_id: 12,
  content: '我先看看',
  mentions: null,
  created_id: 7,
  created_by: { id: 7, name: '张三' },
  created_time: '2026-12-20T09:00:00',
};

/** 面板里的那块内容（portal 渲染 ⇒ 从 document 里找） */
function panel(): HTMLElement {
  const node = document.querySelector<HTMLElement>(
    '[data-testid="task-comments-panel"]',
  );
  expect(node, '评论面板没渲染出来').toBeTruthy();
  return node as HTMLElement;
}

/** 评论条目 */
function items(): HTMLElement[] {
  return Array.from(
    panel().querySelectorAll<HTMLElement>('[data-testid="task-comment-item"]'),
  );
}

/** 渲染面板并等列表出来 */
async function renderPanel() {
  const view = render(
    <TaskCommentsPanel open task={TASK} onClose={() => {}} />,
  );
  await vi.waitFor(() => {
    expect(panel()).toBeTruthy();
  });
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.grantedPerms = null;
  mocks.currentUserId = 1;
  mocks.listComments.mockResolvedValue({
    data: { items: [OWN_COMMENT, OTHER_COMMENT] },
  });
  mocks.createComment.mockResolvedValue({ data: OWN_COMMENT });
  mocks.updateComment.mockResolvedValue({ data: OWN_COMMENT });
  mocks.deleteComments.mockResolvedValue({ data: null });
  mocks.listUsers.mockResolvedValue({
    data: { items: [{ id: 7, name: '张三' }, { id: 8, name: '李四' }] },
  });
});

describe('TaskCommentsPanel（issue #470）', () => {
  it('列出该任务的全部评论：作者 / 内容 / 时间 / @ 了谁', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const text = panel().textContent ?? '';
    // 作者
    expect(text).toContain('管理员');
    expect(text).toContain('张三');
    // 内容（Markdown 渲染 ⇒ 纯文本也在）
    expect(text).toContain('加粗');
    expect(text).toContain('我先看看');
    // @ 了谁
    expect(panel().querySelectorAll('[data-testid="task-comment-mention"]').length).toBe(1);
    expect(text).toContain('@管理员');
  });

  it('按 target_type_code=task + target_id 取评论（一次全取，不分页）', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(mocks.listComments).toHaveBeenCalled();
    });
    expect(mocks.listComments).toHaveBeenCalledWith({
      target_type_code: 'task',
      target_id: 12,
      page_no: 1,
      page_size: 100,
    });
  });

  it('能发新评论：内容必填 ⇒ 发出去后立刻出现在列表里', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const textarea = panel().querySelector('textarea');
    expect(textarea, '没有输入框').toBeTruthy();

    await userEvent.fill(textarea as HTMLTextAreaElement, '新的评论');
    await userEvent.click(panel().querySelector('[data-testid="task-comment-send"]') as HTMLElement);

    await vi.waitFor(() => {
      expect(mocks.createComment).toHaveBeenCalled();
    });

    const [payload] = mocks.createComment.mock.calls[0] as unknown as [
      { target_type_code: string; target_id: number; content: string },
    ];
    expect(payload.target_type_code).toBe('task');
    expect(payload.target_id).toBe(12);
    expect(payload.content).toBe('新的评论');

    // 发完重新取列表 ⇒ 新的评论立刻在列表里
    await vi.waitFor(() => {
      expect(mocks.listComments.mock.calls.length).toBeGreaterThan(1);
    });
  });

  it('列表**按时间正序**（先发的在上面）', async () => {
    // 后端给的是倒序 ⇒ 前端要自己排一遍
    mocks.listComments.mockResolvedValue({
      data: { items: [OTHER_COMMENT, OWN_COMMENT] },
    });

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const [first, second] = items();
    expect(first.getAttribute('data-comment-id')).toBe('101');
    expect(second.getAttribute('data-comment-id')).toBe('102');
  });

  it('⛔ 没有 create 权限 ⇒ **不渲染输入框**（只读列表）', async () => {
    mocks.grantedPerms = new Set(['module_pm_comment:pm_comment:query']);

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    expect(panel().querySelector('textarea')).toBeNull();
    expect(panel().querySelector('[data-testid="task-comment-editor"]')).toBeNull();
  });

  it('自己的评论能编辑能删除；别人的评论只读（没有编辑/删除按钮）', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const [own, other] = items();
    expect(
      own.querySelector('[data-testid="task-comment-edit"]'),
      '自己的评论上没有「编辑」按钮',
    ).toBeTruthy();
    expect(
      own.querySelector('[data-testid="task-comment-delete"]'),
      '自己的评论上没有「删除」按钮',
    ).toBeTruthy();
    expect(
      other.querySelector('[data-testid="task-comment-edit"]'),
      '别人的评论上有「编辑」按钮 ⇒ 不是只读',
    ).toBeNull();
    expect(
      other.querySelector('[data-testid="task-comment-delete"]'),
      '别人的评论上有「删除」按钮 ⇒ 不是只读',
    ).toBeNull();
  });

  it('没有 update / delete 权限 ⇒ 连自己的评论也没有编辑/删除按钮', async () => {
    mocks.grantedPerms = new Set([
      'module_pm_comment:pm_comment:query',
      'module_pm_comment:pm_comment:create',
    ]);

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    expect(panel().querySelector('[data-testid="task-comment-edit"]')).toBeNull();
    expect(panel().querySelector('[data-testid="task-comment-delete"]')).toBeNull();
  });
});

/**
 * **@ 选择器**（issue #470 的验收标准之一）。
 *
 * - 按姓名**远程搜索**（复用 `listUsers`，与项目编辑弹窗「负责人」同一套）；
 * - 选中的人进 `mentions` ⇒ ⛔ **必须是对象** `{"user_ids": [...]}`（发数组后端 422）。
 */
describe('TaskCommentsPanel 的 @ 选择器（issue #470）', () => {
  it('按姓名远程搜索候选（listUsers）', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const combobox = panel().querySelector(
      '[data-testid="task-comment-mention-select"] input[role="combobox"]',
    ) as HTMLInputElement;
    expect(combobox, '没有 @ 选择器').toBeTruthy();

    await userEvent.type(combobox, '张');

    await vi.waitFor(() => {
      expect(mocks.listUsers).toHaveBeenCalled();
    });
    expect(mocks.listUsers).toHaveBeenCalledWith({
      page_no: 1,
      page_size: 100,
      name: '张',
    });
  });

  it('选中的人进 mentions ⇒ 发出去的是**对象** {"user_ids": [...]}', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const combobox = panel().querySelector(
      '[data-testid="task-comment-mention-select"] input[role="combobox"]',
    ) as HTMLInputElement;
    await userEvent.click(combobox);
    await userEvent.type(combobox, '张');

    // 候选在 portal 里的下拉里（取**可见**的那个下拉 ⇒ 不能用 getByRole 的第一个）
    await vi.waitFor(() => {
      const dropdown = document.querySelector(
        '.ant-select-dropdown:not(.ant-select-dropdown-hidden)',
      );
      expect(dropdown, '下拉没打开').toBeTruthy();
      const option = Array.from(
        dropdown?.querySelectorAll<HTMLElement>('.ant-select-item-option') ?? [],
      ).find((node) => node.textContent?.includes('张三'));
      expect(option, '下拉里没有「张三」这个候选').toBeTruthy();
    });
    const dropdown = document.querySelector(
      '.ant-select-dropdown:not(.ant-select-dropdown-hidden)',
    );
    const option = Array.from(
      dropdown?.querySelectorAll<HTMLElement>('.ant-select-item-option') ?? [],
    ).find((node) => node.textContent?.includes('张三')) as HTMLElement;
    await userEvent.click(option);

    const textarea = panel().querySelector('textarea');
    await userEvent.fill(textarea as HTMLTextAreaElement, '@你看看');
    await userEvent.click(
      panel().querySelector('[data-testid="task-comment-send"]') as HTMLElement,
    );

    await vi.waitFor(() => {
      expect(mocks.createComment).toHaveBeenCalled();
    });

    const [payload] = mocks.createComment.mock.calls[0] as unknown as [
      { mentions: { user_ids: number[] } },
    ];
    // ⛔ 不是数组
    expect(Array.isArray(payload.mentions)).toBe(false);
    expect(payload.mentions.user_ids).toEqual([7]);
  });
});
