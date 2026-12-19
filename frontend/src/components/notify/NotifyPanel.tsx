import { Badge, Button, Empty, Spin, Tag } from 'antd';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import type React from 'react';
import type { NotifyFeed, NotifyItem } from '@/services/api/pm/notify';
import { NOTIFY_TYPE_LABELS } from './notifyTarget';

dayjs.extend(relativeTime);

/** 通知面板的 props */
export interface NotifyPanelProps {
  /** 后端返回的通知列表（null = 还没取到 / 取数失败） */
  feed: NotifyFeed | null;
  /** 取数中 */
  loading: boolean;
  /** 「全部已读」 */
  onReadAll: () => void;
  /** 点了一条通知 */
  onItemClick: (item: NotifyItem) => void;
}

/**
 * **通知面板** —— 铃铛点开后的那张卡片（issue #435）。
 *
 * 里面是后端 `GET /pm_project/pm/notify/feed` 给的条目：
 * 标题 / 描述 / 类型标签 / 时间；未读的那条带一个红点。
 *
 * ⚠️ **空态**：没有数据（后端没给 / 取数失败）⇒ 显示「暂无通知」，
 *   **不白屏、不报错**（这是验收标准里的一条）。
 */
export function NotifyPanel({
  feed,
  loading,
  onReadAll,
  onItemClick,
}: NotifyPanelProps): React.ReactElement {
  const items = feed?.items ?? [];
  const unreadCount = feed?.unread_count ?? 0;

  return (
    <div style={{ width: 360 }}>
      {/* 头部：标题 + 「全部已读」 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '4px 4px 8px',
          borderBottom: '1px solid rgba(5, 5, 5, 0.06)',
        }}
      >
        <span style={{ fontWeight: 600 }}>通知</span>
        <Button
          type="link"
          size="small"
          disabled={unreadCount === 0}
          onClick={onReadAll}
          data-testid="notify-read-all"
        >
          全部已读
        </Button>
      </div>

      {/* 列表 */}
      <div style={{ maxHeight: 360, overflowY: 'auto' }}>
        {loading && items.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center' }}>
            <Spin />
          </div>
        ) : items.length === 0 ? (
          <div style={{ padding: 24 }}>
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无通知" />
          </div>
        ) : (
          items.map((item) => (
            <button
              type="button"
              key={item.id}
              onClick={() => onItemClick(item)}
              data-testid="notify-item"
              data-notify-id={item.id}
              style={{
                display: 'flex',
                gap: 8,
                width: '100%',
                textAlign: 'left',
                padding: '10px 4px',
                cursor: 'pointer',
                background: 'transparent',
                border: 'none',
                borderBottom: '1px solid rgba(5, 5, 5, 0.04)',
              }}
            >
              {/* 未读红点（已读的不显示） */}
              <span style={{ paddingTop: 6 }}>
                <Badge dot={item.unread} />
              </span>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: item.unread ? 600 : 400,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.title}
                </div>
                {item.desc ? (
                  <div
                    style={{
                      fontSize: 12,
                      color: 'rgba(0, 0, 0, 0.45)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.desc}
                  </div>
                ) : null}
                <div
                  style={{
                    fontSize: 12,
                    color: 'rgba(0, 0, 0, 0.45)',
                    marginTop: 2,
                  }}
                >
                  <Tag
                    bordered={false}
                    style={{ marginInlineEnd: 6, fontSize: 12, lineHeight: '16px' }}
                  >
                    {NOTIFY_TYPE_LABELS[item.type] ?? item.type}
                  </Tag>
                  {formatTime(item.time)}
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/** 时间：能解析成日期就显示「x 分钟前 / x 小时前」，否则原样显示 */
function formatTime(time: string): string {
  if (!time) return '';
  const parsed = dayjs(time);
  if (!parsed.isValid()) return time;
  return parsed.fromNow();
}

export default NotifyPanel;
