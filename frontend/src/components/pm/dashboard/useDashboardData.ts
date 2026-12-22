import { useEffect, useState } from 'react';
import { type DashboardSnapshot, loadDashboardSnapshot } from './dashboardData';

/**
 * **工作台的数据 hook**（issue #490）。
 *
 * ⚠️ **取数失败不抛**（在 `loadDashboardSnapshot` 里被吃成 `errors`）
 *    ⇒ 这里只会拿到「有数据」或「有错误」两种快照 ⇒ 界面顶部给**一条**提示。
 */
export interface UseDashboardDataResult {
  snapshot: DashboardSnapshot | null;
  loading: boolean;
}

/**
 * 取一次工作台数据。
 *
 * @param load 覆盖取数函数（测试用；默认走真 service）
 */
export function useDashboardData(
  load?: () => Promise<DashboardSnapshot>,
): UseDashboardDataResult {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const loader = load ?? (() => loadDashboardSnapshot());
    setLoading(true);
    loader()
      .then((result) => {
        if (cancelled) return;
        setSnapshot(result);
      })
      .catch(() => {
        // ⚠️ 万一 loader 抛了 ⇒ 落空态（页面不白屏）
        if (!cancelled) setSnapshot(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  return { snapshot, loading };
}

export default useDashboardData;
