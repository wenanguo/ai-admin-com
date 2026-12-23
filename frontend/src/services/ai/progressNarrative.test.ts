import { describe, expect, it, vi } from 'vitest';

/**
 * **进度预测的 AI 说明 service 单测**（issue #525）。
 *
 * 钉死：
 * 1. 打的是**相对路径** `/ai-api/chat`（⛔ 浏览器不直连后端端口）；
 * 2. 提示词里带全了前端算好的数字；
 * 3. ⭐ **AI 编数字 ⇒ 降级**（`ok: false`）；
 * 4. 各种失败形态（网络错 / 非 2xx / `ok:false` / 空文本 / 非 JSON）⇒ 降级。
 */
import { computeProgressPrediction } from '@/components/pm/progress/prediction';
import {
  buildProgressNarrativePrompt,
  PROGRESS_NARRATIVE_ENDPOINT,
  requestProgressNarrative,
} from './progressNarrative';

const TODAY = '2026-03-01';

const TASKS = [
  {
    id: 1,
    status_code: 'done',
    estimate_hours: 10,
    actual_hours: 8,
    created_time: '2026-02-01T09:00:00',
  },
  {
    id: 2,
    status_code: 'done',
    estimate_hours: 30,
    actual_hours: 42,
    created_time: '2026-02-05T09:00:00',
  },
  {
    id: 3,
    status_code: 'in_progress',
    estimate_hours: 100,
    actual_hours: null,
    created_time: '2026-02-10T09:00:00',
  },
];

const prediction = computeProgressPrediction(TASKS, { today: TODAY });

/** 造一个「返回固定 body」的 `fetch` 替身。 */
function fakeFetch(
  body: string,
  init: { status?: number; ok?: boolean } = {},
): ReturnType<typeof vi.fn> {
  return vi.fn(async () => ({
    ok: init.ok ?? (init.status ?? 200) < 400,
    status: init.status ?? 200,
    text: async () => body,
  })) as unknown as ReturnType<typeof vi.fn>;
}

describe('进度预测 AI 说明 · 请求', () => {
  it('打的是相对路径 /ai-api/chat（⛔ 不直连后端端口）', async () => {
    const fetchImpl = fakeFetch(
      JSON.stringify({ ok: true, reply: '进度平稳，按当前速率可如期完成。' }),
    );
    await requestProgressNarrative(prediction, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(PROGRESS_NARRATIVE_ENDPOINT);
    expect(url).toBe('/ai-api/chat');
    expect(url).not.toMatch(/https?:\/\//);
    expect(init.method).toBe('POST');
  });

  it('提示词里带全了前端算好的数字（剩余估时 / 速率 / 预计完成日）', () => {
    const prompt = buildProgressNarrativePrompt(prediction);
    expect(prompt).toContain('剩余估时：100 小时');
    expect(prompt).toContain('当前速率：1.7 小时/天');
    expect(prompt).toContain('预计完成日：2026-04-28');
    expect(prompt).toContain('不得推算、换算或编造任何其它数字');
  });

  it('正常返回 ⇒ ok: true 且原文透传', async () => {
    const text = '当前完成率 66.7%，剩余估时 100 小时，预计 2026-04-28 完成。';
    const fetchImpl = fakeFetch(JSON.stringify({ ok: true, reply: text }));
    const result = await requestProgressNarrative(prediction, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(true);
    expect(result.text).toBe(text);
  });
});

describe('进度预测 AI 说明 · ⭐ 数字校验（AI 不许编数字）', () => {
  it('AI 编了数字（剩余 120 小时）⇒ 降级', async () => {
    const fetchImpl = fakeFetch(
      JSON.stringify({
        ok: true,
        reply: '剩余 120 小时，预计 2026-04-28 完成。',
      }),
    );
    const result = await requestProgressNarrative(prediction, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.text).toBe('');
    expect(result.reason).toContain('不一致');
  });

  it('AI 编了日期（2026-05-01）⇒ 降级', async () => {
    const fetchImpl = fakeFetch(
      JSON.stringify({
        ok: true,
        reply: '预计 2026-05-01 完成，剩余 100 小时。',
      }),
    );
    const result = await requestProgressNarrative(prediction, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
  });
});

describe('进度预测 AI 说明 · 降级形态', () => {
  it('网络错误 ⇒ 降级（不抛）', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('boom');
    });
    const result = await requestProgressNarrative(prediction, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('连不上 AI 服务');
  });

  it('HTTP 500 ⇒ 降级', async () => {
    const fetchImpl = fakeFetch('{"ok":false,"error":"炸了"}', { status: 500 });
    const result = await requestProgressNarrative(prediction, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('炸了');
  });

  it('ok:false ⇒ 降级', async () => {
    const fetchImpl = fakeFetch('{"ok":false,"error":"模型没答上来"}');
    const result = await requestProgressNarrative(prediction, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('模型没答上来');
  });

  it('空文本 ⇒ 降级', async () => {
    const fetchImpl = fakeFetch('{"ok":true,"reply":"   "}');
    const result = await requestProgressNarrative(prediction, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('没有返回内容');
  });

  it('返回的不是 JSON ⇒ 降级（生产 SPA fallback）', async () => {
    const fetchImpl = fakeFetch('<!doctype html><html></html>');
    const result = await requestProgressNarrative(prediction, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('不是 JSON');
  });
});
