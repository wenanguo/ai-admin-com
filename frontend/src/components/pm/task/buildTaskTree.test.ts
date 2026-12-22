import { describe, expect, it } from 'vitest';
import type { TaskOut } from '@/services/api/pm/task';
import {
  buildTaskTree,
  flattenTaskTree,
  makeTask,
  TASK_TREE_MAX_DEPTH,
} from './buildTaskTree';

/**
 * **任务树组装**的测试（issue #492）。
 *
 * 钉死四件事（都是「数据上真会出现、且错了不会报错」的情况）：
 *
 * 1. **按 `parent_id` 分层**（正常三层）；
 * 2. **孤儿任务（父不存在）当根且不丢**；
 * 3. **环不死循环、不丢数据**（环上的任务当根）；
 * 4. **超过 3 层不被隐藏**（第 4、5 层照样出现在渲染结果里，只是缩进）。
 */

/** 把一棵树摊平成「id 序列」（便于断言顺序） */
function idsOf(rows: { node: { id: number | null } }[]): (number | null)[] {
  return rows.map((row) => row.node.id);
}

describe('buildTaskTree（issue #492 · 树组装）', () => {
  it('空输入 ⇒ 空树（不报错）', () => {
    const tree = buildTaskTree([]);
    expect(tree.roots).toEqual([]);
    expect(tree.total).toBe(0);
    expect(tree.hasCycle).toBe(false);
    expect(tree.orphanCount).toBe(0);
  });

  it('按 parent_id 分层：根 / 子 / 孙', () => {
    const tasks: TaskOut[] = [
      makeTask(1, null, '根任务'),
      makeTask(2, 1, '子任务'),
      makeTask(3, 2, '孙任务'),
      makeTask(4, null, '另一个根'),
    ];

    const tree = buildTaskTree(tasks);

    // 两个根（没有 parent_id 的）
    expect(tree.roots.map((node) => node.id)).toEqual([1, 4]);
    // 根的子节点
    expect(tree.roots[0].children.map((node) => node.id)).toEqual([2]);
    // 孙挂在子下面
    expect(tree.roots[0].children[0].children.map((node) => node.id)).toEqual([
      3,
    ]);
    // 层级
    expect(tree.roots[0].depth).toBe(1);
    expect(tree.roots[0].children[0].depth).toBe(2);
    expect(tree.roots[0].children[0].children[0].depth).toBe(3);
    // 一条都没丢
    expect(tree.total).toBe(4);
  });

  it('孤儿任务（父不存在）⇒ 当根处理，且不丢数据', () => {
    const tasks: TaskOut[] = [
      makeTask(1, null, '正常根'),
      makeTask(2, 999, '孤儿（父 999 不存在）'),
    ];

    const tree = buildTaskTree(tasks);

    // 孤儿是根，不是某个节点的子节点
    expect(tree.roots.map((node) => node.id)).toEqual([1, 2]);
    expect(tree.roots[1].orphan).toBe(true);
    expect(tree.orphanCount).toBe(1);
    // 一条都没丢
    expect(tree.total).toBe(2);
  });

  it('父任务被过滤掉 ⇒ 子任务当根（过滤后的数据再组树）', () => {
    // 过滤后只剩子任务（父没在结果里）⇒ 它成了孤儿 ⇒ 当根
    const tasks: TaskOut[] = [makeTask(2, 1, '只剩子任务')];

    const tree = buildTaskTree(tasks);

    expect(tree.roots.map((node) => node.id)).toEqual([2]);
    expect(tree.roots[0].orphan).toBe(true);
  });

  it('环（A↔B）⇒ 环上的任务当根，不死循环、不丢数据', () => {
    const tasks: TaskOut[] = [
      makeTask(1, 2, 'A'),
      makeTask(2, 1, 'B'),
      makeTask(3, null, '正常根'),
    ];

    const tree = buildTaskTree(tasks);

    // 数据里有环 ⇒ 如实说
    expect(tree.hasCycle).toBe(true);
    // 环上的两条都当根 ⇒ 渲染得出来（而不是无限递归）
    expect(tree.roots.map((node) => node.id).sort()).toEqual([1, 2, 3]);
    expect(tree.roots.find((node) => node.id === 1)?.inCycle).toBe(true);
    expect(tree.roots.find((node) => node.id === 2)?.inCycle).toBe(true);
    // 一条都没丢
    expect(tree.total).toBe(3);
  });

  it('自环（自己是自己的父）⇒ 当根，不丢数据', () => {
    const tree = buildTaskTree([makeTask(1, 1, '自己当父')]);

    expect(tree.hasCycle).toBe(true);
    expect(tree.roots.map((node) => node.id)).toEqual([1]);
    expect(tree.total).toBe(1);
  });

  it('很深的链（100 层）⇒ 组装不爆栈（迭代，不是递归）', () => {
    const tasks: TaskOut[] = [];
    for (let i = 1; i <= 100; i += 1) {
      tasks.push(makeTask(i, i === 1 ? null : i - 1, `第 ${i} 层`));
    }

    const tree = buildTaskTree(tasks);

    expect(tree.total).toBe(100);
    expect(tree.maxDepth).toBe(100);
    // 摊平（全部展开）⇒ 100 行都在
    const rows = flattenTaskTree(tree, {
      expandedKeys: tree.roots.flatMap((root) => collectKeys(root)),
    });
    expect(rows).toHaveLength(100);
  });
});

