import { describe, expect, it } from 'vitest';
import {
  parseMilestoneFilterParams,
  writeMilestoneFilterParams,
} from './milestoneFilterParams';

/**
 * **里程碑筛选条件 ⇄ URL 参数** 的转换（issue #433）。
 *
 * 钉死四件事（照 `../task/taskFilterParams.ts` 的成对写法）：
 * 1. 读：URL 上的 `name`（关键词）/ `status_code` ⇒ 已生效条件；
 * 2. 读：URL 上没有 ⇒ 空条件（不是 `undefined` 键）；
 * 3. 写：**只写已生效条件**，空值**不写**（URL 上不留垃圾参数）；
 * 4. 写：**保留别的参数**（比如 `view`）⇒ 切视图不该把筛选条件弄丢。
 */
describe('milestoneFilterParams（URL ⇄ 筛选条件）', () => {
  it('从 URL 解析出关键词与筛选条件', () => {
    const params = new URLSearchParams('name=需求&status_code=in_progress');

    expect(parseMilestoneFilterParams(params)).toEqual({
      keyword: '需求',
      applied: { status_code: 'in_progress' },
    });
  });

  it('URL 上没有 ⇒ 空条件', () => {
    expect(parseMilestoneFilterParams(new URLSearchParams('view=list'))).toEqual(
      { keyword: '', applied: {} },
    );
  });

  it('写回：空值不写、保留别的参数', () => {
    const params = new URLSearchParams('view=list');

    const next = writeMilestoneFilterParams(params, {
      keyword: '需求',
      applied: { status_code: 'in_progress' },
    });

    expect(next.get('name')).toBe('需求');
    expect(next.get('status_code')).toBe('in_progress');
    // ⚠️ `view` 还在 ⇒ 写筛选条件不许把视图参数抹掉
    expect(next.get('view')).toBe('list');
    // ⚠️ URL 上**只有**这两个筛选参数 + 原来的 `view`（空值不写）
    expect(next.toString()).toBe('view=list&name=%E9%9C%80%E6%B1%82&status_code=in_progress');
  });

  it('写回：清空条件 ⇒ 把参数从 URL 上删掉', () => {
    const params = new URLSearchParams('view=list&name=需求&status_code=x');

    const next = writeMilestoneFilterParams(params, { keyword: '', applied: {} });

    expect(next.has('name')).toBe(false);
    expect(next.has('status_code')).toBe(false);
    expect(next.get('view')).toBe('list');
  });
});
