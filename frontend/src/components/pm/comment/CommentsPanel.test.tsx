import { beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';

/**
 * **评论面板**（通用）的断言。
 *
 * 钉死五件事（issue #470 的既有口径，泛化后**一个字不许变**）：
 * 1. **列表渲染**：作者 / 内容 / 时间 / @ 了谁；
 * 2. **能发评论**：内容必填 ⇒ 发出去后立刻出现在列表里；
 * 3. **能 @ 人**：按姓名远程搜（复用 `listUsers`）⇒ 选中的人进 `mentions`（**对象**形状）；
 * 4. **权限门控**：没有 `…:create` ⇒ **不渲染输入框**（只读列表）；
 * 5. **自己的评论可改可删 · 别人的只读**（别人的评论上没有编辑/删除按钮）。
 *
 * 外加 issue #493 的三条：
 * 6. **目标类型白名单**：五类都发请求；**其它值一个请求都不发**；
 * 7. **内嵌形态**（页签里用）：不套抽屉，内容照样在；
 * 8. 请求里的 `target_type_code` / `target_id` **跟着 props 走**。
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
import { CommentsPanel } from './CommentsPanel';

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

/** ⭐ 一条**回复**（issue #564：挂在 `OWN_COMMENT` 下面） */
const REPLY_COMMENT: CommentOut = {
  id: 103,
  target_type_code: 'task',
  target_id: 12,
  parent_id: 101,
  content: '收到，我来跟进',
  mentions: null,
  created_id: 1,
  created_by: { id: 1, name: '管理员' },
  created_time: '2026-12-20T10:00:00',
};

/** ⭐ 一条**别人的回复**（只读 ⇒ 没有编辑 / 删除） */
const OTHER_REPLY_COMMENT: CommentOut = {
  ...REPLY_COMMENT,
  id: 104,
  created_id: 7,
  created_by: { id: 7, name: '张三' },
  created_time: '2026-12-20T11:00:00',
};

/** 面板里的那块内容（portal 渲染 ⇒ 从 document 里找） */
function panel(): HTMLElement {
  const node = document.querySelector<HTMLElement>(
    '[data-testid="comments-panel"]',
  );
  expect(node, '评论面板没渲染出来').toBeTruthy();
  return node as HTMLElement;
}

/** 评论条目 */
function items(): HTMLElement[] {
  return Array.from(
    panel().querySelectorAll<HTMLElement>('[data-testid="comment-item"]'),
  );
}

/** 渲染面板并等列表出来（任务侧口径：`target_type_code='task'` + `target_id=12`） */
async function renderPanel() {
  const view = await render(
    <CommentsPanel
      open
      targetTypeCode="task"
      targetId={12}
      onClose={() => {}}
    />,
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
    data: {
      items: [
        { id: 7, name: '张三' },
        { id: 8, name: '李四' },
      ],
    },
  });
});

describe('CommentsPanel（issue #470 的任务侧口径 · 泛化后不变）', () => {
  it('列出该目标的全部评论：作者 / 内容 / 时间 / @ 了谁', async () => {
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
    expect(
      panel().querySelectorAll('[data-testid="comment-mention"]').length,
    ).toBe(1);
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
    await userEvent.click(
      panel().querySelector('[data-testid="comment-send"]') as HTMLElement,
    );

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
    expect(panel().querySelector('[data-testid="comment-editor"]')).toBeNull();
  });

  it('⛔ 任何评论都没有「编辑」按钮（issue #654：留言不能编辑）；自己的评论能删除', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const [own, other] = items();
    expect(
      own.querySelector('[data-testid="comment-edit"]'),
      '自己的评论上**也不该**有「编辑」按钮（issue #654）',
    ).toBeNull();
    expect(
      own.querySelector('[data-testid="comment-delete"]'),
      '自己的评论上没有「删除」按钮',
    ).toBeTruthy();
    expect(
      other.querySelector('[data-testid="comment-edit"]'),
      '别人的评论上有「编辑」按钮 ⇒ 不是只读',
    ).toBeNull();
    expect(
      other.querySelector('[data-testid="comment-delete"]'),
      '别人的评论上有「删除」按钮 ⇒ 不是只读',
    ).toBeNull();
  });

  it('没有 update / delete 权限 ⇒ 连自己的评论也没有删除按钮（issue #654：任何评论都没有编辑按钮）', async () => {
    mocks.grantedPerms = new Set([
      'module_pm_comment:pm_comment:query',
      'module_pm_comment:pm_comment:create',
    ]);

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    expect(panel().querySelector('[data-testid="comment-edit"]')).toBeNull();
    expect(panel().querySelector('[data-testid="comment-delete"]')).toBeNull();
  });
});

