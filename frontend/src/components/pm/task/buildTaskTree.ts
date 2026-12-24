import type { TaskOut } from '@/services/api/pm/task';

/**
 * **任务树** —— 把任务按 `parent_id` 组装成树（issue #492 · 任务树视图）。
 *
 * ## 为什么抽成纯函数
 *
 * 树组装有三条**容易出错、又看不见**的规则：
 * - 孤儿任务（父任务不在数据里）⇒ **当根处理**，不许静默丢数据；
 * - 环（A 的父是 B、B 的父是 A）⇒ **当根处理**，不许死循环、不许丢数据；
 * - 层级上限 3 层 ⇒ 超出部分**缩进**显示，不许隐藏。
 *
 * ⇒ 这些规则**必须能单测** ⇒ 抽成**纯函数**（不碰 React、不发请求）
 * ⇒ 组件只管渲染。
 *
 * ## 三条纪律
 *
 * 1. **不静默丢数据**：进来的每一条任务都必须在树里出现**恰好一次**
 *    （孤儿与环上的任务都当根 ⇒ 仍然在树里）；
 * 2. **不死循环**：环上的任务**当根**（宁可层级不对，也不许页面挂死）；
 * 3. **层级有上限**：真实层级照实算，**渲染**时才折到第 3 层（见 `flattenTaskTree`）
 *    ⇒ 数据层不截断 ⇒ 「超过 3 层」这件事在 UI 上能如实说。
 */

/** 树里的一个节点 */
export interface TaskTreeNode {
  /** 行的 key（任务 id ⇒ 没有 id 时用下标兜底） */
  key: string;
  /** 这一行的任务 */
  task: TaskOut;
  /** 任务 id（没有 id ⇒ null） */
  id: number | null;
  /** 直接子任务 */
  children: TaskTreeNode[];
  /** 真实层级（根 = 1） */
  depth: number;
  /** 直接子任务数（= `children.length`） */
  childCount: number;
  /**
   * **孤儿**：它写的 `parent_id` 在数据里找不到
   * ⇒ 当根处理（数据可能是分页取回的一半，也可能是后端还没关联上）。
   */
  orphan: boolean;
  /**
   * **环上的任务**：`parent_id` 构成了环（A↔B）
   * ⇒ 当根处理（宁可层级不对，也不许死循环）。
   */
  inCycle: boolean;
}

/** 组装出来的树 */
export interface TaskTree {
  /** 根节点（= 没有父任务的 + 孤儿 + 环上的） */
  roots: TaskTreeNode[];
  /** 一共多少个任务（**等于**传进来的条数 ⇒ 不丢数据） */
  total: number;
  /** 数据里有环 */
  hasCycle: boolean;
  /** 孤儿任务有几个 */
  orphanCount: number;
  /** 最深的层级（没有子任务 ⇒ 1） */
  maxDepth: number;
  /**
   * **真实层级超过上限**的任务数（`depth > TASK_TREE_MAX_DEPTH`）。
   *
   * ⚠️ 这个数**不管有没有展开**都算 ⇒ UI 上的提示**不会因为「那一层收起了」
   *    就不出现**（不静默）。
   */
  deepCount: number;
}

/** 树里的一行（**渲染**用） */
export interface TaskTreeRow {
  /** 行的 key */
  key: string;
  /** 节点 */
  node: TaskTreeNode;
  /** **渲染**用的层级（1 ~ `maxDepth`，超出的折到上限） */
  level: number;
  /** **真实**层级（可能大于上限 ⇒ 说明这一行被折叠显示了） */
  depth: number;
  /** 真实层级超过了上限 ⇒ 这一行是「缩进到第 3 层」显示的 */
  clamped: boolean;
  /** 有子任务 */
  hasChildren: boolean;
  /** 子任务计数 */
  childCount: number;
}

/**
 * **层级上限**（PRD INV-02）—— 子任务最多 3 层。
 *
 * ⚠️ **超出不隐藏**：第 4 层及更深的**照样渲染**，只是**缩进到第 3 层**
 *    （⇒ 数据一条都不少 ⇒ UI 上注明一句「层级超过 3 层已折叠显示」）。
 */
export const TASK_TREE_MAX_DEPTH = 3;

/** 造一条任务（单测与调用方共用一份形状） */
function makeTask(
  id: number | null,
  parentId: number | null,
  title = `任务 ${id ?? '?'}`,
): TaskOut {
  return { id, parent_id: parentId, title };
}

