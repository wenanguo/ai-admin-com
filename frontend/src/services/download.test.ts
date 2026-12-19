import { request } from '@umijs/max';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  filenameFromContentDisposition,
  requestFile,
  triggerDownload,
} from './download';

vi.mock('@umijs/max', () => ({
  request: vi.fn(),
}));

/**
 * 下载文件的公共实现（issue #434）。
 *
 * 钉死四件事：
 * 1. 文件名**优先**从 `Content-Disposition` 取（含 RFC 5987 的中文名）；
 * 2. 取不到就用**兜底名**（跨域时后端没 expose 这个头 ⇒ 读不到）；
 * 3. 请求是 **POST + `responseType: 'blob'` + `getResponse: true`**；
 * 4. 触发下载后 **URL 要 revoke**。
 */
describe('下载文件的公共实现', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('文件名', () => {
    it('普通的 filename= 写法', () => {
      expect(
        filenameFromContentDisposition(
          'attachment; filename=module_pm_task.xlsx',
          'fallback.xlsx',
        ),
      ).toBe('module_pm_task.xlsx');
    });

    it('带引号的 filename= 写法', () => {
      expect(
        filenameFromContentDisposition(
          'attachment; filename="module_pm_risk.xlsx"',
          'fallback.xlsx',
        ),
      ).toBe('module_pm_risk.xlsx');
    });

    it('RFC 5987 的 filename*= 写法（中文名 ⇒ 解码）', () => {
      expect(
        filenameFromContentDisposition(
          "attachment; filename*=UTF-8''%E4%BB%BB%E5%8A%A1%E5%AF%BC%E5%85%A5%E6%A8%A1%E6%9D%BF.xlsx",
          'fallback.xlsx',
        ),
      ).toBe('任务导入模板.xlsx');
    });

    it('没有这个头 ⇒ 用兜底名', () => {
      expect(filenameFromContentDisposition(undefined, 'fallback.xlsx')).toBe(
        'fallback.xlsx',
      );
      expect(filenameFromContentDisposition('', 'fallback.xlsx')).toBe(
        'fallback.xlsx',
      );
    });

    it('头里没有 filename ⇒ 用兜底名', () => {
      expect(
        filenameFromContentDisposition('attachment', 'fallback.xlsx'),
      ).toBe('fallback.xlsx');
    });
  });

  describe('requestFile', () => {
    it('POST + responseType blob + getResponse ⇒ 拿到 blob 与文件名', async () => {
      const blob = new Blob(['xlsx'], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      vi.mocked(request).mockResolvedValue({
        data: blob,
        headers: { 'content-disposition': 'attachment; filename=module_pm_task.xlsx' },
      } as never);

      const file = await requestFile(
        '/pm_project/pm_task/export',
        { method: 'POST', params: { title: '输出' } },
        'fallback.xlsx',
      );

      expect(request).toHaveBeenCalledWith('/pm_project/pm_task/export', {
        method: 'POST',
        params: { title: '输出' },
        responseType: 'blob',
        getResponse: true,
      });
      expect(file.blob).toBe(blob);
      expect(file.filename).toBe('module_pm_task.xlsx');
    });

    it('读不到 Content-Disposition（跨域）⇒ 用兜底名', async () => {
      vi.mocked(request).mockResolvedValue({
        data: new Blob(['xlsx']),
        headers: {},
      } as never);

      const file = await requestFile(
        '/pm_project/pm_task/download/template',
        { method: 'POST' },
        '任务导入模板.xlsx',
      );

      expect(file.filename).toBe('任务导入模板.xlsx');
    });
  });

  describe('triggerDownload', () => {
    it('建一个 <a download> 点它 ⇒ 触发下载并 revoke 掉 object URL', () => {
      const createObjectURL = vi
        .spyOn(URL, 'createObjectURL')
        .mockReturnValue('blob:mock-url');
      const revokeObjectURL = vi
        .spyOn(URL, 'revokeObjectURL')
        .mockImplementation(() => {});
      const clicked: HTMLAnchorElement[] = [];
      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(function (this: HTMLAnchorElement) {
          clicked.push(this);
        });

      triggerDownload({ blob: new Blob(['xlsx']), filename: 'module_pm_task.xlsx' });

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clicked).toHaveLength(1);
      expect(clicked[0].download).toBe('module_pm_task.xlsx');
      expect(clicked[0].href).toContain('blob:mock-url');
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
      // 锚点用完就摘掉（别留在 DOM 里）
      expect(document.body.contains(clicked[0])).toBe(false);

      clickSpy.mockRestore();
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
    });
  });
});
