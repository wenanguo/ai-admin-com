/**
 * JSON Schema 子集校验器（issue #521）—— **自研**（运行时零依赖）。
 *
 * ## 支持的子集
 *
 * `type`（`string` / `number` / `integer` / `boolean` / `object` / `array` / `null`）·
 * `required` · `properties` · `additionalProperties: false` · `items` · `enum` ·
 * `minimum` / `maximum` · `nullable`。
 *
 * ## 为什么自研
 *
 * - ⛔ 运行时**不许**引入新依赖（`ai/` 的 `dependencies` 只有 dsh 那两个）⇒ ajv 只进 `devDependencies`；
 * - ⛔ 运行时任何文件都**不许** import ajv（守卫 `scripts/e2e/ai-structured-schema.static.cjs` 盯着）。
 *
 * ## 外部基准
 *
 * `ai/test/schemas-validate.test.mjs` 用**同一组测试向量**喂自研校验器与 ajv ⇒ 断言判定一致。
 */

/** 类型名 ⇒ 中文说法（错误文案用）。 */
const TYPE_NAMES = {
	string: 'string',
	number: 'number',
	integer: 'integer',
	boolean: 'boolean',
	object: 'object',
	array: 'array',
	null: 'null',
};

/**
 * 值的类型名（用于「实际是 X」）。
 *
 * @param {unknown} value 值。
 * @returns {string} 类型名。
 */
function typeOfValue(value) {
	if (value === null) return 'null';
	if (Array.isArray(value)) return 'array';
	if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
	if (typeof value === 'object') return 'object';
	return typeof value;
}

/**
 * 类型是否匹配（`integer` 单独处理 ⇒ 小数不算 integer）。
 *
 * @param {unknown} value 值。
 * @param {string} type 期望类型。
 * @returns {boolean} 匹配。
 */
function matchesType(value, type) {
	switch (type) {
		case 'string':
			return typeof value === 'string';
		case 'number':
			return typeof value === 'number' && Number.isFinite(value);
		case 'integer':
			return typeof value === 'number' && Number.isInteger(value);
		case 'boolean':
			return typeof value === 'boolean';
		case 'object':
			return typeof value === 'object' && value !== null && !Array.isArray(value);
		case 'array':
			return Array.isArray(value);
		case 'null':
			return value === null;
		default:
			// 未知类型名 ⇒ 不匹配（宁可拦住）。
			return false;
	}
}

/**
 * 递归校验。
 *
 * @param {unknown} value 值。
 * @param {object} schema schema。
 * @param {string} path 字段路径（错误文案用）。
 * @param {string[]} errors 收集到的错误。
 */
function validateValue(value, schema, path, errors) {
	if (!schema || typeof schema !== 'object') {
		return;
	}

	// `nullable: true` ⇒ null 直接放行。
	if (value === null && schema.nullable === true) {
		return;
	}

	if (typeof schema.type === 'string') {
		if (!matchesType(value, schema.type)) {
			errors.push(
				`${path || '(根)'} 期望 ${schema.type}，实际是 ${typeOfValue(value)}`,
			);
			return;
		}
	}

	if (Array.isArray(schema.enum)) {
		const hit = schema.enum.some((item) => item === value);
		if (!hit) {
			const options = schema.enum.map((item) => JSON.stringify(item)).join(' / ');
			errors.push(
				`${path || '(根)'} 不在可选值里（实际值：${JSON.stringify(value)}，可选：${options}）`,
			);
		}
	}

	if (typeof value === 'number') {
		if (typeof schema.minimum === 'number' && value < schema.minimum) {
			errors.push(`${path || '(根)'} 期望不小于 ${schema.minimum}，实际是 ${value}`);
		}
		if (typeof schema.maximum === 'number' && value > schema.maximum) {
			errors.push(`${path || '(根)'} 期望不大于 ${schema.maximum}，实际是 ${value}`);
		}
	}

	if (Array.isArray(value)) {
		if (schema.items && typeof schema.items === 'object') {
			value.forEach((item, index) => {
				validateValue(item, schema.items, `${path}[${index}]`, errors);
			});
		}
		return;
	}

	if (typeof value === 'object' && value !== null) {
		const properties = schema.properties ?? {};
		if (Array.isArray(schema.required)) {
			for (const key of schema.required) {
				if (!Object.hasOwn(value, key)) {
					errors.push(`${path ? `${path}.` : ''}${key} 缺了（这个字段是必填的）`);
				}
			}
		}
		for (const [key, item] of Object.entries(value)) {
			const childPath = path ? `${path}.${key}` : key;
			const childSchema = properties[key];
			if (childSchema) {
				validateValue(item, childSchema, childPath, errors);
			} else if (schema.additionalProperties === false) {
				errors.push(`${childPath} 多了字段（这个对象不许有额外字段）`);
			}
		}
	}
}

/**
 * 拿一个 schema 校验一个值。
 *
 * @param {unknown} value 待校验的值。
 * @param {object} schema JSON Schema（子集）。
 * @returns {{ok: boolean, errors: string[]}} 结果（`ok=false` 时 `errors` 至少一条）。
 */
export function validateAgainstSchema(value, schema) {
	const errors = [];
	validateValue(value, schema, '', errors);
	return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
}