/**
 * **@ 选人**（issue #470 的验收标准之一 · **issue #584 改成「输入框内 @」**）。
 *
 * - 输入 `@` ⇒ 按姓名**远程搜索**（复用 `listUsers`，与项目编辑弹窗「负责人」同一套）；
 * - 选中的人进 `mentions` ⇒ ⛔ **必须是对象** `{"user_ids": [...]}`（发数组后端 422）；
 * - ⭐ **issue #584：只有「一个」输入框**（antd `Mentions`）⇒
 *   **那个独立的「@ 某人」多选下拉没有了**（`…comment-mention-select` 这个 testid 也没了）。
 */
describe('CommentsPanel 的 @ 选人（issue #584：单输入框内 @）', () => {
  /** 面板里的那个输入框（`Mentions` ⇒ 一个 `textarea`） */
  function input(): HTMLTextAreaElement {
    const node = panel().querySelector<HTMLTextAreaElement>(
      '[data-testid="comment-input"] textarea',
    );
    expect(node, '没有评论输入框').toBeTruthy();
    return node as HTMLTextAreaElement;
  }

  it('⛔ 输入框**只有一个**（那个独立的「@ 某人」下拉没有了）', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    expect(
      panel().querySelector('[data-testid="comment-mention-select"]'),
      '那个独立的「@ 某人」下拉又回来了',
    ).toBeNull();
    expect(panel().querySelectorAll('textarea').length).toBe(1);
  });

  it('输入 `@` ⇒ 按姓名远程搜候选（listUsers）', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    await userEvent.type(input(), '@zh');

    await vi.waitFor(() => {
      expect(mocks.listUsers).toHaveBeenCalled();
    });
    expect(mocks.listUsers).toHaveBeenCalledWith({
      page_no: 1,
      page_size: 100,
      name: 'zh',
    });
  });

  it('选中候选 ⇒ 内容里出现 `@张三` ⇒ 发出去的是**对象** {"user_ids": [...]}', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    await userEvent.type(input(), '@zh');

    // 候选在 portal 里的下拉里
    await vi.waitFor(() => {
      const dropdown = document.querySelector(
        '.ant-mentions-dropdown:not(.ant-mentions-dropdown-hidden)',
      );
      expect(dropdown, '下拉没打开').toBeTruthy();
      const option = Array.from(
        dropdown?.querySelectorAll<HTMLElement>('.ant-mentions-dropdown-menu-item') ?? [],
      ).find((node) => node.textContent?.includes('张三'));
      expect(option, '下拉里没有「张三」这个候选').toBeTruthy();
    });
    const dropdown = document.querySelector(
      '.ant-mentions-dropdown:not(.ant-mentions-dropdown-hidden)',
    );
    const option = Array.from(
      dropdown?.querySelectorAll<HTMLElement>('.ant-mentions-dropdown-menu-item') ?? [],
    ).find((node) => node.textContent?.includes('张三')) as HTMLElement;
    await userEvent.click(option);

    // 选中后内容里就是「@张三」
    await vi.waitFor(() => {
      expect(input().value).toContain('@张三');
    });

    await userEvent.click(
      panel().querySelector('[data-testid="comment-send"]') as HTMLElement,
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

  it('⭐ 把 `@张三` 三个字删掉 ⇒ 发送时**不再算**他被 @（issue #584）', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    await userEvent.type(input(), '@zh');
    await vi.waitFor(() => {
      const dropdown = document.querySelector(
        '.ant-mentions-dropdown:not(.ant-mentions-dropdown-hidden)',
      );
      expect(dropdown, '下拉没打开').toBeTruthy();
    });
    const dropdown = document.querySelector(
      '.ant-mentions-dropdown:not(.ant-mentions-dropdown-hidden)',
    );
    const option = Array.from(
      dropdown?.querySelectorAll<HTMLElement>('.ant-mentions-dropdown-menu-item') ?? [],
    ).find((node) => node.textContent?.includes('张三')) as HTMLElement;
    await userEvent.click(option);

    await vi.waitFor(() => {
      expect(input().value).toContain('@张三');
    });

    // ⇒ 把 `@张三` 从文字里删掉（只留「你好」）
    await userEvent.fill(input(), '你好');

    await userEvent.click(
      panel().querySelector('[data-testid="comment-send"]') as HTMLElement,
    );

    await vi.waitFor(() => {
      expect(mocks.createComment).toHaveBeenCalled();
    });
    const [payload] = mocks.createComment.mock.calls[0] as unknown as [
      { mentions: { user_ids: number[] } },
    ];
    expect(payload.mentions.user_ids).toEqual([]);
  });
});

