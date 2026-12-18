import { describe, expect, it } from 'vitest';
import {
  parseTaskFilterParams,
  writeTaskFilterParams,
} from './taskFilterParams';

/**
 * **筛选条件 ⇄ URL 参数** 的转换（issue #418）。
 *
 * 钉死四件事：
 * 1. 读：URL 上的 `title` / `status_code` / `priority_code` / `type_code` /
 *    `project_id` / `assignee_id` ⇒ 已生效条件（数字字段转成**数字**）；
 * 2. 读：URL 上没有 ⇒ 空条件（不是 `undefined` 键）；
 * 3. 写：**只写已生效条件**，空值**不写**（URL 上不留垃圾参数）；
 * 4. 写：**保留别的参数**（比如 `view`）⇒ 切视图不该把筛选条件弄丢。
 */
describe('taskFilterParams（URL ⇄ 筛选条件）', () => {
  it('从 URL 解析出关键词与筛选条件', () => {
    const params = new URLSearchParams(
      'title=需求&status_code=in_progress&priority_code=P0&type_code=feature&project_id=7&assignee_id=3',
    );

    expect(parseTaskFilterParams(params)).toEqual({
      keyword: '需求',
      applied: {
        status_code: 'in_progress',
        priority_code: 'P0',
        type_code: 'feature',
        project_id: 7,
        assignee_id: 3,
      },
    });
  });

  it('URL 上没有 ⇒ 空条件', () => {
    expect(parseTaskFilterParams(new URLSearchParams('view=gantt'))).toEqual({
      keyword: '',
      applied: {},
    });
  });

  it('写回：空值不写、保留别的参数', () => {
    const params = new URLSearchParams('view=gantt');

    const next = writeTaskFilterParams(params, {
      keyword: '需求',
      applied: { status_code: 'in_progress' },
    });

    expect(next.get('title')).toBe('需求');
    expect(next.get('status_code')).toBe('in_progress');
    // ⚠️ `view` 还在 ⇒ 写筛选条件不许把视图参数抹掉
    expect(next.get('view')).toBe('gantt');
    // 空值不写
    expect(next.has('priority_code')).toBe(false);
    expect(next.has('project_id')).toBe(false);
  });

  it('写回：清空条件 ⇒ 把参数从 URL 上删掉', () => {
    const params = new URLSearchParams(
      'view=board&title=需求&status_code=in_progress',
    );

    const next = writeTaskFilterParams(params, { keyword: '', applied: {} });

    expect(next.has('title')).toBe(false);
    expect(next.has('status_code')).toBe(false);
    expect(next.get('view')).toBe('board');
  });

  it('数字字段写回时是字符串、读回来是数字（往返一致）', () => {
    const params = writeTaskFilterParams(new URLSearchParams(), {
      keyword: '',
      applied: { project_id: 7, assignee_id: 3 },
    });

    expect(params.get('project_id')).toBe('7');
    expect(parseTaskFilterParams(params).applied).toEqual({
      project_id: 7,
      assignee_id: 3,
    });
  });
});
