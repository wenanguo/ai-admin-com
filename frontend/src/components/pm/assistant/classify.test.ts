/**
 * 单测 —— **意图分类**的调用（issue #524）。
 *
 * 钉死四件事：
 * 1. 请求打的是**相对路径** `/ai-api/chat/structured`（⛔ 浏览器不直连后端端口）；
 * 2. body 是 `{message, schema:'intent'}`（⛔ **只传 id**，不传内联 schema）；
 * 3. 成功 ⇒ 返回 `{intent, need, query}`（`need` 只保留**词表内**的）；
 * 4. 失败（HTTP 422 / 非 JSON / 网络错）⇒ **抛错**（⇒ 上层降级到意图下拉）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyIntent } from './classify';

/** 造一个「像 fetch 响应」的东西。 */
function makeResponse(status: number, body: unknown): Response {
  const isText = typeof body === 'string';
  const text = isText ? String(body) : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => {
      if (isText) throw new SyntaxError('Unexpected token < in JSON');
      return body;
    },
  } as unknown as Response;
}

describe('项目助理 · 意图分类（issue #524）', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('请求打的是相对路径 /ai-api/chat/structured，body 只传 schema id', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        makeResponse(200, {
          ok: true,
          data: { intent: 'progress_query', need: ['tasks'], query: '项目进度' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await classifyIntent('这个项目进度怎么样？');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/ai-api/chat/structured');
    // ⛔ 相对路径 ⇒ 走 dev 代理 ⇒ 浏览器碰不到后端端口
    expect(url).not.toMatch(/:\d{2,5}/);
    expect(JSON.parse(String(options?.body))).toEqual({
      message: '这个项目进度怎么样？',
      schema: 'intent',
    });
  });

  it('成功 ⇒ 返回 {intent, need, query}', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        makeResponse(200, {
          ok: true,
          data: {
            intent: 'risk_query',
            need: ['project', 'risks'],
            query: '项目有哪些风险',
          },
        }),
      ),
    );

    await expect(classifyIntent('有哪些风险？')).resolves.toEqual({
      intent: 'risk_query',
      need: ['project', 'risks'],
      query: '项目有哪些风险',
    });
  });

  it('need 里不在词表的词被丢掉（不许拼出不存在的端点）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        makeResponse(200, {
          ok: true,
          data: {
            intent: 'risk_query',
            need: ['risks', 'bogus'],
            query: '风险',
          },
        }),
      ),
    );

    const result = await classifyIntent('有哪些风险？');
    expect(result.need).toEqual(['risks']);
  });

  it('422（模型输出不合规）⇒ 抛错（⇒ 上层降级）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        makeResponse(422, { ok: false, error: '模型输出不符合约定格式' }),
      ),
    );

    await expect(classifyIntent('随便问一句')).rejects.toThrow();
  });

  it('返回的不是 JSON ⇒ 抛错', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => makeResponse(200, '<!doctype html><html></html>')),
    );

    await expect(classifyIntent('随便问一句')).rejects.toThrow();
  });

  it('网络不通 ⇒ 抛错', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('Failed to fetch');
      }),
    );

    await expect(classifyIntent('随便问一句')).rejects.toThrow();
  });
});
