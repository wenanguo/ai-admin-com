import { describe, expect, it } from 'vitest';
import {
  parseRiskFilterParams,
  writeRiskFilterParams,
} from './riskFilterParams';

/**
 * **风险筛选条件 ⇄ URL 参数** 的转换（issue #433）。
 *
 * 钉死四件事（照 `../task/taskFilterParams.ts` 的成对写法）：
 * 1. 读：URL 上的 `title`（关键词）/ `project_id` / `category_code` /
 *    `status_code` / `owner_id` ⇒ 已生效条件（**数字字段转成数字**）；
 * 2. 读：URL 上没有 ⇒ 空条件（不是 `undefined` 键）；
 * 3. 写：**只写已生效条件**，空值**不写**；
 * 4. 写：**保留别的参数**（比如 `view`）。
 */
describe('riskFilterParams（URL ⇄ 筛选条件）', () => {
  it('从 URL 解析出关键词与筛选条件（数字字段转成数字）', () => {
    const params = new URLSearchParams(
      'title=上线&project_id=7&category_code=tech&status_code=open&owner_id=3',
    );

    expect(parseRiskFilterParams(params)).toEqual({
      keyword: '上线',
      applied: {
        project_id: 7,
        category_code: 'tech',
        status_code: 'open',
        owner_id: 3,
      },
    });
  });

  it('URL 上没有 ⇒ 空条件', () => {
    expect(parseRiskFilterParams(new URLSearchParams('view=list'))).toEqual({
      keyword: '',
      applied: {},
    });
  });

  it('写回：空值不写、保留别的参数', () => {
    const params = new URLSearchParams('view=list');

    const next = writeRiskFilterParams(params, {
      keyword: '上线',
      applied: { project_id: 7, status_code: 'open' },
    });

    expect(next.get('title')).toBe('上线');
    expect(next.get('project_id')).toBe('7');
    expect(next.get('status_code')).toBe('open');
    expect(next.get('view')).toBe('list');
    expect(next.has('category_code')).toBe(false);
    expect(next.has('owner_id')).toBe(false);
  });

  it('写回：清空条件 ⇒ 把参数从 URL 上删掉', () => {
    const params = new URLSearchParams('view=list&title=上线&status_code=open');

    const next = writeRiskFilterParams(params, { keyword: '', applied: {} });

    expect(next.has('title')).toBe(false);
    expect(next.has('status_code')).toBe(false);
    expect(next.get('view')).toBe('list');
  });

  it('数字字段写回时是字符串、读回来是数字（往返一致）', () => {
    const params = writeRiskFilterParams(new URLSearchParams(), {
      keyword: '',
      applied: { project_id: 7, owner_id: 3 },
    });

    expect(params.get('project_id')).toBe('7');
    expect(parseRiskFilterParams(params).applied).toEqual({
      project_id: 7,
      owner_id: 3,
    });
  });
});
