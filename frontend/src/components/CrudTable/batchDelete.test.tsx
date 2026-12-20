import type { ActionType } from '@ant-design/pro-components';
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook } from 'vitest-browser-react';
import { useCrudBatchDelete, useCrudTable } from './index';

/**
 * **批量删除**（issue #472）的单测。
 *
 * 钉死验收标准里的那几条：
 * 1. 没勾选 ⇒ 「批量删除」按钮**不出现**；
 * 2. 没有 `:delete` 权限 ⇒ 按钮**整个不渲染**（不是 disabled）；
 * 3. 勾选后按钮出现，**二次确认的文案里带数量**；
 * 4. 删除成功 ⇒ 刷新 + **清空勾选** + **分页回到有效页**；
 * 5. 删除失败 ⇒ **不刷新** + **保留勾选**（能改选后重试）。
 */

const mocks = vi.hoisted(() => ({
  hasPermission: vi.fn<(code: string) => boolean>(() => true),
  remove: vi.fn<(ids: number[]) => Promise<unknown>>(),
  reload: vi.fn(),
  onDeleted: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
}));

const DELETE_PERM = 'module_pm_project:pm_task:delete';

/** 一个假的 actionRef（只需要页面用到的那几个方法） */
function makeActionRef(
  overrides: Partial<{
    pageInfo: { current: number; pageSize: number; total: number };
    reload: () => void;
    setPageInfo: (page: { current: number }) => void;
    clearSelected: () => void;
  }> = {},
) {
  const actionRef = {
    current: {
      pageInfo: { current: 1, pageSize: 10, total: 30 },
      reload: vi.fn(),
      setPageInfo: vi.fn(),
      clearSelected: vi.fn(),
      ...overrides,
    },
  };
  return actionRef as unknown as React.RefObject<ActionType | undefined> & {
    current: Record<string, unknown>;
  };
}

/**
 * 演示组件：把 `rowSelection` 变成一个「勾选两行」的按钮，
 * 并把「批量删除」按钮渲染出来（与四个 PM 列表的接法一致）。
 */
function BatchDemo({
  actionRef,
}: {
  actionRef: React.RefObject<ActionType | undefined>;
}) {
  const batch = useCrudBatchDelete({
    remove: mocks.remove,
    deletePerm: DELETE_PERM,
    entityName: '任务',
    actionRef,
    reload: mocks.reload,
    onDeleted: mocks.onDeleted,
    testId: 'batch-delete',
  });

  const onChange = batch.rowSelection?.onChange as unknown as (
    keys: React.Key[],
  ) => void;

  return (
    <div>
      <button
        type="button"
        data-testid="select-two"
        onClick={() => onChange([1, 2])}
      >
        勾选两行
      </button>
      {batch.batchDeleteButton}
    </div>
  );
}

/** 二次确认弹层（Popconfirm 渲染在 portal 里） */
function popconfirm(): HTMLElement | null {
  return document.querySelector('.ant-popconfirm');
}

/** 二次确认弹层里的「删除」按钮 */
function popconfirmOkButton(): HTMLButtonElement | undefined {
  return Array.from(popconfirm()?.querySelectorAll('button') ?? []).find(
    (button) => button.textContent?.replace(/\s/g, '') === '删除',
  );
}

beforeEach(() => {
  mocks.hasPermission.mockReturnValue(true);
  mocks.remove.mockResolvedValue(undefined);
  mocks.reload.mockReset();
  mocks.onDeleted.mockReset();
});

afterEach(async () => {
  await cleanup();
});

