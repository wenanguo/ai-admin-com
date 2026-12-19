import { BellOutlined } from '@ant-design/icons';
import { history } from '@umijs/max';
import { App, Badge, Button, Popover } from 'antd';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import {
  getNotifyFeed,
  type NotifyFeed,
  type NotifyItem,
  readAllNotify,
} from '@/services/api/pm/notify';
import { NotifyPanel } from './NotifyPanel';
import { notifyTargetPath } from './notifyTarget';
import { addReadIds, readReadIds, setReadAt } from './readStore';

/** 铃铛的 props */
export interface NotifyBellProps {
  /**
   * 是否启用（有没有登录态）。
   *
   * ⚠️ 没登录时**不取数**：`/pm/notify/feed` 是要鉴权的
   * ⇒ 未登录时取必然 401 ⇒ 白白打扰一次请求层。
   */
  enabled?: boolean;
}

/**
 * **顶栏的通知铃铛** —— issue #435。
 *
 * ## 结构
 * - 一个 `BellOutlined` 按钮（顶栏，`app.tsx` 的 `actionsRender` 里）；
 * - 上面挂一个 `Badge` ⇒ **未读数**（`unread_count`，来自后端）
 *   ⇒ **0 时不显示数字**（antd 的 Badge 默认 `showZero=false`）；
 * - 点开是一个 `Popover` ⇒ 里面是 `NotifyPanel`（通知列表 + 「全部已读」）。
 *
 * ## 已读状态
 * **本地存储**（后端 v1 的口径）⇒ 见 `./readStore`：
 * - 取 feed 时把本地已读 id 当 `read_ids` 发给后端（后端拿它判每条的 `unread`）；
 * - 点一条 ⇒ 把它的 id 写进本地；
 * - 点「全部已读」⇒ `POST /read-all`（后端**不落库**，只回时间戳）
 *   ⇒ 把返回的 `ts` 存本地，**并**把当前列表里的 id 全写进本地
 *   （不这样处理，未读数不会归零）。
 */
export function NotifyBell({ enabled = true }: NotifyBellProps): React.ReactElement {
  const { message } = App.useApp();

  const [open, setOpen] = useState(false);
  const [feed, setFeed] = useState<NotifyFeed | null>(null);
  const [loading, setLoading] = useState(false);

  /** 取通知列表（未读 id 一起带上 ⇒ 后端才判得出 unread） */
  const load = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const res = await getNotifyFeed({
        scope: 'all',
        page: 1,
        page_size: 20,
        read_ids: readReadIds(),
      });
      setFeed(res?.data ?? null);
    } catch {
      // ⚠️ 取数失败 ⇒ 落空态（不弹全局错误、不白屏）
      setFeed(null);
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  // 挂载时取一次（顶栏一进来就能看到未读数）
  useEffect(() => {
    void load();
  }, [load]);

  /** 打开面板时刷新一次（列表可能已经变了） */
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) void load();
  };

  /** 点一条通知 ⇒ 标成已读（本地）⇒ 跳到对应的任务/项目/里程碑/风险 */
  const onItemClick = (item: NotifyItem) => {
    addReadIds([item.id]);
    setFeed((prev) =>
      prev
        ? {
            ...prev,
            unread_count: Math.max(0, prev.unread_count - (item.unread ? 1 : 0)),
            items: prev.items.map((it) =>
              it.id === item.id ? { ...it, unread: false } : it,
            ),
          }
        : prev,
    );
    setOpen(false);
    history.push(notifyTargetPath(item));
  };

  /** 「全部已读」 */
  const onReadAll = async () => {
    // ⚠️ 成功**不**自己弹 toast：请求层对非 GET 的成功响应已经弹了后端的 msg
    //   （「已全部已读」）⇒ 再弹一次就是两条。
    try {
      const res = await readAllNotify();
      const ts = res?.data?.ts;
      // ⚠️ 后端 v1 的 read-all **不落库** ⇒ 已读 id 得自己写下来
      addReadIds((feed?.items ?? []).map((item) => item.id));
      if (ts) setReadAt(ts);
      setFeed((prev) =>
        prev
          ? {
              ...prev,
              unread_count: 0,
              items: prev.items.map((item) => ({ ...item, unread: false })),
            }
          : prev,
      );
    } catch {
      // ⚠️ 请求层对这个端点**不弹**全局提示（skipUnauthorized）⇒ 这里自己说
      message.error('标记全部已读失败，请重试');
    }
  };

  const unreadCount = feed?.unread_count ?? 0;

  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={onOpenChange}
      content={
        <NotifyPanel
          feed={feed}
          loading={loading}
          onReadAll={onReadAll}
          onItemClick={onItemClick}
        />
      }
    >
      <Badge
        count={unreadCount}
        size="small"
        overflowCount={99}
        /*
          `rootClassName` 落在**徽标那一层的根**上（antd 的 `className` 是内层的）
          ⇒ e2e / 单测能精确定位「铃铛那个徽标」，
          不会被页面上别的 Badge 干扰。
        */
        rootClassName="notify-bell-badge"
      >
        <Button
          type="text"
          aria-label="通知"
          title="通知"
          data-testid="notify-bell"
          icon={<BellOutlined />}
        />
      </Badge>
    </Popover>
  );
}

export default NotifyBell;