/**
 * 按 `parent_id` 组装任务树。
 *
 * @param tasks 任务（**已过滤**的那一批 —— 过滤后的数据再组树）
 * @returns 树（根节点 + 统计）
 */
export function buildTaskTree(tasks: TaskOut[]): TaskTree {
  /*
    ⚠️ **id 重复**的数据（分页错位时可能发生）⇒ **只认第一次**
    ⇒ 否则同一个 id 会出现两次 ⇒ 树上同一个任务渲染两遍。
  */
  const byId = new Map<number, TaskOut>();
  for (const task of tasks) {
    if (task.id == null) continue;
    if (!byId.has(task.id)) byId.set(task.id, task);
  }

  /**
   * **有效的父**（`child id → parent id`）。
   *
   * - 没有 `parent_id` ⇒ 没有父（根）；
   * - `parent_id` 指向自己 ⇒ **自环** ⇒ 当根；
   * - `parent_id` 指向数据里没有的任务 ⇒ **孤儿** ⇒ 当根。
   */
  const parentOf = new Map<number, number>();
  const orphanIds = new Set<number>();
  for (const task of tasks) {
    if (task.id == null) continue;
    const parentId = task.parent_id;
    if (parentId == null) continue;
    if (parentId === task.id) continue; // 自环 ⇒ 下面单独处理
    if (!byId.has(parentId)) {
      orphanIds.add(task.id);
      continue;
    }
    parentOf.set(task.id, parentId);
  }

  /*
    **环检测**（`parent_id` 构成的环）。

    ⚠️ **不许递归**：数据里可能有很深的链 ⇒ 递归会爆栈 ⇒ 一律迭代。
    ⚠️ 判据：顺着父链往上走时**又遇见了链上的某个节点** ⇒ 走过的这一段成环。
  */
  const cycleIds = new Set<number>();
  // 自环先记下来（上面的循环里跳过了它）
  for (const task of tasks) {
    if (task.id != null && task.parent_id === task.id) cycleIds.add(task.id);
  }

  /** 节点状态：`visiting` = 在当前这条链上，`done` = 已经查过了 */
  const state = new Map<number, 'visiting' | 'done'>();
  for (const task of tasks) {
    const id = task.id;
    if (id == null) continue;
    if (state.get(id) === 'done') continue;

    /** 当前这条链上的节点（按走的顺序） */
    const path: number[] = [];
    let current: number | undefined = id;
    while (current !== undefined && state.get(current) !== 'done') {
      if (state.get(current) === 'visiting') {
        // 又遇见了链上的节点 ⇒ 从它到链尾这一段成环
        const start = path.indexOf(current);
        for (let i = start; i < path.length; i += 1) cycleIds.add(path[i]);
        break;
      }
      state.set(current, 'visiting');
      path.push(current);
      current = parentOf.get(current);
    }
    for (const node of path) state.set(node, 'done');
  }

  /**
   * **真正的父**（环上的任务 ⇒ 没有父 ⇒ 当根）。
   */
  const effectiveParentOf = (id: number): number | null => {
    if (cycleIds.has(id)) return null;
    return parentOf.get(id) ?? null;
  };

  /** 建节点（先不管层级） */
  const nodes = new Map<number, TaskTreeNode>();
  /** 没有 id 的任务 ⇒ 用下标当 key（它们一定是根：没法被引用） */
  const anonymous: { key: string; task: TaskOut }[] = [];

  for (const [index, task] of tasks.entries()) {
    if (task.id == null) {
      anonymous.push({ key: `anon-${index}`, task });
      continue;
    }
    // ⚠️ **id 重复** ⇒ 只认第一次（与 `byId` 同一口径 ⇒ 同一个任务不渲染两遍）
    if (nodes.has(task.id)) continue;
    nodes.set(task.id, {
      key: String(task.id),
      task,
      id: task.id,
      children: [],
      depth: 1,
      childCount: 0,
      orphan: orphanIds.has(task.id),
      inCycle: cycleIds.has(task.id),
    });
  }

  /** 根节点与父子关系 */
  const roots: TaskTreeNode[] = [];
  for (const node of nodes.values()) {
    const parentId = node.id == null ? null : effectiveParentOf(node.id);
    const parent = parentId == null ? undefined : nodes.get(parentId);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  for (const item of anonymous) {
    roots.push({
      key: item.key,
      task: item.task,
      id: null,
      children: [],
      depth: 1,
      childCount: 0,
      orphan: false,
      inCycle: false,
    });
  }

  /*
    **算层级**（迭代 ⇒ 不爆栈）。

    ⚠️ 环上的任务已经是根 ⇒ 从根出发**能走到每一条任务**
    ⇒ BFS 一遍就够（不会漏，也不会重复）。
  */
  let maxDepth = 1;
  let deepCount = 0;
  const queue: TaskTreeNode[] = [...roots];
  for (const root of roots) root.depth = 1;
  while (queue.length > 0) {
    const node = queue.shift() as TaskTreeNode;
    node.childCount = node.children.length;
    for (const child of node.children) {
      child.depth = node.depth + 1;
      if (child.depth > maxDepth) maxDepth = child.depth;
      // ⚠️ **真实层级超过 3 层的条数**（与有没有展开无关 ⇒ 提示不静默）
      if (child.depth > TASK_TREE_MAX_DEPTH) deepCount += 1;
      queue.push(child);
    }
  }

  let orphanCount = 0;
  for (const node of nodes.values()) if (node.orphan) orphanCount += 1;

  return {
    roots,
    // ⚠️ **树上真实存在的节点数**（id 重复时比入参少几条 ⇒ 如实说）
    total: nodes.size + anonymous.length,
    hasCycle: cycleIds.size > 0,
    orphanCount,
    maxDepth,
    deepCount,
  };
}

/**
 * 把树**摊平成一行行**（渲染用）。
 *
 * ## 三件事
 *
 * 1. **按展开状态摊平**：收起的节点 ⇒ 它的子节点**不出现**；
 * 2. **层级上限**（PRD INV-02）：`level = min(depth, maxDepth)`
 *    ⇒ 超过 3 层的**照样渲染**（缩进到第 3 层）⇒ **不隐藏数据**；
 * 3. **顺序稳定**：父在前、子在后（同一层按数据里的顺序）。
 *
 * @param tree 组装好的树
 * @param options.expandedKeys 展开着的节点的 key（**不含**根 ⇒ 根默认展开）
 * @param options.maxDepth 层级上限（默认 3）
 */
export function flattenTaskTree(
  tree: TaskTree,
  options?: {
    /** 展开着的 key 集合 */
    expandedKeys?: Iterable<string>;
    /** 层级上限（默认 `TASK_TREE_MAX_DEPTH`） */
    maxDepth?: number;
  },
): TaskTreeRow[] {
  const maxDepth = options?.maxDepth ?? TASK_TREE_MAX_DEPTH;
  const expanded = new Set(options?.expandedKeys ?? []);

  const rows: TaskTreeRow[] = [];

  /** 迭代 DFS（不用递归 ⇒ 深的链也不会爆栈） */
  const stack: TaskTreeNode[] = [...tree.roots].reverse();
  while (stack.length > 0) {
    const node = stack.pop() as TaskTreeNode;
    const hasChildren = node.children.length > 0;
    rows.push({
      key: node.key,
      node,
      level: Math.min(node.depth, maxDepth),
      depth: node.depth,
      clamped: node.depth > maxDepth,
      hasChildren,
      childCount: node.childCount,
    });
    // 展开着 ⇒ 子节点也出来（倒序入栈 ⇒ 弹出来是正序）
    if (hasChildren && expanded.has(node.key)) {
      for (let i = node.children.length - 1; i >= 0; i -= 1) {
        stack.push(node.children[i]);
      }
    }
  }

  return rows;
}

/** 单测/调用方造数据的辅助（**不在组件里用**） */
export { makeTask };

/**
 * 收集树里**有子任务**的节点 key（= 能展开/收起的那些）。
 *
 * @param tree 组装好的树
 * @returns 有子任务的节点的 key 列表
 */
export function collectExpandableKeys(tree: TaskTree): string[] {
  const keys: string[] = [];
  // ⚠️ 迭代（不用递归）⇒ 深的链也不会爆栈
  const stack: TaskTreeNode[] = [...tree.roots];
  while (stack.length > 0) {
    const node = stack.pop() as TaskTreeNode;
    if (node.children.length > 0) keys.push(node.key);
    for (const child of node.children) stack.push(child);
  }
  return keys;
}
