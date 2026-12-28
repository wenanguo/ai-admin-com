/**
 * **「标签」字段的序列化 / 反序列化**（issue #607）的单测。
 *
 * 钉死四件事：
 *
 * 1. **反序列化**：后端的 JSON 字符串 ⇒ 标签数组（并 trim / 去重 / 去空）；
 * 2. **容错**：坏 JSON / 不是数组 / 数组里混了非字符串 ⇒ **当空数组**
 *    （弹窗不许炸 —— 老数据里存过坏 JSON）；
 * 3. **序列化**：标签数组 ⇒ JSON 字符串（形状与改动前完全一致）；
 * 4. **空值口径**：没有标签 ⇒ **`null`**（⛔ 不是 `"[]"`、不是 `""`）。
 */
import { describe, expect, it } from 'vitest';
import {
  normalizeTagList,
  parseTagList,
  serializeTagList,
} from './tagInput';

describe('标签字段：反序列化（后端 JSON 字符串 ⇒ 数组）', () => {
  it('合法的 JSON 数组 ⇒ 数组', () => {
    expect(parseTagList('["财务","合规"]')).toEqual(['财务', '合规']);
  });

  it('空值 ⇒ 空数组', () => {
    expect(parseTagList(null)).toEqual([]);
    expect(parseTagList(undefined)).toEqual([]);
    expect(parseTagList('')).toEqual([]);
    expect(parseTagList('   ')).toEqual([]);
  });

  it('坏 JSON ⇒ 空数组（不抛错）', () => {
    expect(parseTagList('不是 JSON')).toEqual([]);
    expect(parseTagList('["财务"')).toEqual([]);
  });

  it('不是数组 ⇒ 空数组', () => {
    expect(parseTagList('{"a":1}')).toEqual([]);
    expect(parseTagList('42')).toEqual([]);
    expect(parseTagList('"财务"')).toEqual([]);
  });

  it('数组里混了非字符串 ⇒ 只留字符串的那些', () => {
    expect(parseTagList('["财务",1,null,"合规"]')).toEqual(['财务', '合规']);
  });

  it('顺带 trim + 去重 + 去空', () => {
    expect(parseTagList('[" 财务 ","财务","  ","合规"]')).toEqual([
      '财务',
      '合规',
    ]);
  });
});

describe('标签字段：序列化（数组 ⇒ 后端 JSON 字符串）', () => {
  it('有标签 ⇒ JSON 字符串', () => {
    expect(serializeTagList(['财务', '合规'])).toBe('["财务","合规"]');
  });

  it('空 ⇒ null（⛔ 不是 "[]"、不是 ""）', () => {
    expect(serializeTagList([])).toBeNull();
    expect(serializeTagList(null)).toBeNull();
    expect(serializeTagList(undefined)).toBeNull();
    expect(serializeTagList(['  '])).toBeNull();
  });

  it('序列化前也 trim + 去重', () => {
    expect(serializeTagList([' 财务 ', '财务', '合规'])).toBe(
      '["财务","合规"]',
    );
  });
});

describe('标签字段：规范化（trim · 去空 · 去重 · 保序）', () => {
  it('去空 + 去重 + 保序', () => {
    expect(normalizeTagList(['b', ' a ', 'b', '', '  ', 'a'])).toEqual([
      'b',
      'a',
    ]);
  });

  it('非数组 ⇒ 空数组', () => {
    expect(normalizeTagList(null)).toEqual([]);
    expect(normalizeTagList(undefined)).toEqual([]);
  });

  it('非字符串的项被丢掉', () => {
    expect(
      normalizeTagList(['a', 1 as unknown as string, null as unknown as string]),
    ).toEqual(['a']);
  });
});
