import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * **创建项目 ⇒ 自动把创建人加进成员**（issue #593）。
 *
 * 钉死四件事：
 * 1. 创建成功后 ⇒ 调 `addProjectMember`，**角色 = `manager`（管理者）**、
 *    **用户 = 当前登录用户**、**项目 = 新建的那个**；
 * 2. ⚠️ **不许弹两个成功提示** ⇒ 加成员那个请求带 `skipSuccessMessage`；
 * 3. ⚠️ **加成员失败 ≠ 项目没创建成功** ⇒ **不抛** + **给一条可读的提示**（不静默失败）；
 * 4. 没有当前登录用户 ⇒ **只建项目**，不加成员。
 */

const mocks = vi.hoisted(() => ({
  createProject: vi.fn(),
  addProjectMember: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
}));

vi.mock('@/services/api/pm/project', () => ({
  createProject: mocks.createProject,
  addProjectMember: mocks.addProjectMember,
}));

vi.mock('@/utils/appMessage', () => ({
  getMessage: () => ({
    error: mocks.error,
    success: mocks.success,
    warning: mocks.warning,
  }),
}));

import type { ProjectCreateParams } from '@/services/api/pm/project';
import { createProjectWithOwnerAsMember } from './createProjectWithOwner';

const VALUES: ProjectCreateParams = {
  code: 'AIPM-CORE',
  name: 'AIPM 核心项目',
  owner_id: 42,
} as ProjectCreateParams;

describe('创建项目 ⇒ 自动把创建人加进成员（issue #593）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createProject.mockResolvedValue({ data: { id: 99, name: '新项目' } });
    mocks.addProjectMember.mockResolvedValue({ data: null });
  });

  it('创建成功 ⇒ 把创建人加进成员（角色 = 管理者）', async () => {
    await createProjectWithOwnerAsMember(VALUES, 42);

    expect(mocks.addProjectMember).toHaveBeenCalledTimes(1);
    expect(mocks.addProjectMember).toHaveBeenCalledWith(
      { project_id: 99, user_id: 42, role_code: 'manager' },
      // ⚠️ 一次用户操作 ⇒ 只弹**一条**成功提示 ⇒ 加成员这条不带成功提示
      { skipSuccessMessage: true, skipErrorHandler: true },
    );
  });

  it('⚠️ 加成员失败 ⇒ 项目**仍算创建成功**（不抛）+ 有可读提示', async () => {
    mocks.addProjectMember.mockRejectedValue(new Error('boom'));

    const res = await createProjectWithOwnerAsMember(VALUES, 42);

    // 项目创建成功的结果照常返回
    expect(res?.data?.id).toBe(99);
    // 但有一条可读的提示（不静默失败）
    expect(mocks.error).toHaveBeenCalledTimes(1);
    expect(String(mocks.error.mock.calls[0]?.[0] ?? '')).toContain(
      '加入成员失败',
    );
  });

  it('没有当前登录用户 ⇒ 只建项目，不加成员', async () => {
    await createProjectWithOwnerAsMember(VALUES, undefined);

    expect(mocks.createProject).toHaveBeenCalledTimes(1);
    expect(mocks.addProjectMember).not.toHaveBeenCalled();
  });

  it('建项目本身失败 ⇒ 错误照常往外抛（不加成员、不吞错）', async () => {
    mocks.createProject.mockRejectedValue(new Error('建项目失败'));

    await expect(
      createProjectWithOwnerAsMember(VALUES, 42),
    ).rejects.toThrow('建项目失败');
    expect(mocks.addProjectMember).not.toHaveBeenCalled();
  });
});
