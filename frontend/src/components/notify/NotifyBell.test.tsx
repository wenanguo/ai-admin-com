import { App } from 'antd';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';
import type { NotifyFeed } from '@/services/api/pm/notify';

const mocks = vi.hoisted(() => ({
  getNotifyFeed: vi.fn(),
  readAllNotify: vi.fn(),
  push: vi.fn(),
}));

vi.mock('@/services/api/pm/notify', () => ({
  getNotifyFeed: mocks.getNotifyFeed,
  readAllNotify: mocks.readAllNotify,
}));

vi.mock('@umijs/max', () => ({
  history: { push: mocks.push },
}));

import { NotifyBell } from './NotifyBell';
import { READ_AT_KEY, READ_IDS_KEY } from './readStore';

/**
 * **顶栏通知铃铛**的单测（issue #435）。
 *
 * 钉死四件事：
 * 1. **未读数**来自后端的 `unread_count`（不是前端自己数的）；
 * 2. **没有未读时不显示数字**（验收标准里的一条）；
 * 3. 点开有通知 ⇒ 面板里出条目；点「全部已读」⇒ 未读归零 **且写进本地**；
 * 4. 没有数据 ⇒ 空态（不白屏）。
 *
 * ⚠️ **为什么是「浏览器模式」的测试**：Popover 是 portal 渲染的
 *    ⇒ 只有真浏览器里才量得到实际 DOM。
 */
const FEED: NotifyFeed = {
  items: [
    {
      id: 'task-12-1734000000',
      type: 'assignment',
      title: '任务 #12 需求分析',
      desc: '状态：in_progress · 优先级：P1',
      target_id: 12,
      target_type: 'task',
      created_by: 1,
      time: '2026-12-20T08:00:00',
      unread: true,
    },
    {
      id: 'risk-5',
      type: 'risk',
      title: '风险登记 #5',
      desc: '第三方接口不稳定',
      target_id: 5,
      target_type: 'risk',
      created_by: 1,
      time: '2026-12-19T08:00:00',
      unread: false,
    },
  ],
  unread_count: 2,
  page: 1,
  page_size: 20,
};

/** 铃铛上的未读数徽标（antd 的 Badge） */
function badgeCount(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '.notify-bell-badge .ant-badge-count',
  );
}

describe('顶栏通知铃铛（issue #435）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mocks.getNotifyFeed.mockResolvedValue({ data: FEED });
    mocks.readAllNotify.mockResolvedValue({
      data: { read_count: 0, ts: '2026-12-20T09:00:00.000000' },
    });
  });

  afterEach(async () => {
    await cleanup();
  });

  it('显示后端给的未读数', async () => {
    const screen = await render(
      <App>
        <NotifyBell enabled />
      </App>,
    );

    await expect
      .poll(() => badgeCount()?.textContent ?? null)
      .toBe('2');
    expect(screen.getByTestId('notify-bell')).toBeTruthy();
  });

  it('没有未读时不显示数字', async () => {
    mocks.getNotifyFeed.mockResolvedValue({
      data: { ...FEED, items: [], unread_count: 0 },
    });

    const screen = await render(
      <App>
        <NotifyBell enabled />
      </App>,
    );

    await expect.poll(() => mocks.getNotifyFeed.mock.calls.length).toBe(1);
    // ⚠️ issue #462：**等「feed 已经落到 state 上」再断言「没有徽标」**
    //    （面板出空态 = 后端那份 feed 已经被应用）
    //    ⇒ 否则这条断言可能在数据还没到的时候
    //    「因为徽标本来就没渲染」而**空过**（等错了状态）。
    await userEvent.click(screen.getByTestId('notify-bell'));
    await expect.element(page.getByText('暂无通知')).toBeVisible();
    // ⚠️ antd 的 Badge：count 为 0 时**整个徽标都不渲染**
    expect(badgeCount()).toBeNull();
  });

  it('点开铃铛 ⇒ 面板里出条目', async () => {
    const screen = await render(
      <App>
        <NotifyBell enabled />
      </App>,
    );

    await userEvent.click(screen.getByTestId('notify-bell'));

    await expect.element(page.getByText('任务 #12 需求分析')).toBeVisible();
    await expect.element(page.getByText('风险登记 #5')).toBeVisible();
  });

  it('没有数据时显示空态(不白屏)', async () => {
    mocks.getNotifyFeed.mockResolvedValue({
      data: { ...FEED, items: [], unread_count: 0 },
    });

    const screen = await render(
      <App>
        <NotifyBell enabled />
      </App>,
    );

    await userEvent.click(screen.getByTestId('notify-bell'));

    await expect.element(page.getByText('暂无通知')).toBeVisible();
  });

  it('「全部已读」⇒ 未读归零 + 已读状态写进本地', async () => {
    const screen = await render(
      <App>
        <NotifyBell enabled />
      </App>,
    );

    // ⚠️ issue #462：**等「未读数徽标已是 2」再开面板**
    //    （面板里的「全部已读」按钮是 `disabled={unreadCount === 0}` 的
    //    ⇒ 未读数还没落到 DOM 上时点它 ⇒ 按钮是 disabled ⇒ 点击不触发
    //    ⇒ `readAllNotify` 永不被调用 ⇒ 那条断言随机红。）
    await expect
      .poll(() => badgeCount()?.textContent ?? null)
      .toBe('2');

    await userEvent.click(screen.getByTestId('notify-bell'));
    await expect.element(page.getByText('任务 #12 需求分析')).toBeVisible();
    // ⚠️ 再等一个「按钮已经不是 disabled」的可观察口径
    //    （= 面板里那份 feed 的 unread_count 已经是 2 了）
    await expect.element(page.getByTestId('notify-read-all')).toBeEnabled();

    await userEvent.click(page.getByTestId('notify-read-all'));

    await expect.poll(() => mocks.readAllNotify.mock.calls.length).toBe(1);
    // 后端 v1 的 read-all **不落库** ⇒ 前端要把已读 id 与时间戳写进本地
    await expect
      .poll(() => window.localStorage.getItem(READ_IDS_KEY))
      .toBe('["task-12-1734000000","risk-5"]');
    expect(window.localStorage.getItem(READ_AT_KEY)).toBe(
      '2026-12-20T09:00:00.000000',
    );
    // 未读数归零（徽标消失）
    await expect.poll(() => badgeCount()).toBeNull();
  });

  it('点一条通知 ⇒ 标记已读 + 按 target_type 跳过去', async () => {
    const screen = await render(
      <App>
        <NotifyBell enabled />
      </App>,
    );

    await userEvent.click(screen.getByTestId('notify-bell'));
    await expect.element(page.getByText('任务 #12 需求分析')).toBeVisible();

    await userEvent.click(page.getByText('任务 #12 需求分析'));

    await expect.poll(() => mocks.push.mock.calls.length).toBe(1);
    expect(mocks.push).toHaveBeenCalledWith('/pm/task?task_id=12');
    // 那一条被标成了已读（本地）
    await expect
      .poll(() => window.localStorage.getItem(READ_IDS_KEY))
      .toContain('task-12-1734000000');
  });

  it('没登录(enabled=false)时不取数', async () => {
    await render(
      <App>
        <NotifyBell enabled={false} />
      </App>,
    );

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mocks.getNotifyFeed).not.toHaveBeenCalled();
  });
});
