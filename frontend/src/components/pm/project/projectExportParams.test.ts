import { describe, expect, it } from 'vitest';
import { toProjectExportParams } from './projectExportParams';

/**
 * 项目列表的筛选条件 ⇒ 导出参数（issue #434）。
 *
 * 钉死两件事：
 * 1. **关键词要改名**：前端叫 `keyword`，后端导出参数叫 `name`
 *    ⇒ 不改 ⇒ 后端收不到 ⇒ 导出会变成「导全部」；
 * 2. 其余筛选项（`status_code` / `priority_code` / `owner_id` / `code`）**原样带**。
 */
describe('toProjectExportParams', () => {
  it('关键词 ⇒ name', () => {
    expect(toProjectExportParams({ keyword: 'AIPM' })).toEqual({ name: 'AIPM' });
  });

  it('其余筛选项原样带，keyword 不再出现', () => {
    expect(
      toProjectExportParams({
        keyword: 'AIPM',
        status_code: 'active',
        priority_code: 'P1',
        owner_id: 3,
        code: 'AIPM',
      }),
    ).toEqual({
      name: 'AIPM',
      status_code: 'active',
      priority_code: 'P1',
      owner_id: 3,
      code: 'AIPM',
    });
  });

  it('空关键词 ⇒ 不带 name', () => {
    expect(toProjectExportParams({ keyword: '', status_code: 'active' })).toEqual(
      { status_code: 'active' },
    );
  });

  it('没有关键词 ⇒ 原样', () => {
    expect(toProjectExportParams({ status_code: 'active' })).toEqual({
      status_code: 'active',
    });
  });
});
