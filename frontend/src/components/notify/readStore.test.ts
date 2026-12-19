import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addReadIds,
  READ_AT_KEY,
  READ_IDS_KEY,
  readReadAt,
  readReadIds,
  setReadAt,
} from './readStore';

/**
 * 通知的已读状态（本地存储）的单测（issue #435）。
 *
 * 钉的是三件事：
 * 1. 键与格式（`pm_notify_read_ids` = JSON 数组 · `pm_notify_read_at` = 时间戳字符串）；
 * 2. 追加是**去重**的（同一个 id 点两次不会变成两条）；
 * 3. **坏数据不许炸铃铛** —— 隐私模式 / 手滑写坏 JSON ⇒ 当作「没有已读记录」。
 */
describe('通知已读状态的本地存储', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('没有记录时返回空数组 / null', () => {
    expect(readReadIds()).toEqual([]);
    expect(readReadAt()).toBeNull();
  });

  it('追加的 id 落在 pm_notify_read_ids 里(JSON 数组)', () => {
    addReadIds(['task-12-1734000000', 'risk-5']);

    const raw = window.localStorage.getItem(READ_IDS_KEY);
    expect(raw).toBe('["task-12-1734000000","risk-5"]');
    expect(readReadIds()).toEqual(['task-12-1734000000', 'risk-5']);
  });

  it('追加是去重的(同一个 id 不会变两条)', () => {
    addReadIds(['task-1']);
    addReadIds(['task-1', 'task-2']);

    expect(readReadIds()).toEqual(['task-1', 'task-2']);
  });

  it('时间戳落在 pm_notify_read_at 里(原样字符串)', () => {
    setReadAt('2026-12-20T08:00:00.000000');

    expect(window.localStorage.getItem(READ_AT_KEY)).toBe(
      '2026-12-20T08:00:00.000000',
    );
    expect(readReadAt()).toBe('2026-12-20T08:00:00.000000');
  });

  it('空时间戳不写进去', () => {
    setReadAt('');

    expect(window.localStorage.getItem(READ_AT_KEY)).toBeNull();
  });

  it('本地存了坏 JSON 时当作「没有已读记录」(不炸)', () => {
    window.localStorage.setItem(READ_IDS_KEY, 'not-json');

    expect(readReadIds()).toEqual([]);
  });

  it('本地存的不是数组时也当作「没有已读记录」', () => {
    window.localStorage.setItem(READ_IDS_KEY, '{"a":1}');

    expect(readReadIds()).toEqual([]);
  });

  it('数组里混着非字符串时只留字符串', () => {
    window.localStorage.setItem(READ_IDS_KEY, '["task-1", 7, null]');

    expect(readReadIds()).toEqual(['task-1']);
  });
});
