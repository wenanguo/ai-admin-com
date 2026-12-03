import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ listUsers: vi.fn() }));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { loadAssigneeOptions } from './assigneeOptions';

/**
 * 「负责人」候选的加载（issue：任务列表的筛选面板要复用它）。
 *
 * 钉死三件事：
 * 1. 用户 → `{label, value}` 的映射（label 优先 name，其次 username，最后 id）；
 * 2. **没有 id 的用户被丢掉**（不能拿 undefined 当筛选值）；
 * 3. 关键词**去掉首尾空格**后透传给后端（空关键词 ⇒ 不传 `name`）。
 */
describe('loadAssigneeOptions', () => {
  it('把用户映射成 {label, value}，并丢掉没有 id 的', async () => {
    mocks.listUsers.mockResolvedValue({
      data: {
        items: [
          { id: 7, name: '张三', username: 'zhangsan' },
          { id: null, name: '没有 id' },
        ],
      },
    });

    expect(await loadAssigneeOptions({})).toEqual([{ label: '张三', value: 7 }]);
  });

  it('name 缺失时退回 username', async () => {
    mocks.listUsers.mockResolvedValue({ data: { items: [{ id: 9, username: 'li' }] } });

    expect(await loadAssigneeOptions({})).toEqual([{ label: 'li', value: 9 }]);
  });

  it('name 与 username 都没有时退回 id 的字符串', async () => {
    mocks.listUsers.mockResolvedValue({ data: { items: [{ id: 11 }] } });

    expect(await loadAssigneeOptions({})).toEqual([{ label: '11', value: 11 }]);
  });

  it('有关键词时去掉首尾空格再透传给后端', async () => {
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });

    await loadAssigneeOptions({ keyWords: '  张  ' });

    expect(mocks.listUsers).toHaveBeenCalledWith(
      expect.objectContaining({ name: '张' }),
    );
  });

  it('没有关键词时不传 name（后端按全量返回）', async () => {
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });

    await loadAssigneeOptions({ keyWords: '   ' });

    expect(mocks.listUsers).toHaveBeenCalledWith(
      expect.not.objectContaining({ name: expect.anything() }),
    );
  });
});