/**
 * **issue #493：泛化到 5 类目标**。
 *
 * - 请求里的 `target_type_code` / `target_id` **跟着 props 走**；
 * - ⛔ **白名单**：不在五类里的目标类型 ⇒ **一个请求都不发**。
 */
describe('CommentsPanel 的目标类型白名单（issue #493）', () => {
  const CASES = [
    { code: 'task', id: 1 },
    { code: 'milestone', id: 2 },
    { code: 'risk', id: 4 },
  ] as const;

  for (const item of CASES) {
    it(`${item.code} ⇒ 请求里带 target_type_code=${item.code} + target_id=${item.id}`, async () => {
      await render(
        <CommentsPanel
          open
          targetTypeCode={item.code}
          targetId={item.id}
          onClose={() => {}}
        />,
      );

      await vi.waitFor(() => {
        expect(mocks.listComments).toHaveBeenCalled();
      });
      expect(mocks.listComments).toHaveBeenCalledWith({
        target_type_code: item.code,
        target_id: item.id,
        page_no: 1,
        page_size: 100,
      });
    });
  }

  it('⛔ 不在白名单里的目标类型（document）⇒ **一个请求都不发**', async () => {
    await render(
      <CommentsPanel
        open
        targetTypeCode="document"
        targetId={9}
        onClose={() => {}}
      />,
    );

    // 给点时间让「万一发了请求」发生
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(mocks.listComments).not.toHaveBeenCalled();
    expect(mocks.createComment).not.toHaveBeenCalled();
    expect(mocks.updateComment).not.toHaveBeenCalled();
    expect(mocks.deleteComments).not.toHaveBeenCalled();
    // 面板本身也不渲染（不假装有）
    expect(document.querySelector('[data-testid="comments-panel"]')).toBeNull();
  });

  /**
   * ⭐ **issue #591**：评论只留 **任务 / 里程碑 / 风险** 三维。
   *
   * 人 2026-12-24 原话：「评论只做 任务，里程碑，风险 三个维度，不用做项目的评论」
   * ⇒ ⇒ `project` 与 `meeting` **不再被支持** ⇒ ⇒ **一个请求都不发**。
   */
  it.each([
    ['project', 3],
    ['meeting', 5],
  ])(
    '⛔ %s ⇒ **不再被支持**（一个请求都不发 · issue #591）',
    async (code, id) => {
      await render(
        <CommentsPanel
          open
          targetTypeCode={code}
          targetId={id}
          onClose={() => {}}
        />,
      );

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(mocks.listComments).not.toHaveBeenCalled();
      expect(mocks.createComment).not.toHaveBeenCalled();
      // 面板本身也不渲染（不假装有）
      expect(document.querySelector('[data-testid="comments-panel"]')).toBeNull();
    },
  );

  it("⭐ 测试 id 前缀：传 'task' ⇒ id 变成 task-comments-panel（**既有 e2e 脚本靠它定位**）", async () => {
    await render(
      <CommentsPanel
        open
        targetTypeCode="task"
        targetId={12}
        onClose={() => {}}
        testIdPrefix="task"
      />,
    );

    await vi.waitFor(() => {
      expect(
        document.querySelector('[data-testid="task-comments-panel"]'),
        '任务侧的测试 id 变了 ⇒ 既有 e2e 脚本会红',
      ).toBeTruthy();
    });
    expect(
      document.querySelector('[data-testid="comments-panel"]'),
      '不该同时出现两个面板 id',
    ).toBeNull();
  });

  it('内嵌形态（页签里用）：不套抽屉，内容照样在，请求参数照样对', async () => {
    await render(
      <CommentsPanel embedded targetTypeCode="task" targetId={3} />,
    );

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });
    expect(
      document.querySelector('[data-testid="comments-panel-embedded"]'),
    ).toBeTruthy();
    expect(mocks.listComments).toHaveBeenCalledWith({
      target_type_code: 'task',
      target_id: 3,
      page_no: 1,
      page_size: 100,
    });
  });
});

