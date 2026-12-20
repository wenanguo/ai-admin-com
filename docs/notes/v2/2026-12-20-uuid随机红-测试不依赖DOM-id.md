# uuid 随机红：单测定位不再依赖 DOM id（2026-12-20）

> 交接文档 —— **让下一棒（可能是另一个会话的 agent）接得上**。

## 目标

- **关联**：issue #453 · PR **#456**（已合并 · squash · 合并提交 `12180a9`）
- **一句话**：pro-components 3.1.15-9 把 `nanoid()` 当作 antd `<Form name>` ⇒ 字段 DOM id 变成 `<uuid>_xxx` ⇒ **单测里凡是「按 id 拼 CSS」的定位都绑在了一个每次渲染都变的 uuid 上** ⇒ 本单把这类定位全改成**按 label / role**，并钉死真正随机红的那处竞态。

## 状态

**已合并** ✅ —— 4 个文件连跑 20 次全绿 ⇒ PR **#456** 已合并（squash · 合并提交 `12180a9`）· issue **#453** 已关闭。

## 已完成

| 提交 | 做了什么 |
| ---- | -------- |
| `12180a9`（已合进 main） | 4 个测试文件去掉 DOM id 依赖（4 处真改）+ 钉死三列布局竞态 + 本 note 与 `INDEX.md` 那一行 |

**下一步（具体到文件与命令）**：无（本单已合并进 `main`：PR **#456** · squash 提交 `12180a9`）⇒ 合并后回归跑一遍 `cd frontend && npm test`。

## 根因（PM 已定位到源码级，本单复核过）

- `pro-components 3.1.15-9` 的 `es/form/BaseForm/BaseForm.js:190` 是 `const curFormKey = useRef(nanoid())`
  （`nanoid` = `crypto.randomUUID()`），而 `:458` 把它当成了 antd `<Form name>` ⇒
- antd 用 form 的 `name` 派生字段 DOM id（`antd/es/form/util.js:12` 的 `getFieldId`）⇒ DOM id 形如 **`<uuid>_user_id`**；
- `3.1.14-7` 只把它当请求缓存 key（`formKey`）⇒ **旧版没有这个坑** ⇒ ⇒ **#441 升依赖后才暴露**。

## ⚠️ 实测修正（重要：与开单时的推断不一样）

开单时推断「uuid 首字符是数字 ⇒ `#<uuid>_user_id` 是非法 CSS 标识符 ⇒ vitest 抛
`is not a valid selector` ⇒ 62.5% 概率必红」。**在 lock 里的依赖组合下（vitest 5.0.5 + pro-components 3.1.15-9）
实测不是这样**：

- vitest 5 的选择器引擎在**生成**定位符时对 id 走 `locators-*.js` 的 `Ln(e)`：
  `/^[a-z][\w\-]+$/i.test(e) ? '#'+e : '[id="'+M(e)+'"]'`
  ⇒ **首字符是数字时它会退到 `[id="…"]` 那一支**（`M()` 会把首字符数字转义成 `\31 `）
  ⇒ **生成出来的永远是合法选择器** ⇒ 实测（探针：`page.elementLocator(带数字开头的 id 的元素)` 与
  `userEvent.fill(元素)`）**不抛** `is not a valid selector`。
- ⇒ 所以「62.5% 随机红」这个数字**在当前依赖下复现不出来**；本单在 40 次并跑里抓到的**唯一**随机红是
  **`TaskModalForm.test.tsx` 的「三个字段在同一行、三个等宽的列」**（见下）。

⇒ ⇒ **但「测试不依赖 DOM id」这条口径仍然照做**（issue 的硬判据）—— 因为「按 id 拼 CSS」本来就是**绑在库的
实现细节（每次渲染都变的 uuid）上**：换 vitest 版本 / 换 provider / 换 antd 版本都可能再炸 ⇒ 依赖它就是埋雷。
⇒ ⇒ 顺带把真正随机红的那处竞态也钉死了（否则「20 次连跑全绿」这条判据过不了）。

## 改动对照表（4 个文件 · PM 点名的 7 处）

| 文件 | 处 | PM 点的行（**旧版本文件**的行号） | 现在的写法 | 本单改了什么 |
| ---- | -- | ------------------------------- | ---------- | ------------ |
| `components/pm/task/TaskModalForm.test.tsx` | 2 | `:145` combobox input · `:164` 下拉选项 | `:145` 已是**注释**（说明别按 id 定位）· 下拉选项走 **DOM 层 click** | ✅ **只补了 1 处**：`:896` 的 `userEvent.fill(元素, '20')` → `page.getByLabelText('预估工时').fill('20')`（+ 断言 label 命中的就是那个 input）· 另**加**了 `waitForThreeSelects()`（见下） |
| `pages/module_pm/project/MembersTab.test.tsx` | 2 | `:133` · `:454` combobox input | 已是 `page.getByLabelText('用户')`（**locator**，不是元素）⇒ `userEvent.type(locator)` 走 `serialize()` ⇒ 不碰 id | ✅ **无需再改**（#441 的 PR #449 已改） |
| `pages/module_system/user/ModalForm.test.tsx` | 1 | `:97` 树选择器 input | 已是 `page.getByRole('combobox')`（= `internal:role=combobox`） | ✅ **无需再改**（#441 的 PR #449 已改） |
| `components/pm/project/ProjectTransitionModal.test.tsx` | 2 | `:105` combobox input · `:127` 下拉选项 | — | ✅ **改了 3 处**：① `page.elementLocator(input).click()` → `page.getByRole('combobox').click()`（+ 断言命中的就是「目标状态」那个 input）② `page.elementLocator(候选项).click()` → **DOM 层 `option.click()`**（打的是当场断言过的那一个可见候选）③ `userEvent.fill(文本域元素, …)` → `page.getByLabelText('变更原因').fill(…)` |