describe('useCrudBatchDelete（issue #472）', () => {
  it('没勾选 ⇒ 「批量删除」按钮不出现', async () => {
    await render(
      <BatchDemo actionRef={makeActionRef()} />,
    );

    expect(document.querySelector('[data-testid="batch-delete"]')).toBeNull();
  });

  it('没有 `:delete` 权限 ⇒ 按钮整个不渲染（勾选了也没有）', async () => {
    mocks.hasPermission.mockReturnValue(false);
    const { getByTestId } = await render(
      <BatchDemo actionRef={makeActionRef()} />,
    );

    await getByTestId('select-two').click();

    expect(document.querySelector('[data-testid="batch-delete"]')).toBeNull();
  });

  it('勾选后按钮出现；二次确认的文案里带数量', async () => {
    const { getByTestId } = await render(
      <BatchDemo actionRef={makeActionRef()} />,
    );

    await getByTestId('select-two').click();

    const button = getByTestId('batch-delete');
    expect(button.element().textContent).toContain('批量删除');

    await button.click();

    // 二次确认：标题与内容**都带数量**
    await vi.waitFor(() => {
      const text = popconfirm()?.textContent ?? '';
      expect(text).toContain('确认删除选中的 2 条任务?');
      expect(text).toContain('选中的 2 条任务删除后不可恢复。');
    });
  });

  it('删除成功 ⇒ 调 remove(裸数组) + 刷新 + 清空勾选 + 额外回调', async () => {
    const { getByTestId } = await render(
      <BatchDemo actionRef={makeActionRef()} />,
    );

    await getByTestId('select-two').click();
    await getByTestId('batch-delete').click();
    await vi.waitFor(() => {
      expect(popconfirmOkButton()).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.remove).toHaveBeenCalledWith([1, 2]);
    });
    // 刷新 + 清空勾选（按钮消失 ⇒ 勾选没了）
    expect(mocks.reload).toHaveBeenCalled();
    expect(mocks.onDeleted).toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="batch-delete"]')).toBeNull();
    });
  });

  it('删除失败 ⇒ 不刷新 + 保留勾选（能改选后重试）', async () => {
    mocks.remove.mockRejectedValue(new Error('boom'));
    const { getByTestId } = await render(
      <BatchDemo actionRef={makeActionRef()} />,
    );

    await getByTestId('select-two').click();
    await getByTestId('batch-delete').click();
    await vi.waitFor(() => {
      expect(popconfirmOkButton()).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.remove).toHaveBeenCalled();
    });
    // ⛔ 不刷新
    expect(mocks.reload).not.toHaveBeenCalled();
    expect(mocks.onDeleted).not.toHaveBeenCalled();
    // ✅ 勾选保留 ⇒ 按钮还在
    await expect.element(getByTestId('batch-delete')).toBeVisible();
  });

  it('删完最后一页的最后一条 ⇒ 分页回到上一页（不停在空页上）', async () => {
    const actionRef = makeActionRef({
      // 第 3 页，共 21 条（每页 10 条）⇒ 第 3 页只有 1 条
      pageInfo: { current: 3, pageSize: 10, total: 21 },
    });
    const { getByTestId } = await render(<BatchDemo actionRef={actionRef} />);

    await getByTestId('select-two').click();
    await getByTestId('batch-delete').click();
    await vi.waitFor(() => {
      expect(popconfirmOkButton()).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.remove).toHaveBeenCalled();
    });
    // 新的总数 21-2=19 ⇒ 最后一页是第 2 页 ⇒ 从第 3 页回到第 2 页
    await vi.waitFor(() => {
      expect(actionRef.current.setPageInfo).toHaveBeenCalledWith({
        current: 2,
      });
    });
  });

  it('当前页还有内容 ⇒ 不动分页', async () => {
    const actionRef = makeActionRef({
      pageInfo: { current: 2, pageSize: 10, total: 30 },
    });
    const { getByTestId } = await render(<BatchDemo actionRef={actionRef} />);

    await getByTestId('select-two').click();
    await getByTestId('batch-delete').click();
    await vi.waitFor(() => {
      expect(popconfirmOkButton()).toBeTruthy();
    });
    popconfirmOkButton()?.click();

    await vi.waitFor(() => {
      expect(mocks.remove).toHaveBeenCalled();
    });
    expect(actionRef.current.setPageInfo).not.toHaveBeenCalled();
  });

  it('`useCrudTable` 不传 `batch` ⇒ **默认关闭**（没有多选、也没有按钮）', async () => {
    const { result } = await renderHook(() =>
      useCrudTable({
        create: vi.fn(),
        update: vi.fn(),
        remove: mocks.remove,
        // ⚠️ **故意不给 `batch`** ⇒ 默认关闭
      }),
    );

    // 没有多选 ⇒ ProTable 连勾选框都不渲染
    expect(result.current.rowSelection).toBeUndefined();
    // 没有批量删除按钮
    expect(result.current.batchDeleteButton).toBeNull();
  });

  it('`useCrudTable` 传了 `batch` ⇒ 有多选（`rowSelection` 不再是 undefined）', async () => {
    const { result } = await renderHook(() =>
      useCrudTable({
        create: vi.fn(),
        update: vi.fn(),
        remove: mocks.remove,
        batch: { deletePerm: DELETE_PERM, entityName: '任务' },
      }),
    );

    expect(result.current.rowSelection).toBeDefined();
  });
});
