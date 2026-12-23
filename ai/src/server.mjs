/**
 * HTTP 契约（issue #483）。
 *
 * | 方法 | 路径 | 请求 | 响应 |
 * | ---- | ---- | ---- | ---- |
 * | `GET` | `/health` | —— | `{ ok, dshVersion, model, provider }` |
 * | `POST` | `/chat` | `{ "message": "一句话" }` | `{ ok, reply, model, provider, durationMs }` |
 * | `POST` | `/chat/structured` | `{ "message": "一句话", "schema": "tasks" \| <内联 schema> }` | `{ ok, data, model, provider, durationMs }` |
 *
 * - `POST /chat` ⇒ **真调模型**（不是 mock）⇒ 第一版**整段返回**（不做 SSE）。
 * - 缺 `message` ⇒ `400`；模型调用失败 ⇒ `502`（错误文本可读）。
 * - `POST /chat/structured`（issue #521）⇒ **按 schema 出结构化结果** ⇒ 服务端**必校验**
 *   ⇒ ⛔ 不合规的 JSON **绝不**返回给调用方（⇒ `422 invalid_output`）。
 *
 * ⚠️ 本文件不含任何凭据。
 */
import { createServer as createHttpServer } from 'node:http';

import { ERROR_CODES, errorText } from './schemas/errors.mjs';
import { getSchema, isUsableSchema } from './schemas/registry.mjs';

/** 请求体上限（1 MiB ⇒ 一句话足够）。 */
const MAX_BODY_BYTES = 1024 * 1024;

/**
 * 读请求体。
 *
 * @param {import('node:http').IncomingMessage} req 请求。
 * @returns {Promise<string>} 文本。
 */
function readBody(req) {
	return new Promise((resolve, reject) => {
		let size = 0;
		const chunks = [];
		req.on('data', (chunk) => {
			size += chunk.length;
			if (size > MAX_BODY_BYTES) {
				reject(new Error('请求体太大'));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
		req.on('error', reject);
	});
}

/** 错误码 ⇒ HTTP 状态（issue #521）。 */
const STATUS_BY_CODE = {
	[ERROR_CODES.bad_request]: 400,
	[ERROR_CODES.schema_not_found]: 404,
	[ERROR_CODES.invalid_output]: 422,
	[ERROR_CODES.llm_unavailable]: 502,
	[ERROR_CODES.timeout]: 504,
};

/**
 * 是不是一个普通对象（不是数组 / 不是 null）。
 *
 * @param {unknown} value 值。
 * @returns {boolean} 是普通对象。
 */
function isPlainObject(value) {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 造 HTTP 服务。
 *
 * @param {object} deps 依赖（可注入 ⇒ 便于单测）。
 * @param {(message: string) => Promise<object>} deps.chat 真调模型的那一层。
 * @param {(message: string, schema: object) => Promise<object>} [deps.structured] 按 schema 出结构化结果的那一层。
 * @param {() => object} deps.health health 负载。
 * @param {(line: string) => void} [deps.log] 日志。
 * @returns {import('node:http').Server} HTTP 服务。
 */
export function createServer(deps) {
	const { chat, health, structured, log = () => {} } = deps;

	return createHttpServer(async (req, res) => {
		/** 回 JSON。 */
		const sendJson = (status, body) => {
			const payload = JSON.stringify(body);
			res.writeHead(status, {
				'content-type': 'application/json; charset=utf-8',
				'content-length': Buffer.byteLength(payload),
			});
			res.end(payload);
		};

		const url = new URL(req.url ?? '/', 'http://127.0.0.1');

		try {
			if (url.pathname === '/health') {
				if (req.method !== 'GET' && req.method !== 'HEAD') {
					sendJson(405, { ok: false, error: `方法不对：${req.method} /health（只支持 GET）` });
					return;
				}
				sendJson(200, health());
				return;
			}

			if (url.pathname === '/chat') {
				if (req.method !== 'POST') {
					sendJson(405, { ok: false, error: `方法不对：${req.method} /chat（只支持 POST）` });
					return;
				}
				let payload;
				try {
					payload = JSON.parse(await readBody(req));
				} catch {
					sendJson(400, { ok: false, error: '请求体不是合法 JSON（期望 {"message": "..."}）' });
					return;
				}
				const message = typeof payload?.message === 'string' ? payload.message.trim() : '';
				if (!message) {
					sendJson(400, { ok: false, error: '缺 message（或不是非空字符串）' });
					return;
				}
				const result = await chat(message);
				sendJson(200, { ok: true, ...result });
				return;
			}

			if (url.pathname === '/chat/structured') {
				if (req.method !== 'POST') {
					sendJson(405, {
						ok: false,
						error: `方法不对：${req.method} /chat/structured（只支持 POST）`,
						code: ERROR_CODES.bad_request,
					});
					return;
				}
				if (!structured) {
					sendJson(503, {
						ok: false,
						error: '本服务没有开启结构化输出能力。',
						code: ERROR_CODES.llm_unavailable,
					});
					return;
				}

				let payload;
				try {
					payload = JSON.parse(await readBody(req));
				} catch {
					sendJson(400, {
						ok: false,
						error: '请求体不是合法 JSON（期望 {"message": "...", "schema": "tasks"}）',
						code: ERROR_CODES.bad_request,
					});
					return;
				}

				const message = typeof payload?.message === 'string' ? payload.message.trim() : '';
				if (!message) {
					sendJson(400, {
						ok: false,
						error: '缺 message（或不是非空字符串）',
						code: ERROR_CODES.bad_request,
					});
					return;
				}

				const rawSchema = payload?.schema;
				const rawSchemaIsBlankString = typeof rawSchema === 'string' && rawSchema.trim() === '';
				if (rawSchemaIsBlankString || (typeof rawSchema !== 'string' && !isPlainObject(rawSchema))) {
					sendJson(400, {
						ok: false,
						error: '缺 schema（或类型不对）⇒ 传 schema id 字符串或一个内联 JSON Schema 对象',
						code: ERROR_CODES.bad_request,
					});
					return;
				}

				/** 最终要用的 schema。 */
				let schema;
				if (typeof rawSchema === 'string') {
					schema = getSchema(rawSchema);
					if (!schema) {
						sendJson(404, {
							ok: false,
							error: `没有登记的 schema：「${rawSchema}」`,
							code: ERROR_CODES.schema_not_found,
						});
						return;
					}
				} else {
					if (!isUsableSchema(rawSchema)) {
						sendJson(400, {
							ok: false,
							error: '内联 schema 不合法（至少要有一个认识的 type）',
							code: ERROR_CODES.bad_request,
						});
						return;
					}
					schema = rawSchema;
				}

				try {
					const result = await structured(message, schema);
					sendJson(200, { ok: true, ...result });
				} catch (error) {
					const code = typeof error?.code === 'string' ? error.code : ERROR_CODES.llm_unavailable;
					const status = STATUS_BY_CODE[code] ?? 502;
					// ⛔ 原始报错只进日志 ⇒ 用户只看到可读中文。
					log(`✗ POST /chat/structured ⇒ [${code}] ${error?.message ?? error}`);
					sendJson(status, { ok: false, error: errorText(code), code });
				}
				return;
			}

			sendJson(404, { ok: false, error: `没有这个路由：${url.pathname}（只有 /health 与 /chat）` });
		} catch (error) {
			log(`✗ ${req.method} ${url.pathname} ⇒ ${error?.message ?? error}`);
			sendJson(502, { ok: false, error: String(error?.message ?? error) });
		}
	});
}