⇒ ⇒ **净改动：2 个文件 · 4 处**（另加 1 处竞态钉死）；**功能代码零改动**。

## 顺手钉死的竞态（真正随机红的那处）

- 现象：`TaskModalForm.test.tsx` 的「三个字段在同一行、三个等宽的列」偶发红
  （`状态要与类型同一行: expected 264 to be close to 208`）⇒ 实测 40 次并跑里 1 次。
- 根因：`#441` 之后 `ProFormSelect` 要等 `request`（字典）回来才把 Select 渲染出来 ⇒
  **三个下拉回来的顺序不固定** ⇒ 谁最后回来谁就排在 `Row` 的最后 ⇒ 布局在那之前是**没定**的 ⇒
  此时量 `getBoundingClientRect()` 就会量到「状态掉到第二行」。
- 修法：加 `waitForThreeSelects()` ⇒ **等三个下拉的输入框都出现**（仍然必须出现，不是放宽断言）⇒ 再量位置。
  ⇒ 两条量位置的用例都加了（三列同行 / 负责人落到下一行）。

## 决策记录（★ 最值钱的部分）

| 决定 | 为什么 | 错了的代价 |
| ---- | ------ | ---------- |
| 定位一律走 **label / role 的 locator**，不把 DOM 元素喂给 `userEvent` / `elementLocator` | 元素一旦带 id，vitest 就会把 id 拼进 CSS 路径 ⇒ 绑死在库的 uuid 上 | 下次升 vitest / 换 provider 就可能炸（这次就是开单时担心的事） |
| `getByLabelText` **返回的是控件本身**（不是 `<label>` 元素） | vitest 的 label 引擎走 `element.labels` 关联（`locators-*.js` 的 `_n`）⇒ 命中的是 input/textarea | 若当成 label 元素去点，antd v6 的下拉（靠 pointer 事件）就打不开 |
| 下拉**候选项**用 DOM 层 `.click()`，不用 role locator | antd 会把**已关闭**的下拉留在 DOM 里 ⇒ `getByRole('option', {name})` 会命中多个（strict 违规）；DOM 层 click 打的正是**当场断言过的那一个可见候选** | 命中历史候选 ⇒ 选错值 ⇒ 断言假红 |
| ⛔ **不 mock / 不固定 `crypto.randomUUID`** | 那是掩盖不是修（issue 硬判据） | uuid 被钉死 ⇒ 掩盖了「定位依赖 id」这件事 |
| 断言**一条不删**，只把「按 id 定位」换成「按 label/role 定位」，并**加**当场断言（label 命中的就是那个元素） | 换定位不能换弱断言 | 定位歪了会默默点错元素 ⇒ 假通过 |

## 怎么验

```bash
cd frontend
npm ci                       # lock 里是 pro-components 3.1.15-9（⚠️ 主 checkout 的 node_modules 是旧的 3.1.14-7，拷来复现不出）
export PLAYWRIGHT_BROWSERS_PATH=D:/pw-browsers

# 4 个文件连跑 20 次（判据：全绿）
for i in $(seq 1 20); do
  npx vitest run \
    src/components/pm/project/ProjectTransitionModal.test.tsx \
    src/components/pm/task/TaskModalForm.test.tsx \
    src/pages/module_pm/project/MembersTab.test.tsx \
    src/pages/module_system/user/ModalForm.test.tsx
done

# 证明「不再依赖 DOM id」
grep -rn "elementLocator\|userEvent\.\(fill\|type\|click\)(" src --include=*.test.tsx
```

⇒ 实测：**20 次全绿**（每次 `Test Files 4 passed (4) / Tests 42 passed (42)`）。

## 坑与提醒

- ⛔ **主 checkout 的 `frontend/node_modules` 是旧版（3.1.14-7）** ⇒ 别拷来用（复现不出、也验不了修复）。
- ⚠️ **vitest-browser 的 `page.viewport()` 是「整个浏览器窗口」的大小** ⇒ 多个测试文件**并跑**时互相影响 ⇒
  断言「三个字段在同一行」这类**量位置**的用例尤其敏感 ⇒ 本单用「等下拉都渲染出来」消除竞态。
- ⚠️ `page.getByRole('combobox')` 在**弹窗里**要确认**只有一个** combobox（否则 strict 违规）⇒ 本单当场断言了
  「role 命中的就是那个 input」。
- 📌 **别再把元素喂给 `userEvent.*`**：它内部会 `convertToLocator(element)` ⇒ 按 id 拼 CSS ⇒ 又是 uuid 依赖。
- 📌 `page.getByLabelText(...)` 命中的是**控件**（`element.labels` 关联）⇒ 可以直接 `.fill()` / `.click()`。