describe('flattenTaskTree（issue #492 · 层级上限 3 层）', () => {
  it('5 层数据 ⇒ 第 4、5 层照样渲染（缩进到第 3 层，不隐藏）', () => {
    const tasks: TaskOut[] = [
      makeTask(1, null, '第 1 层'),
      makeTask(2, 1, '第 2 层'),
      makeTask(3, 2, '第 3 层'),
      makeTask(4, 3, '第 4 层'),
      makeTask(5, 4, '第 5 层'),
    ];

    const tree = buildTaskTree(tasks);
    const rows = flattenTaskTree(tree, {
      expandedKeys: ['1', '2', '3', '4'],
    });

    // 五行都在（一条都没被隐藏）
    expect(idsOf(rows)).toEqual([1, 2, 3, 4, 5]);
    // 渲染层级封顶在 3
    expect(rows.map((row) => row.level)).toEqual([1, 2, 3, 3, 3]);
    // 第 4、5 层被标记成「折叠显示」
    expect(rows[3].clamped).toBe(true);
    expect(rows[4].clamped).toBe(true);
    expect(rows[2].clamped).toBe(false);
    expect(TASK_TREE_MAX_DEPTH).toBe(3);
    // ⚠️ **超过 3 层的条数**（与有没有展开无关 ⇒ UI 上的提示不静默）
    expect(tree.deepCount).toBe(2);
  });

  it('收起的节点 ⇒ 它的子节点不出现', () => {
    const tasks: TaskOut[] = [
      makeTask(1, null, '根'),
      makeTask(2, 1, '子'),
      makeTask(3, 2, '孙'),
    ];

    const tree = buildTaskTree(tasks);

    // 只展开根 ⇒ 子出现、孙不出现
    const rows = flattenTaskTree(tree, { expandedKeys: ['1'] });
    expect(idsOf(rows)).toEqual([1, 2]);

    // 全展开 ⇒ 孙也出来
    const all = flattenTaskTree(tree, { expandedKeys: ['1', '2'] });
    expect(idsOf(all)).toEqual([1, 2, 3]);
  });

  it('每一行都带子任务计数与「有没有子任务」', () => {
    const tasks: TaskOut[] = [
      makeTask(1, null, '根'),
      makeTask(2, 1, '子一'),
      makeTask(3, 1, '子二'),
    ];

    const tree = buildTaskTree(tasks);
    const rows = flattenTaskTree(tree, { expandedKeys: ['1'] });

    expect(rows[0].hasChildren).toBe(true);
    expect(rows[0].childCount).toBe(2);
    expect(rows[1].hasChildren).toBe(false);
    expect(rows[1].childCount).toBe(0);
  });
});

/** 收集一棵子树里所有节点的 key（测试辅助） */
function collectKeys(node: {
  key: string;
  children: { key: string; children: TreeNodeLike[] }[];
}): string[] {
  return [node.key, ...node.children.flatMap((child) => collectKeys(child))];
}

/** 子树的形状（测试辅助） */
interface TreeNodeLike {
  key: string;
  children: TreeNodeLike[];
}
