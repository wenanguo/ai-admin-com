import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';

import { ImportExcelModal } from './ImportExcelModal';

/**
 * **卸载后把 antd 的 portal 根节点也清掉**。
 *
 * ⚠️ antd 的 `Modal` 渲染到 `body` 下的**portal 根节点**（`.ant-modal-root`）
 *    ⇒ `cleanup()` 只卸载 **React 树**，**不摘**那个根节点
 *    ⇒ 上一个用例的弹窗（退出动画期间）**还留在 DOM 里**
 *    ⇒ 下一个用例里 `document.querySelector('.ant-modal-footer .ant-btn-primary')`
 *      可能命中**上一个用例留下的旧弹窗** ⇒ 点它什么都不会发生
 *      ⇒ 「onImport 没被调用」这种**看着像代码坏了、其实是测试之间互相污染**的偶发失败。
 *
 * ⇒ 每个用例结束后把 portal 根节点摘掉 ⇒ 弹窗之间**互不干扰**（钉死本用例的弹窗）。
 */
afterEach(() => {
  cleanup();
  document.querySelectorAll('.ant-modal-root').forEach((node) => {
    node.remove();
  });
});

/**
 * 点弹窗底部的主按钮（antd 6 的 Button 会把两个汉字拆成「导 入」⇒ 只能按位置找）。
 *
 * ⚠️ **先等它可点**：没选文件时它是 disabled 的 ⇒ 点 disabled 的按钮**什么都不会发生**
 *    （antd/浏览器都不 dispatch）⇒ 用例会误以为「没调 onImport」。
 */
async function clickOk(): Promise<void> {
  await expect
    .poll(
      () =>
        (
          document.querySelector(
            '.ant-modal-footer .ant-btn-primary',
          ) as HTMLButtonElement | null
        )?.disabled,
    )
    .toBe(false);
  const ok = document.querySelector(
    '.ant-modal-footer .ant-btn-primary',
  ) as HTMLButtonElement;
  ok.click();
}

/** 选一个文件到上传框里（模拟用户在文件选择器里挑了一个 .xlsx） */
function pickFile(name = 'tasks.xlsx'): File {
  const input = document.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement | null;
  if (!input) throw new Error('弹窗里没有文件选择框');

  const file = new File(['xlsx-bytes'], name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return file;
}

/**
 * 导入弹窗（issue #434）。
 *
 * 钉死四件事：
 * 1. 没有「下载」权限 ⇒ 「下载模板」按钮**不渲染**；
 * 2. 选一个 `.xlsx` ⇒ 点「导入」⇒ 把**文件**交给上层（后端）；
 * 3. 导入成功 ⇒ **显示后端返回的那句话**（前端不自己算条数）；
 * 4. 导入失败 ⇒ 弹窗里留一句人话（不炸）。
 */
describe('ImportExcelModal', () => {
  it('有下载权限 ⇒ 渲染「下载模板」按钮；点它 ⇒ 调下载', async () => {
    const onDownloadTemplate = vi.fn(async () => {});
    const { getByTestId } = await render(
      <ImportExcelModal
        open
        onClose={() => {}}
        entityName="任务"
        onImport={async () => '导入成功'}
        onDownloadTemplate={onDownloadTemplate}
        canDownloadTemplate
      />,
    );

    await getByTestId('import-template-button').click();

    expect(onDownloadTemplate).toHaveBeenCalledTimes(1);

    cleanup();
  });

  it('没有下载权限 ⇒ 「下载模板」按钮**不渲染**', async () => {
    const { container, baseElement } = await render(
      <ImportExcelModal
        open
        onClose={() => {}}
        entityName="任务"
        onImport={async () => '导入成功'}
        onDownloadTemplate={async () => {}}
        canDownloadTemplate={false}
      />,
    );

    expect(
      baseElement.querySelector('[data-testid="import-template-button"]'),
    ).toBeNull();
    expect(container).toBeTruthy();

    cleanup();
  });

  it('选文件 ⇒ 点「导入」⇒ 把文件交给上层，并显示后端返回的结果', async () => {
    const onImport = vi.fn(async (_file: File) => '成功导入 12 条，失败 1 条');
    const { getByText } = await render(
      <ImportExcelModal
        open
        onClose={() => {}}
        entityName="任务"
        onImport={onImport}
        onDownloadTemplate={async () => {}}
        canDownloadTemplate={false}
      />,
    );

    const file = pickFile();
    // 等 antd 把文件收进列表
    await getByText('tasks.xlsx');

    await clickOk();

    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport.mock.calls[0][0]).toBe(file);
    // 后端给的原文 ⇒ 原样显示
    await getByText('成功导入 12 条，失败 1 条');

    cleanup();
  });

  it('导入失败 ⇒ 弹窗里留一句人话', async () => {
    const { getByTestId, getByText } = await render(
      <ImportExcelModal
        open
        onClose={() => {}}
        entityName="任务"
        onImport={async () => {
          throw new Error('boom');
        }}
        onDownloadTemplate={async () => {}}
        canDownloadTemplate={false}
      />,
    );

    pickFile();
    await getByText('tasks.xlsx');
    await clickOk();

    await getByTestId('import-excel-result');
    await getByText('导入失败，请稍后重试');

    cleanup();
  });
});
