import { request } from '@umijs/max';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMilestone,
  deleteMilestones,
  downloadMilestoneTemplate,
  exportMilestones,
  getMilestoneDetail,
  importMilestones,
  listMilestones,
  updateMilestone,
} from './milestone';

vi.mock('@umijs/max', () => ({
  request: vi.fn(),
}));

describe('pm milestone service', () => {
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

  it('lists milestones with pagination params', async () => {
    await listMilestones({ page_no: 1, page_size: 10, project_id: 3 });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_milestone/list', {
      method: 'GET',
      params: { page_no: 1, page_size: 10, project_id: 3 },
    });
  });

  it('gets a milestone detail by id', async () => {
    await getMilestoneDetail(7);

    expect(request).toHaveBeenCalledWith('/pm_project/pm_milestone/detail/7', {
      method: 'GET',
    });
  });

  it('creates a milestone', async () => {
    await createMilestone({
      project_id: 3,
      name: 'M1 需求冻结',
      start_date: '2026-11-03',
      due_date: '2026-11-30',
      status_code: 'not_started',
      sort_order: 1,
    });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_milestone/create', {
      method: 'POST',
      data: {
        project_id: 3,
        name: 'M1 需求冻结',
        start_date: '2026-11-03',
        due_date: '2026-11-30',
        status_code: 'not_started',
        sort_order: 1,
      },
    });
  });

  it('updates a milestone by id with the full object', async () => {
    await updateMilestone(7, {
      project_id: 3,
      name: 'M1 需求冻结',
      start_date: '2026-11-03',
      due_date: '2026-11-30',
      status_code: 'not_started',
      sort_order: 1,
    });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_milestone/update/7', {
      method: 'PUT',
      data: {
        project_id: 3,
        name: 'M1 需求冻结',
        start_date: '2026-11-03',
        due_date: '2026-11-30',
        status_code: 'not_started',
        sort_order: 1,
      },
    });
  });

  it('deletes milestones by a bare id array', async () => {
    await deleteMilestones([1, 2]);

    expect(request).toHaveBeenCalledWith('/pm_project/pm_milestone/delete', {
      method: 'DELETE',
      data: [1, 2],
    });
  });

  /* ------------------------------------------------------------------ */
  /* 导入导出（issue #434）                                               */
  /* ------------------------------------------------------------------ */

  it('导出里程碑：POST + query 参数（筛选条件）+ blob 响应', async () => {
    await exportMilestones({ name: '需求', status_code: 'not_started' });

    expect(request).toHaveBeenCalledWith('/pm_project/pm_milestone/export', {
      method: 'POST',
      params: { name: '需求', status_code: 'not_started' },
      responseType: 'blob',
      getResponse: true,
    });
  });

  it('导入里程碑：multipart/form-data，且不手设 Content-Type', async () => {
    const file = new File(['xlsx'], 'milestones.xlsx');

    await importMilestones(file);

    const [url, options] = vi.mocked(request).mock.calls[0] as unknown as [
      string,
      { method: string; data: FormData; headers?: unknown },
    ];
    expect(url).toBe('/pm_project/pm_milestone/import');
    expect(options.method).toBe('POST');
    expect((options as Record<string, unknown>).headers).toBeUndefined();
    const form = (options as { data: FormData }).data;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('file')).toBeInstanceOf(File);
  });

  it('下载里程碑导入模板：POST + blob 响应', async () => {
    await downloadMilestoneTemplate();

    expect(request).toHaveBeenCalledWith(
      '/pm_project/pm_milestone/download/template',
      { method: 'POST', responseType: 'blob', getResponse: true },
    );
  });
});