/**
 * **issue #564：评论区改版（卡片式 + 嵌套回复）**。
 *
 * 钉死七件事：
 * 1. **卡片式渲染**（每条评论是一张卡片容器）；
 * 2. **头像**取姓名首字 · 同一个名字两次渲染**颜色一致**；
 * 3. **@ 的人**是**蓝色行内**（⛔ **不是灰色 Tag**）；
 * 4. 点「回复」⇒ 展开输入框 ⇒ 发送 ⇒ `createComment` 收到 **`parent_id`**；
 * 5. 父评论下**缩进**显示回复；
 * 6. ⭐ **删掉有子回复的父评论**（软删 ⇒ 子回复仍返回）⇒ ⇒ **不崩** + **孤儿回复仍显示**；
 * 7. 「编辑 / 删除」**只在自己的评论上**出现（**回复也一样**）。
 */
describe('CommentsPanel 的卡片式 + 嵌套回复（issue #564）', () => {
  it('① 卡片式渲染：每条评论是一张卡片容器（头像 / 姓名 / 时间 / 内容）', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const cards = panel().querySelectorAll('[data-testid="comment-card"]');
    expect(cards.length, '每条评论都该有一张卡片').toBe(2);
    for (const card of Array.from(cards)) {
      expect(card.querySelector('[data-testid="comment-avatar"]')).toBeTruthy();
      expect(card.querySelector('[data-testid="comment-author"]')).toBeTruthy();
      expect(card.querySelector('[data-testid="comment-time"]')).toBeTruthy();
      expect(
        card.querySelector('[data-testid="comment-content"]'),
      ).toBeTruthy();
    }
  });

  it('② 头像取姓名首字；同一个名字两次渲染颜色一致', async () => {
    mocks.listComments.mockResolvedValue({
      data: {
        items: [
          { ...OTHER_COMMENT, id: 201, created_by: { id: 7, name: '张三' } },
          { ...OTHER_COMMENT, id: 202, created_by: { id: 8, name: '张三' } },
        ],
      },
    });

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const avatars = Array.from(
      panel().querySelectorAll<HTMLElement>('[data-testid="comment-avatar"]'),
    );
    expect(avatars.length).toBe(2);
    // 首字
    expect(avatars[0].textContent).toBe('张');
    expect(avatars[1].textContent).toBe('张');
    // 底色**稳定**（同一个名字 ⇒ 同一个颜色）
    expect(avatars[0].style.background).not.toBe('');
    expect(avatars[0].style.background).toBe(avatars[1].style.background);
  });

  it('③ @ 的人是蓝色行内（⛔ 不是灰色 Tag）', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const mention = panel().querySelector<HTMLElement>(
      '[data-testid="comment-mention"]',
    );
    expect(mention, '没有 @ 的人').toBeTruthy();
    // ⛔ 不是 Tag（旧的灰色 Tag 口径）
    expect(mention?.closest('.ant-tag')).toBeNull();
    expect(panel().querySelectorAll('.ant-tag').length).toBe(0);
    // 蓝色
    expect(mention?.style.color).toBe('rgb(22, 119, 255)');
  });

  it('③ 内容里**有** @ 文字 ⇒ 就地染蓝（行内），不再在后面追加一份', async () => {
    mocks.listComments.mockResolvedValue({
      data: {
        items: [
          {
            ...OWN_COMMENT,
            content: '请 @管理员 看下这个',
            mentions: { user_ids: [1], user_names: { '1': '管理员' } },
          },
        ],
      },
    });

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(1);
    });

    const content = panel().querySelector<HTMLElement>(
      '[data-testid="comment-content"]',
    );
    const inline = content?.querySelector<HTMLElement>(
      '[data-testid="comment-mention"]',
    );
    expect(inline, '内容里的 @ 没有就地染蓝').toBeTruthy();
    expect(inline?.style.color).toBe('rgb(22, 119, 255)');
    // 只染了一处（⛔ 没有重复追加）
    expect(
      panel().querySelectorAll('[data-testid="comment-mention"]').length,
    ).toBe(1);
  });

  it('④ 点「回复」⇒ 展开输入框 ⇒ 发送 ⇒ createComment 收到 parent_id = 父评论 id', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    // 点第一条（自己的那条 · id=101）的「回复」
    await userEvent.click(
      panel().querySelector('[data-testid="comment-reply"]') as HTMLElement,
    );

    const editor = panel().querySelector<HTMLElement>(
      '[data-testid="comment-reply-editor"]',
    );
    expect(editor, '回复输入框没展开').toBeTruthy();

    const textarea = editor?.querySelector('textarea') as HTMLTextAreaElement;
    await userEvent.fill(textarea, '这是一条回复');

    await userEvent.click(
      panel().querySelector(
        '[data-testid="comment-reply-send"]',
      ) as HTMLElement,
    );

    await vi.waitFor(() => {
      expect(mocks.createComment).toHaveBeenCalled();
    });

    const [payload] = mocks.createComment.mock.calls[0] as unknown as [
      { parent_id: number | null; content: string; target_id: number },
    ];
    expect(payload.parent_id, '回复没带上父评论 id').toBe(101);
    expect(payload.content).toBe('这是一条回复');
    expect(payload.target_id).toBe(12);
  });

  it('⑤ 父评论下缩进显示回复（每层 24px · 线程线 + 子回复在父卡片里）', async () => {
    mocks.listComments.mockResolvedValue({
      data: { items: [OWN_COMMENT, REPLY_COMMENT] },
    });

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const reply = items()[1];
    expect(reply.getAttribute('data-parent-id')).toBe('101');
    expect(reply.getAttribute('data-depth')).toBe('1');

    const container = panel().querySelector<HTMLElement>(
      '[data-testid="comment-replies"]',
    );
    expect(container, '没有回复的容器').toBeTruthy();
    // 回复**在**父评论的容器里
    expect(container?.contains(reply)).toBe(true);

    // ⭐ issue #574：子回复**在父卡片内部**（不再挂在卡片外面）
    const parentCard = items()[0].querySelector<HTMLElement>(
      '[data-testid="comment-card"]',
    );
    expect(parentCard?.contains(reply)).toBe(true);

    // 缩进：线程线那层的 marginLeft + 2px 竖线 + 回复区 paddingLeft = 24px
    const row = container?.parentElement as HTMLElement;
    const rail = row.firstElementChild as HTMLElement;
    expect(row.style.marginLeft).toBe('8px');
    expect(rail.style.width).toBe('2px');
    expect(container?.style.paddingLeft).toBe('14px');
    const indent =
      Number.parseFloat(row.style.marginLeft) +
      Number.parseFloat(rail.style.width) +
      Number.parseFloat(container?.style.paddingLeft ?? '0');
    expect(indent, '每层缩进 24px').toBe(24);
  });

  /**
   * **issue #574：线程式嵌套** —— 子回复**不再是一张带边框的独立卡片**。
   */
  it('⭐ #574 子回复嵌进父卡片：无边框 / 无圆角 / 无背景块 + 左侧 2px 竖线', async () => {
    mocks.listComments.mockResolvedValue({
      data: { items: [OWN_COMMENT, REPLY_COMMENT] },
    });

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    const [rootItem, replyItem] = items();

    // 父卡片：边框 / 圆角 / 内边距照旧
    const rootCard = rootItem.querySelector<HTMLElement>(
      '[data-testid="comment-card"]',
    );
    expect(rootCard?.style.border).toContain('1px solid');
    expect(rootCard?.style.borderRadius).toBe('8px');

    // 子回复：⛔ 没有它自己的边框 / 圆角 / 背景块
    const replyCard = replyItem.querySelector<HTMLElement>(
      '[data-testid="comment-card"]',
    );
    expect(replyCard).toBeTruthy();
    expect(replyCard?.style.border).toBe('');
    expect(replyCard?.style.borderRadius).toBe('');
    expect(replyCard?.style.background).toBe('');
    expect(replyItem.getAttribute('data-reply')).toBe('true');

    // 左侧 2px 浅灰竖线（线程线）
    const replies = replyItem.closest<HTMLElement>(
      '[data-testid="comment-replies"]',
    );
    const row = replies?.parentElement as HTMLElement;
    const rail = row.firstElementChild as HTMLElement;
    expect(rail.getAttribute('aria-hidden')).toBe('true');
    expect(rail.style.width).toBe('2px');
    // rgba(5,5,5,0.08) ⇒ 浏览器规整成 rgb(5, 5, 5) / rgba(...)
    expect(rail.style.background).toContain('5, 5, 5');

    // 子回复头像 **24px**（主评论 28px）
    const rootAvatar = rootCard?.querySelector<HTMLElement>(
      '[data-testid="comment-avatar"]',
    );
    const replyAvatar = replyCard?.querySelector<HTMLElement>(
      '[data-testid="comment-avatar"]',
    );
    expect(rootAvatar?.style.width).toBe('28px');
    expect(replyAvatar?.style.width).toBe('24px');
  });

  it('⭐ #574 点「回复」⇒ 输入框出现在同一片竖线区域里（缩进对齐子回复）', async () => {
    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    await userEvent.click(
      panel().querySelector('[data-testid="comment-reply"]') as HTMLElement,
    );

    const editor = panel().querySelector<HTMLElement>(
      '[data-testid="comment-reply-editor"]',
    );
    expect(editor, '回复输入框没展开').toBeTruthy();

    // 输入框在**回复区**里（同一片竖线区域）⇒ 不是父卡片底部一块无关的输入区
    const replies = editor?.closest<HTMLElement>(
      '[data-testid="comment-replies"]',
    );
    expect(replies, '回复输入框没放进竖线区域').toBeTruthy();

    // 竖线还在（回复区旁边就是线程线）
    const row = replies?.parentElement as HTMLElement;
    expect(row.style.display).toBe('flex');
    expect((row.firstElementChild as HTMLElement).style.width).toBe('2px');
  });

  it('⭐ #574 回复的回复继续按层缩进（3 层，不写死只支持一层）', async () => {
    /** 二层回复（回复 `REPLY_COMMENT`） */
    const DEEP_REPLY: CommentOut = {
      ...REPLY_COMMENT,
      id: 105,
      parent_id: 103,
      content: '再回一层',
      created_time: '2026-12-20T12:00:00',
    };
    mocks.listComments.mockResolvedValue({
      data: { items: [OWN_COMMENT, REPLY_COMMENT, DEEP_REPLY] },
    });

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(3);
    });

    const deep = items()[2];
    expect(deep.getAttribute('data-depth')).toBe('2');
    expect(deep.getAttribute('data-parent-id')).toBe('103');
    // 深层回复**仍然**在根卡片的 DOM 里（一路嵌进去的）
    expect(
      items()[0]
        .querySelector<HTMLElement>('[data-testid="comment-card"]')
        ?.contains(deep),
    ).toBe(true);
    // 每一层都有缩进（不是写死一层）
    const nested = deep.closest<HTMLElement>('[data-testid="comment-replies"]');
    expect(nested?.parentElement?.style.marginLeft).toBe('8px');
  });

  it('⭐ ⑥ 删掉有子回复的父评论（后端软删 ⇒ 子回复仍返回）⇒ 不崩 + 孤儿回复仍显示', async () => {
    // 后端的软删：父评论**不再返回**，但**子回复照样返回**
    let parentDeleted = false;
    mocks.listComments.mockImplementation(async () => ({
      data: {
        items: parentDeleted ? [REPLY_COMMENT] : [OWN_COMMENT, REPLY_COMMENT],
      },
    }));
    mocks.deleteComments.mockImplementation(async () => {
      parentDeleted = true;
      return { data: null };
    });

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    // 删父评论（自己的 ⇒ 有删除按钮）
    await userEvent.click(
      panel().querySelector('[data-testid="comment-delete"]') as HTMLElement,
    );

    // Popconfirm 的确认按钮（「删除」）
    await vi.waitFor(() => {
      const buttons = Array.from(
        document.querySelectorAll<HTMLElement>(
          '.ant-popconfirm-buttons button',
        ),
      );
      expect(buttons.length).toBeGreaterThan(0);
    });
    const confirm = Array.from(
      document.querySelectorAll<HTMLElement>('.ant-popconfirm-buttons button'),
    ).find((node) =>
      // ⚠️ antd 会在两个汉字之间插空格（「删 除」）⇒ 先去掉空白再比
      node.textContent?.replace(/\s/g, '').includes('删除'),
    ) as HTMLElement;
    await userEvent.click(confirm);

    await vi.waitFor(() => {
      expect(mocks.deleteComments).toHaveBeenCalledWith([101]);
    });

    // ⭐ 子回复**仍在**（不丢数据）⇒ 且被标成孤儿（父评论不在了）
    await vi.waitFor(() => {
      const list = items();
      expect(list.length, '孤儿回复丢了').toBe(1);
      expect(list[0].getAttribute('data-comment-id')).toBe('103');
      expect(list[0].getAttribute('data-orphan')).toBe('true');
      expect(list[0].textContent).toContain('收到，我来跟进');
    });
  });

  it('⑦ ⛔ 任何回复都没有「编辑」按钮（issue #654）；自己的回复能删除，别人的回复只读', async () => {
    mocks.listComments.mockResolvedValue({
      data: { items: [OWN_COMMENT, REPLY_COMMENT, OTHER_REPLY_COMMENT] },
    });

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(3);
    });

    const ownReply = items()[1];
    expect(ownReply.getAttribute('data-comment-id')).toBe('103');
    // ⛔ issue #654：回复里**也没有**「编辑」按钮（同一个组件 ⇒ 根评论与回复都生效）
    expect(ownReply.querySelector('[data-testid="comment-edit"]')).toBeNull();
    expect(
      ownReply.querySelector('[data-testid="comment-delete"]'),
    ).toBeTruthy();

    const otherReply = items()[2];
    expect(otherReply.getAttribute('data-comment-id')).toBe('104');
    expect(otherReply.querySelector('[data-testid="comment-edit"]')).toBeNull();
    expect(
      otherReply.querySelector('[data-testid="comment-delete"]'),
    ).toBeNull();
  });

  it('⛔ 没有 create 权限 ⇒ 连「回复」按钮都没有', async () => {
    mocks.grantedPerms = new Set(['module_pm_comment:pm_comment:query']);

    await renderPanel();

    await vi.waitFor(() => {
      expect(items().length).toBe(2);
    });

    expect(panel().querySelector('[data-testid="comment-reply"]')).toBeNull();
    expect(
      panel().querySelector('[data-testid="comment-reply-editor"]'),
    ).toBeNull();
  });
});
