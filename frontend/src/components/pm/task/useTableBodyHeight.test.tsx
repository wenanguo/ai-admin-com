/**
 * `useTableBodyHeight` 的测试 —— `scroll.y` 的口径（issue #306）。
 *
 * ⚠️ 本项目跑的是 **browser mode**（vitest-browser-react）⇒ DOM 是真的
 *    ⇒ 高度得靠真实的 inline style 撑出来。
 *
 * 覆盖三件事：
 * 1. 表格体**吃满**剩余高度（工具栏 / 表头 / 分页 / 卡片内边距都算进去）
 * 2. 内容比可用高度**矮**时 ⇒ 表格体不被撑大（不制造空白滚动条）
 * 3. 表格还没渲染出来 ⇒ 不给 `scroll.y`（`undefined`）
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { useTableBodyHeight } from './useTableBodyHeight';

/** 造一张「像 ProTable」的假表：容器 → ProTable → 卡片 → 工具栏 + 表格 + 分页。 */
function FakeTable({
  available,
  contentHeight,
  onBodyHeight,
  onTableBodyHeight,
}: {
  /** 容器（视图）的高度 */
  available: number;
  /** 表格体的**内容**有多高（行多不多） */
  contentHeight: number;
  /** 把 hook 算出来的 `scroll.y` 报出来 */
  onBodyHeight: (height: number | undefined) => void;
  /** 把表格体**实际渲染出来**的高度报出来 */
  onTableBodyHeight: (height: number) => void;
}) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const tableBodyRef = useRef<HTMLDivElement>(null);

  const bodyHeight = useTableBodyHeight(container, available);
  onBodyHeight(bodyHeight);

  useLayoutEffect(() => {
    const tableBody = tableBodyRef.current;
    if (!tableBody) {
      return;
    }
    // ⚠️ 模拟 antd：`scroll.y` ⇒ 表格体的 `max-height`
    if (bodyHeight === undefined) {
      tableBody.style.maxHeight = '';
    } else {
      tableBody.style.maxHeight = `${bodyHeight}px`;
    }
    onTableBodyHeight(tableBody.clientHeight);
  }, [bodyHeight, onTableBodyHeight]);

  return (
    <div
      ref={setContainer}
      style={{ height: `${available}px`, position: 'relative' }}
    >
      <div className="ant-pro-table">
        <div className="ant-pro-card">
          <div className="ant-pro-card-body" style={{ paddingBottom: 16 }}>
            {/* 工具栏行：在 `.ant-table-wrapper` **外面** ⇒ 以前那版量法漏了它 */}
            <div
              className="ant-pro-table-list-toolbar"
              style={{ height: 64 }}
            />
            <div className="ant-table-wrapper">
              <div className="ant-table-thead" style={{ height: 47 }} />
              <div
                ref={tableBodyRef}
                className="ant-table-body"
                style={{ overflowY: 'auto' }}
              >
                <div style={{ height: `${contentHeight}px` }} />
              </div>
              <div
                className="ant-pagination"
                style={{ height: 24, marginBottom: 16 }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 只有容器、没有表格 ⇒ 量不到 ⇒ 不给 `scroll.y`。 */
function NoTable({
  onBodyHeight,
}: {
  onBodyHeight: (height: number | undefined) => void;
}) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  onBodyHeight(useTableBodyHeight(container, 600));
  return (
    <div ref={setContainer} style={{ height: '600px' }}>
      <div className="ant-pro-table" />
    </div>
  );
}

describe('useTableBodyHeight', () => {
  afterEach(() => {
    cleanup();
  });

  it('表格体吃满剩余高度（工具栏 / 表头 / 分页 / 卡片内边距都算进去）', async () => {
    let scrollY: number | undefined;
    let tableBodyHeight = 0;

    await render(
      <FakeTable
        available={600}
        contentHeight={490}
        onBodyHeight={(height) => {
          scrollY = height;
        }}
        onTableBodyHeight={(height) => {
          tableBodyHeight = height;
        }}
      />,
    );

    // 600 - 64（工具栏）- 47（表头）- 40（分页）- 16（卡片内边距）= 433
    await expect.poll(() => scrollY).toBe(433);
    // 表格体**真的**被压到 433（内容 490 ⇒ 它自己滚）
    await expect.poll(() => tableBodyHeight).toBe(433);
  });

  it('内容比可用高度矮 ⇒ 表格体不被撑大（不制造空白滚动条）', async () => {
    let scrollY: number | undefined;
    let tableBodyHeight = 0;

    await render(
      <FakeTable
        available={600}
        contentHeight={300}
        onBodyHeight={(height) => {
          scrollY = height;
        }}
        onTableBodyHeight={(height) => {
          tableBodyHeight = height;
        }}
      />,
    );

    // 目标值还是 433（内容矮了也一样：表格体最多长到那儿）
    await expect.poll(() => scrollY).toBe(433);
    // ⚠️ 但**实际高度**是内容高 300（不会被拉出空白滚动条）
    await expect.poll(() => tableBodyHeight).toBe(300);
  });

  it('表格还没渲染出来 ⇒ 不给 scroll.y', async () => {
    let scrollY: number | undefined = 123;

    await render(
      <NoTable
        onBodyHeight={(height) => {
          scrollY = height;
        }}
      />,
    );

    await expect.poll(() => scrollY).toBeUndefined();
  });
});
