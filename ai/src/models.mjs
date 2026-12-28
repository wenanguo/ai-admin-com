/**
 * 模型清单（**provider 路由里声明了哪些模型**）—— 解析 + 校验（issue #635）。
 *
 * ## 为什么需要它
 *
 * provider 路由的模型清单写在 **provider 补丁 YAML** 里（`ai/profiles/provider.patch.yml`
 * ⇒ **声明式、可评审** ⇒ 唯一出处）⇒ 而 pi-ai **只认清单里声明过的模型**
 * ⇒ 选一个没声明的模型 ⇒ pi-ai 抛 `provider "ppu" has no configured model "xxx"`
 * ⇒ 这个错**出在模型调用时**（要等几秒、且长得像「模型不回答」）⇒ 难定位。
 *
 * ⇒ 本模块做两件事：
 *
 * 1. **解析**补丁 YAML 里的 `models:` 段 ⇒ 得到已声明的模型清单；
 * 2. **校验**启动时选的 `AI_MODEL` 在不在清单里 ⇒ **不在 ⇒ 启动即失败**（可读错误 + 列出清单）。
 *
 * ## 为什么清单的唯一出处仍然是 YAML（而不是这里）
 *
 * 清单必须是**声明式**（可评审、可 diff）⇒ 留在补丁 YAML 里
 * ⇒ 本模块只**读**它（不写、不生成）⇒ **不会**出现「第二份事实源」。
 *
 * ⚠️ 本文件不含任何凭据。
 */
import { readFileSync } from 'node:fs';

/**
 * 解析 provider 补丁 YAML 里的 `models:` 段。
 *
 * 只认我们自己的补丁形状（`models:` 下面一层 `- id: …` + 缩进的键）⇒
 * **不是通用 YAML 解析器**（⛔ 运行时零依赖 ⇒ 不引 yaml 包）。
 *
 * @param {string} yamlText 补丁 YAML 文本。
 * @returns {{id: string, contextWindow?: number, maxTokens?: number}[]} 已声明的模型清单。
 */
export function parseDeclaredModels(yamlText) {
	const lines = String(yamlText ?? '').split(/\r?\n/);

	// ① 找 `models:` 这一行（⇒ 它的缩进就是「段」的边界）。
	let modelsIndent = -1;
	let modelsStart = -1;
	for (let i = 0; i < lines.length; i += 1) {
		const line = lines[i];
		if (line.trim().startsWith('#')) continue;
		if (/^\s*models:\s*$/.test(line)) {
			modelsIndent = line.length - line.trimStart().length;
			modelsStart = i + 1;
			break;
		}
	}
	if (modelsIndent < 0) {
		return [];
	}

	/** @type {{id: string, contextWindow?: number, maxTokens?: number}[]} */
	const declared = [];
	/** 当前条目（`- id: …` 之后缩进的键都归它）。 */
	let current = null;

	for (let i = modelsStart; i < lines.length; i += 1) {
		const raw = lines[i];
		const trimmed = raw.trim();
		if (trimmed === '' || trimmed.startsWith('#')) continue;

		const indent = raw.length - raw.trimStart().length;
		// 缩进回到 `models:` 那一层（或更浅）⇒ `models:` 段结束。
		if (indent <= modelsIndent) break;

		const itemMatch = /^-\s*id:\s*(.+?)\s*$/.exec(trimmed);
		if (itemMatch) {
			current = { id: itemMatch[1].replace(/^['"]|['"]$/g, '') };
			declared.push(current);
			continue;
		}

		const kvMatch = /^([A-Za-z][\w-]*):\s*(.+?)\s*$/.exec(trimmed);
		if (kvMatch && current) {
			const [, key, value] = kvMatch;
			const numeric = Number(value);
			if ((key === 'contextWindow' || key === 'maxTokens') && Number.isFinite(numeric)) {
				current[key] = numeric;
			}
		}
	}

	return declared;
}

/**
 * 读补丁文件里的模型清单。
 *
 * @param {string} patchFile 补丁文件的绝对路径。
 * @returns {{id: string, contextWindow?: number, maxTokens?: number}[]} 已声明的模型清单。
 */
export function readDeclaredModels(patchFile) {
	return parseDeclaredModels(readFileSync(patchFile, 'utf8'));
}

/**
 * 把清单排成一行给人看（`a / b / c`）。
 *
 * @param {{id: string}[]} declared 清单。
 * @returns {string} 一行 id。
 */
export function formatModelIds(declared) {
	return (declared ?? []).map((model) => model.id).join(' / ');
}

/**
 * 校验「要用的模型」在清单里 ⇒ **不在 ⇒ 抛可读错误**（启动即失败，而不是等模型调用时炸）。
 *
 * @param {{id: string}[]} declared 已声明的模型清单。
 * @param {string} model 要用的模型 id（`AI_MODEL`）。
 * @param {string} patchFile 清单的出处（补丁文件路径 ⇒ 错误里告诉人去哪儿加）。
 * @returns {void}
 */
export function assertModelDeclared(declared, model, patchFile) {
	if ((declared ?? []).some((item) => item.id === model)) {
		return;
	}
	const list = formatModelIds(declared) || '（清单是空的）';
	throw new Error(
		`AI_MODEL="${model}" 不在 provider 路由的模型清单里（清单：${list}）\n` +
			`修法：① 换 AI_MODEL=<清单里的某一个>；② 在 ${patchFile} 的 models: 里加一条（id: ${model}）`,
	);
}
