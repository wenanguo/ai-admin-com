import { request } from '@umijs/max';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTask,
  deleteTasks,
  downloadTaskTemplate,
  exportTasks,
  getTaskDetail,
  importTasks,
  listTasks,
  updateTask,
} from './task';

vi.mock('@umijs/max', () => ({
  request: vi.fn(),
}));

describe('pm task service', () => {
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

  it('lists tasks with pagination params', async () => {
    await listTasks({ page_no: 1, page_size: 10, project_id: 3 });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_task/list', {
      method: 'GET',
      params: { page_no: 1, page_size: 10, project_id: 3 },
    });
  });

  it('gets a task detail by id', async () => {
    await getTaskDetail(7);

    expect(request).toHaveBeenCalledWith('/pm_project/pm_task/detail/7', {
      method: 'GET',
    });
  });

  it('creates a task', async () => {
    await createTask({
      project_id: 3,
      title: '梳理风险清单',
      type_code: 'feature',
      status_code: 'todo',
      priority_code: 'P2',
    });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_task/create', {
      method: 'POST',
      data: {
        project_id: 3,
        title: '梳理风险清单',
        type_code: 'feature',
        status_code: 'todo',
        priority_code: 'P2',
      },
    });
  });

  it('updates a task by id with the full object', async () => {
    await updateTask(7, {
      project_id: 3,
      title: '梳理风险清单',
      type_code: 'feature',
      status_code: 'todo',
      priority_code: 'P2',
    });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_task/update/7', {
      method: 'PUT',
      data: {
        project_id: 3,
        title: '梳理风险清单',
        type_code: 'feature',
        status_code: 'todo',
        priority_code: 'P2',
      },
    });
  });

  it('deletes tasks by a bare id array', async () => {
    await deleteTasks([1, 2]);

    expect(request).toHaveBeenCalledWith('/pm_project/pm_task/delete', {
      method: 'DELETE',
      data: [1, 2],
    });
  });

  /* ------------------------------------------------------------------ */
  /* 导入导出（issue #434）                                               */
  /* ------------------------------------------------------------------ */

  it('导出任务：POST + query 参数（筛选条件）+ blob 响应', async () => {
    await exportTasks({
      title: '输出',
      status_code: 'in_progress',
      project_id: 3,
    });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_task/export', {
      method: 'POST',
      params: { title: '输出', status_code: 'in_progress', project_id: 3 },
      responseType: 'blob',
      getResponse: true,
    });
  });

  it('导出任务：空值（空串 / undefined）不进 query', async () => {
    await exportTasks({ title: '', status_code: undefined, project_id: 3 });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_task/export', {
      method: 'POST',
      params: { project_id: 3 },
      responseType: 'blob',
      getResponse: true,
    });
  });

  it('导入任务：multipart/form-data，且不手设 Content-Type', async () => {
    const file = new File(['xlsx'], 'tasks.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    await importTasks(file);

    const [url, options] = vi.mocked(request).mock.calls[0] as unknown as [
      string,
      { method: string; data: FormData; headers?: unknown },
    ];
    expect(url).toBe('/pm_project/pm_task/import');
    expect(options.method).toBe('POST');
    // ⛔ 不能手设 Content-Type（浏览器要自己带 boundary）
    expect((options as Record<string, unknown>).headers).toBeUndefined();
    const form = (options as { data: FormData }).data;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('file')).toBeInstanceOf(File);
  });

  it('下载任务导入模板：POST + blob 响应', async () => {
    await downloadTaskTemplate();

    expect(request).toHaveBeenCalledWith(
      '/pm_project/pm_task/download/template',
      {
        method: 'POST',
        responseType: 'blob',
        getResponse: true,
      },
    );
  });
});
