/**
 * **任务列定义**里「ID」与「任务标题」两列**固定在左侧**（issue #628）。
 *
 * 人 2026-12-24 的原话：
 * 「任务列表中 向右滑动，固定ID 和 任务标题 两列不滑动」
 *
 * ⇒ 钉死四件事：
 *
 * 1. **「ID」列** `fixed: 'left'`（且有 `width` —— antd 的固定列**必须**有宽度，
 *    否则不生效）；
 * 2. **「任务标题」列** `fixed: 'left'`（同样有宽度）；
 * 3. ⛔ **其余列一个都不固定**（所属项目 / 里程碑 / 状态 / 优先级 / 类型 / 负责人 /
 *    日期 / 工时 …… 都照旧跟着滑）；
 * 4. ⛔ **标题列的渲染逻辑没被动**（树形缩进 + 展开按钮在 `TaskListView` 里
 *    覆盖 `render` ⇒ 这里只钉「列定义里有 `fixed`」，
 *    树形那部分由 `TaskListView.test.tsx` / e2e 钉）。
 */
import { describe, expect, it, vi } from 'vitest';

/*
  ⚠️ **为什么这里 mock `@umijs/max`**：
  `columns/task.tsx` 的 import 链会经 `DictTag` → `useDictOptions` → service 层
  把 `@umijs/max`（内含 picomatch / readdirp，需要 `process`）拖进浏览器包
  ⇒ browser 模式下加载不了那个文件（与 `columns/assigneeOptions.ts` 的注释同款坑）。
  ⇒ 这里只测**列定义**（纯数据）⇒ 把 `@umijs/max` mock 掉即可。
*/
vi.mock('@umijs/max', () => ({ request: vi.fn() }));

import { taskColumns } from './task';

/** 按 title 找列。 */
function columnByTitle(title: string) {
  const column = taskColumns().find((item) => item.title === title);
  expect(column, `要能找到「${title}」这一列`).toBeTruthy();
  return column!;
}

describe('任务列定义：ID 与任务标题固定在左侧（issue #628）', () => {
  it('「ID」列固定在左侧（有宽度）', () => {
    const column = columnByTitle('ID');
    expect(column.fixed, '「ID」列要固定在左侧').toBe('left');
    expect(column.width, '固定列必须有宽度（antd 没有宽度就不生效）').toBeTruthy();
  });

  it('「任务标题」列固定在左侧（有宽度）', () => {
    const column = columnByTitle('任务标题');
    expect(column.fixed, '「任务标题」列要固定在左侧').toBe('left');
    expect(column.width, '固定列必须有宽度（antd 没有宽度就不生效）').toBeTruthy();
  });

  it('其余列一个都不固定（照旧跟着滑）', () => {
    const fixed = taskColumns()
      .filter((column) => column.fixed)
      .map((column) => column.title);
    expect(
      fixed.sort(),
      '只有「ID」与「任务标题」两列固定（其余列不许动）',
    ).toEqual(['ID', '任务标题']);
  });

  it('列的顺序没变：ID 在最前、任务标题紧随其后', () => {
    const titles = taskColumns().map((column) => column.title);
    expect(titles[0]).toBe('ID');
    expect(titles[1]).toBe('任务标题');
  });
});
