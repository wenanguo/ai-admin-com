/**
 * 表格体高度 —— 让 ProTable 的表格体**吃满剩余高度**（内部滚动、表头固定）。
 *
 * ## 为什么不能写死一个数
 *
 * 表格体上面还有：搜索表单（可展开/收起）+ 工具栏；下面还有分页。
 * 这些高度会变（表单收起、屏幕窄时换行）⇒ 写死的 `scroll.y` 要么留白、要么溢出。
 *
 * ## 怎么量（issue #306 改过口径）
 *
 * 以前是「表格体上方占多少 + 表格体下方占多少」两笔账**手工相加**：
 * - 上方：`thead` 的下边相对 `.ant-table-wrapper` 顶部的距离；
 * - 下方：分页占的高度。
 *
 * ⚠️ **上面那笔漏了工具栏行** —— `thead` 的下边是相对 `.ant-table-wrapper` 量的，
 *    而工具栏行在 wrapper **外面**（实测 64px）⇒ `scroll.y` 算大了
 *    ⇒ 表格体撑破视图容器 ⇒ **页面多出一条滚动条**，
 *    项目详情页里内层白卡还会**溢出**外层白卡（人 2026-12-05 的反馈）。
 *
 * ⇒ 现在改成**一个恒等式**：
 *
 * ```
 * 容器内容高度 = 表格体高度 + 其它部分高度
 * ⇒ 差多少，就给表格体补/减多少
 * ⇒ 表格体正好是「唯一会滚的那一块」
 * ```
 *
 * ⚠️ **量的是「实际渲染出来的高度」**（`clientHeight`），不是设定的 `max-height`
 *    ⇒ 内容比 `max-height` 矮时量到的是内容高
 *    ⇒ 但两种情况的**目标值是同一个**（`可用高度 − 表格体上方 − 表格体下方`）
 *    ⇒ 量一次就收敛，不会来回抖。
 *
 * ⚠️ 量不到（表格还没渲染）⇒ 返回 `undefined`
 *   ⇒ **不给 `scroll.y`**（表格自然高度）⇒ 等量到了再给。
 */
import { useEffect, useState } from 'react';

/** 表格体的下限（太矮就没法看了）。 */
const MIN_BODY_HEIGHT = 200;

/** 一个元素占的总高度（内容 + 上下外边距）。 */
function occupied(element: Element): number {
  const style = window.getComputedStyle(element);
  const marginTop = Number.parseFloat(style.marginTop) || 0;
  const marginBottom = Number.parseFloat(style.marginBottom) || 0;
  return element.getBoundingClientRect().height + marginTop + marginBottom;
}

/**
 * 量表格体的高度。
 *
 * @param container 包住 ProTable 的容器（还没有时传 `null`）
 * @param availableHeight 视图的可用高度（内容区里还剩多少）
 */
export function useTableBodyHeight(
  container: HTMLElement | null,
  availableHeight: number,
): number | undefined {
  const [bodyHeight, setBodyHeight] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!container) {
      return undefined;
    }
    // ⚠️ 拷一份到局部常量：下面两个函数是**闭包**，
    //    TypeScript 不会把参数的空值收窄带进闭包（参数是可变的）。
    const view = container;

    /*
      ⚠️ **要观察的不止容器**（issue #306）：
      容器的高度是**写死**的 ⇒ 表格内容变了（数据到了、行数变了），
      容器尺寸**不变** ⇒ 只观察容器**看不到**变化 ⇒ 量出来的值会停在
      「加载中」那一次（错的）⇒ 表格体撑破容器 ⇒ 页面多一条滚动条。

      ⇒ 还要观察**表格本身**（wrapper 与 tbody）：它们的高度变了就重量。
    */
    const observer = new ResizeObserver(() => measure());
    observer.observe(view);
    /** 当前被观察的表格元素（表格重挂时要换人观察）。 */
    let observed: Element[] = [];
    function observeTable() {
      const targets = [
        view.querySelector('.ant-table-wrapper'),
        view.querySelector('.ant-table-tbody'),
      ].filter((element): element is Element => element != null);
      const same =
        targets.length === observed.length &&
        targets.every((element, index) => element === observed[index]);
      if (same) {
        return;
      }
      for (const element of observed) {
        observer.unobserve(element);
      }
      observed = targets;
      for (const element of observed) {
        observer.observe(element);
      }
    }

    function measure() {
      const wrapper = view.querySelector('.ant-table-wrapper');
      const thead =
        wrapper?.querySelector('.ant-table-thead') ??
        wrapper?.querySelector('thead');
      if (!wrapper || !thead) {
        // 表格还没渲染出来 ⇒ 先不给 scroll.y
        return;
      }

      /*
        **表格体（可滚的那块）现在有多高** ——
        - 有 `scroll.y` ⇒ `.ant-table-body`（它就是滚动区）；
        - 没有 ⇒ 整张表渲染在 `.ant-table-content` 里 ⇒ 减去表头就是表体。
      */
      const scrollBody = wrapper.querySelector('.ant-table-body');
      const plainBody = wrapper.querySelector('.ant-table-content');
      const bodyHeightNow = scrollBody
        ? scrollBody.clientHeight
        : Math.max(
            0,
            (plainBody?.clientHeight ?? 0) -
              thead.getBoundingClientRect().height,
          );

      /*
        **容器里的内容一共有多高** ——
        ⚠️ 用「容器各个子节点占的总高」，而不是 `container.scrollHeight`：
           内容**比容器矮**时 `scrollHeight` 返回的是容器自己的高度
           ⇒ 差值永远是 0 ⇒ 永远量不到「矮了多少」。
        ⇒ 逐个子节点量 ⇒ 内容矮时也能算出「矮了多少」。
      */
      const contentHeight = Array.from(view.children).reduce(
        (total, child) => total + occupied(child),
        0,
      );

      // 差多少就把表格体补/减多少 ⇒ 容器内容正好等于可用高度
      const next = Math.max(
        MIN_BODY_HEIGHT,
        Math.round(bodyHeightNow + (availableHeight - contentHeight)),
      );
      setBodyHeight((current) =>
        current === undefined || Math.abs(current - next) >= 1 ? next : current,
      );
      // 表格刚挂上/换了人 ⇒ 换观察目标
      observeTable();
    }

    measure();
    return () => observer.disconnect();
    // ⚠️ `bodyHeight` 也要进依赖：量一次 ⇒ 改一次 ⇒ 再量一次（收敛用）。
    //    两轮的**目标值相同** ⇒ 第二次量出来的差值是 0 ⇒ 状态不再变 ⇒ 停。
  }, [availableHeight, bodyHeight, container]);

  return bodyHeight;
}
