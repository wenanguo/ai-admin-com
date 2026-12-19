import { describe, expect, it } from 'vitest';
import {
  parseProjectFilterParams,
  writeProjectFilterParams,
} from './projectFilterParams';

/**
 * **项目筛选条件 ⇄ URL 参数** 的转换（issue #433）。
 *
 * 钉死四件事（照 `../task/taskFilterParams.ts` 的成对写法）：
 * 1. 读：URL 上的 `keyword`（项目的关键词走**自己的参数 key**）/ `status_code` /
 *    `priority_code` / `owner_id` / `code` ⇒ 已生效条件；
 * 2. 读：URL 上没有 ⇒ 空条件；
 * 3. 写：**只写已生效条件**，空值**不写**；
 * 4. 写：**保留别的参数**（`view=list|card` ⇒ 切视图不丢筛选条件）。
 */
describe('projectFilterParams（URL ⇄ 筛选条件）', () => {
  it('从 URL 解析出关键词与筛选条件（数字字段转成数字）', () => {
    const params = new URLSearchParams(
      'keyword=核心&status_code=doing&priority_code=P0&owner_id=7&code=AIPM',
    );

    expect(parseProjectFilterParams(params)).toEqual({
      keyword: '核心',
      applied: {
        status_code: 'doing',
        priority_code: 'P0',
        owner_id: 7,
        code: 'AIPM',
      },
    });
  });

  it('URL 上没有 ⇒ 空条件', () => {
    expect(parseProjectFilterParams(new URLSearchParams('view=card'))).toEqual({
      keyword: '',
      applied: {},
    });
  });

  it('写回：空值不写、保留 `view` 参数', () => {
    const params = new URLSearchParams('view=card');

    const next = writeProjectFilterParams(params, {
      keyword: '核心',
      applied: { status_code: 'doing', owner_id: 7 },
    });

    expect(next.get('keyword')).toBe('核心');
    expect(next.get('status_code')).toBe('doing');
    expect(next.get('owner_id')).toBe('7');
    // ⚠️ `view` 还在 ⇒ 写筛选条件不许把视图参数抹掉
    expect(next.get('view')).toBe('card');
    expect(next.has('priority_code')).toBe(false);
    expect(next.has('code')).toBe(false);
  });

  it('写回：清空条件 ⇒ 把参数从 URL 上删掉', () => {
    const params = new URLSearchParams(
      'view=card&keyword=核心&status_code=doing',
    );

    const next = writeProjectFilterParams(params, {
      keyword: '',
      applied: {},
    });

    expect(next.has('keyword')).toBe(false);
    expect(next.has('status_code')).toBe(false);
    expect(next.get('view')).toBe('card');
  });
});
