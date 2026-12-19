import { Statistic } from 'antd';
import type React from 'react';
import { useEffect, useState } from 'react';
import { getMyStats, type MyStats } from '@/services/api/pm/meStats';

/** 三张卡的定义（顺序 = 展示顺序） */
const CARDS: {
  key: keyof MyStats;
  title: string;
  hint: string;
}[] = [
  {
    key: 'active_tasks',
    title: '进行中的任务',
    hint: '我名下未完成的任务',
  },
  {
    key: 'week_done',
    title: '本周完成',
    hint: '本周完成的任务',
  },
  {
    key: 'ai_used',
    title: 'AI 使用次数',
    // ⚠️ 后端 `ai_used` **硬编码为 0**（AI chat 的 schema 还没定）
    //   ⇒ 前端**照常显示这张卡**，值就是后端返回的那个数，
    //   **不许自己算一个 AI 次数糊上去**
    hint: '后端暂未统计，恒为 0',
  },
];

/** 「我的统计」的 props */
export interface MyStatsCardsProps {
  /** 覆盖取数（测试用） */
  load?: () => Promise<{ data: MyStats | null } | null>;
}

/**
 * **「我的统计」数据卡区** —— issue #435。
 *
 * ## 三个数（口径全在后端 `me_stats/service.py`）
 * - `active_tasks` —— 我是 assignee 且状态不在 done / cancelled 的任务数；
 * - `week_done` —— 我是 assignee、状态是 done、实际完成日在本周一之后的任务数；
 * - `ai_used` —— ⚠️ **后端硬编码 0**（AI chat 的 schema 未定）⇒ 照常显示这张卡。
 *
 * ## 放在哪儿
 * **项目详情页顶部**（PM 的建议之一；主人可另拍板）。
 * ⇒ 做成**独立组件** ⇒ 挪位置的成本 = 换个 import。
 *
 * ## 空态
 * 取不到数据 ⇒ 每张卡显示 `-`（**不白屏、不报错**）。
 */
export function MyStatsCards({ load }: MyStatsCardsProps): React.ReactElement {
  const [stats, setStats] = useState<MyStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const loader = load ?? (() => getMyStats());
    setLoading(true);
    loader()
      .then((res) => {
        if (cancelled) return;
        setStats(res?.data ?? null);
      })
      .catch(() => {
        // ⚠️ 取数失败 ⇒ 落空态（不弹全局错误、不白屏）
        if (!cancelled) setStats(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  return (
    <div
      data-testid="my-stats"
      style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}
    >
      {CARDS.map((card) => (
        <div
          key={card.key}
          data-testid={`my-stats-${card.key}`}
          style={{
            flex: '1 1 180px',
            minWidth: 160,
            padding: '12px 16px',
            borderRadius: 8,
            border: '1px solid rgba(5, 5, 5, 0.06)',
            background: 'rgba(255, 255, 255, 0.6)',
          }}
        >
          <Statistic
            title={card.title}
            value={stats ? (stats[card.key] ?? '-') : '-'}
            loading={loading}
            valueStyle={{ fontSize: 24 }}
          />
          <div style={{ fontSize: 12, color: 'rgba(0, 0, 0, 0.45)' }}>
            {card.hint}
          </div>
        </div>
      ))}
    </div>
  );
}

export default MyStatsCards;
