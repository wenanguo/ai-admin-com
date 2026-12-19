import { request } from '@umijs/max';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addProjectMember,
  createProject,
  deleteProjects,
  downloadProjectTemplate,
  exportProjects,
  getProjectDetail,
  getProjectMembers,
  importProjects,
  listProjects,
  removeProjectMember,
  transitionProject,
  updateProject,
} from './project';

vi.mock('@umijs/max', () => ({
  request: vi.fn(),
}));

describe('pm project service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(request).mockResolvedValue({
      code: 0,
      msg: 'ok',
      data: null,
      status_code: 200,
      success: true,
    });
  });

  it('lists projects with pagination params', async () => {
    await listProjects({ page_no: 1, page_size: 10, name: '管理后台' });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/list', {
      method: 'GET',
      params: { page_no: 1, page_size: 10, name: '管理后台' },
    });
  });

  it('gets a project detail by id', async () => {
    await getProjectDetail(7);

    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/detail/7', {
      method: 'GET',
    });
  });

  it('can skip the global error handler when reading a detail', async () => {
    // issue #436：编辑提交前重读状态，失败提示由表单自己弹 ⇒ 不能弹两次
    await getProjectDetail(7, { skipErrorHandler: true });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/detail/7', {
      method: 'GET',
      skipErrorHandler: true,
    });
  });

  it('gets project members by id (bare list, not a page envelope)', async () => {
    vi.mocked(request).mockResolvedValueOnce({
      code: 0,
      msg: '获取项目成员列表成功',
      data: [
        {
          id: 9,
          project_id: 7,
          user_id: 3,
          role_code: 'owner',
          joined_at: '2026-11-01T09:00:00',
          user_info: { id: 3, username: 'zhangsan', name: '张三' },
        },
      ],
      status_code: 200,
      success: true,
    });

    const res = await getProjectMembers(7);

    // 路径参数接口：项目 id 在路径上，不在查询串里
    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/members/7', {
      method: 'GET',
    });
    // 响应是数组信封：data 直接是成员列表，没有 items/total 的分页包裹
    expect(res?.data).toEqual([
      {
        id: 9,
        project_id: 7,
        user_id: 3,
        role_code: 'owner',
        joined_at: '2026-11-01T09:00:00',
        user_info: { id: 3, username: 'zhangsan', name: '张三' },
      },
    ]);
  });

  it('creates a project', async () => {
    await createProject({
      code: 'APP_REWORK',
      name: '管理后台重构',
      owner_id: 1,
      status_code: 'planning',
      priority_code: 'P1',
      start_date: '2026-11-03',
      due_date: '2026-12-31',
      visibility_code: 'private',
    });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/create', {
      method: 'POST',
      data: {
        code: 'APP_REWORK',
        name: '管理后台重构',
        owner_id: 1,
        status_code: 'planning',
        priority_code: 'P1',
        start_date: '2026-11-03',
        due_date: '2026-12-31',
        visibility_code: 'private',
      },
    });
  });

  it('updates a project by id with the full object', async () => {
    await updateProject(7, {
      code: 'APP_REWORK',
      name: '管理后台重构',
      owner_id: 1,
      status_code: 'planning',
      priority_code: 'P1',
      start_date: '2026-11-03',
      due_date: '2026-12-31',
      visibility_code: 'private',
    });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/update/7', {
      method: 'PUT',
      data: {
        code: 'APP_REWORK',
        name: '管理后台重构',
        owner_id: 1,
        status_code: 'planning',
        priority_code: 'P1',
        start_date: '2026-11-03',
        due_date: '2026-12-31',
        visibility_code: 'private',
      },
    });
  });

  it('adds a project member (role_code is the online code)', async () => {
    await addProjectMember({
      project_id: 7,
      user_id: 3,
      role_code: 'member',
    });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/member/add', {
      method: 'POST',
      data: { project_id: 7, user_id: 3, role_code: 'member' },
    });
  });

  it('removes a project member', async () => {
    await removeProjectMember({ project_id: 7, user_id: 3 });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/member/remove', {
      method: 'POST',
      data: { project_id: 7, user_id: 3 },
    });
  });

  it('transitions a project status via the transition endpoint', async () => {
    await transitionProject(7, {
      status_code: 'in_progress',
      reason: '客户催交付',
    });

    // ⚠️ 走的是 **transition** 端点（不是 update/{id}）
    expect(request).toHaveBeenCalledWith(
      '/pm_project/pm_project/transition/7',
      {
        method: 'POST',
        data: { status_code: 'in_progress', reason: '客户催交付' },
        // ⚠️ 失败提示只由推进弹窗弹一次 ⇒ 不走全局 errorHandler
        skipErrorHandler: true,
      },
    );
  });

  it('deletes projects by a bare id array', async () => {
    await deleteProjects([1, 2]);

    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/delete', {
      method: 'DELETE',
      data: [1, 2],
    });
  });

  /* ------------------------------------------------------------------ */
  /* 导入导出（issue #434）                                               */
  /* ------------------------------------------------------------------ */

  it('导出项目：POST + query 参数（筛选条件）+ blob 响应', async () => {
    await exportProjects({ name: 'AIPM', status_code: 'active' });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_project/export', {
      method: 'POST',
      params: { name: 'AIPM', status_code: 'active' },
      responseType: 'blob',
      getResponse: true,
    });
  });

  it('导入项目：multipart/form-data，且不手设 Content-Type', async () => {
    const file = new File(['xlsx'], 'projects.xlsx');

    await importProjects(file);

    const [url, options] = vi.mocked(request).mock.calls[0] as unknown as [
      string,
      { method: string; data: FormData; headers?: unknown },
    ];
    expect(url).toBe('/pm_project/pm_project/import');
    expect(options.method).toBe('POST');
    expect((options as Record<string, unknown>).headers).toBeUndefined();
    const form = (options as { data: FormData }).data;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('file')).toBeInstanceOf(File);
  });

  it('下载项目导入模板：POST + blob 响应', async () => {
    await downloadProjectTemplate();

    expect(request).toHaveBeenCalledWith(
      '/pm_project/pm_project/download/template',
      { method: 'POST', responseType: 'blob', getResponse: true },
    );
  });
});
