// https://umijs.org/config/

import { join } from 'node:path';
import { defineConfig } from '@umijs/max';
import defaultSettings from './defaultSettings';
import proxy from './proxy';

import routes from './routes';
import { normalizePublicPath } from '../src/utils/publicPath';

const { UMI_ENV = 'dev' } = process.env;

// Compute commit hash: env vars take precedence, fall back to git at build time
const commitHash =
  process.env.COMMIT_HASH ||
  process.env.CF_PAGES_COMMIT_SHA ||
  (() => {
    try {
      return require('node:child_process')
        .execSync('git rev-parse HEAD', {
          stdio: ['ignore', 'pipe', 'ignore'],
          encoding: 'utf-8',
        })
        .trim();
    } catch {
      return '';
    }
  })();

/**
 * @name 使用公共路径
 * @description 部署时的路径，如果部署在非根目录下，需要配置这个变量
 * @doc https://umijs.org/docs/api/config#publicpath
 *
 * ⚠️ **issue #589**：以前这里**写死 `'/'`** ⇒ 产物里所有 chunk 都引用**根路径**
 *    ⇒ 部署到 nginx **子路径**（当时是 `/web2/`）下时，nginx 在根路径找不到文件
 *    ⇒ ⇒ 回退到 SPA 的 `index.html`（`text/html`）⇒ 浏览器因 **MIME** 拒绝执行
 *    ⇒ ⇒ 现在**从环境变量读**：`PUBLIC_PATH=/web2/ npm run build`
 *    ⇒ ⇒ **不传就是 `'/'`** ⇒ **根路径 / Docker 现有部署行为不变**。
 *
 * ⭐ **规范化**（`normalizePublicPath`）：`'web2'` / `'/web2'` / `'/web2/'` **都等价**
 *    ⇒ ⇒ 输出**一定以 `/` 开头、以 `/` 结尾** ⇒ 后面拼字符串不会漏斜杠。
 */
const PUBLIC_PATH: string = normalizePublicPath(process.env.PUBLIC_PATH);

/**
 * ⚠️ **要写显式类型标注**（不要直接 `export default defineConfig({...})`）：
 *
 *    直接导出时，TypeScript 推断出的类型会引用 `@umijs/bundler-webpack` 里的
 *    `IConfig` ⇒ 报错 TS2883「inferred type cannot be named」。
 *    这个错误只在**依赖目录不在仓内**时出现（比如 node_modules 用 junction
 *    指到别的目录）⇒ 但它会让那个环境的 `tsc` 直接红。
 *
 *    标注成 `ReturnType<typeof defineConfig>` ⇒ 类型不依赖外部路径 ⇒ 哪儿都能编。
 */
const config: ReturnType<typeof defineConfig> = {
  alias: {
    '@root': join(__dirname, '..'),
  },
  /**
   * @name 开启 hash 模式
   * @description 让 build 之后的产物包含 hash 后缀。通常用于增量发布和避免浏览器加载缓存。
   * @doc https://umijs.org/docs/api/config#hash
   */
  hash: true,

  publicPath: PUBLIC_PATH,

  /**
   * @name 路由 base（issue #589）
   * @description 与 `publicPath` **同一个值** ⇒ 子路径部署时路由 basename 匹配
   * @doc https://umijs.org/docs/api/config#base
   *
   * ⚠️ **为什么要跟 `publicPath` 一起**：站点在 `/web2/` 下时，
   *    路由的 basename 也得是 `/web2/` ⇒ 否则刷新 / 跳转路由会挂。
   * ⚠️ **两者必须来自同一处**（`PUBLIC_PATH`）⇒ **不许各写各的** ⇒ 免得漂移。
   */
  base: PUBLIC_PATH,

  /**
   * @name 构建产物目录
   * @description umi 的 dev 与 build 共用同一个 outputPath(见 @umijs/preset-umi 的
   * commands/dev/dev.js 与 commands/build.js,两边都是 `userConfig.outputPath || 'dist'`),
   * 于是 `npm start` 会把 utoopack 的 lazy-compilation chunk 写进 dist/,
   * 把 `npm run build` 产出的 41 个静态 HTML 和资源冲掉 —— 构建产物会被开发模式污染。
   * 这里按 NODE_ENV 分开:build 走 dist,dev 走 dist-dev。
   *
   * `max preview` 的进程跑在 NODE_ENV=development 下,靠 NODE_ENV 判断会去找 dist-dev,
   * 所以 build / preview 这一对命令统一用 UMI_OUTPUT_PATH 显式约定产物目录。
   */
  outputPath:
    process.env.UMI_OUTPUT_PATH ??
    (process.env.NODE_ENV === 'production' ? 'dist' : 'dist-dev'),

  /**
   * @name 兼容性设置
   * @description 设置 ie11 不一定完美兼容，需要检查自己使用的所有依赖
   * @doc https://umijs.org/docs/api/config#targets
   */
  // targets: {
  //   ie: 11,
  // },
  /**
   * @name 路由的配置，不在路由中引入的文件不会编译
   * @description 只支持 path，component，routes，redirect，wrappers，title 的配置
   * @doc https://umijs.org/docs/guides/routes
   */
  // umi routes: https://umijs.org/docs/routing
  routes,
  /**
   * @name 主题的配置
   * @description 虽然叫主题，但是其实只是 less 的变量设置
   * @doc antd的主题设置 https://ant.design/docs/react/customize-theme-cn
   * @doc umi 的 theme 配置 https://umijs.org/docs/api/config#theme
   */
  // theme: { '@primary-color': '#1DA57A' }
  /**
   * @name moment 的国际化配置
   * @description 如果对国际化没有要求，打开之后能减少js的包大小
   * @doc https://umijs.org/docs/api/config#ignoremomentlocale
   */
  ignoreMomentLocale: true,
  /**
   * @name 代理配置
   * @description 可以让你的本地服务器代理到你的服务器上，这样你就可以访问服务器的数据了
   * @see 要注意以下 代理只能在本地开发时使用，build 之后就无法使用了。
   * @doc 代理介绍 https://umijs.org/docs/guides/proxy
   * @doc 代理配置 https://umijs.org/docs/api/config#proxy
   */
  proxy: proxy[UMI_ENV as keyof typeof proxy],
  /**
   * @name 快速热更新配置
   * @description 一个不错的热更新组件，更新时可以保留 state
   */
  fastRefresh: true,
  /**
   * @name 路由预加载
   * @description 预加载路由资源，提升页面切换速度
   * @doc https://umijs.org/docs/api/config#routePrefetch
   */
  routePrefetch: {},
  /**
   * @name manifest 配置
   * @description 生成资源清单，配合 routePrefetch 使用
   */
  manifest: {},
  //============== 以下都是max的插件配置 ===============
  /**
   * @name 数据流插件
   * @@doc https://umijs.org/docs/max/data-flow
   */
  model: {},
  /**
   * 一个全局的初始数据流，可以用它在插件之间共享数据
   * @description 可以用来存放一些全局的数据，比如用户信息，或者一些全局的状态，全局初始状态在整个 Umi 项目的最开始创建。
   * @doc https://umijs.org/docs/max/data-flow#%E5%85%A8%E5%B1%80%E5%88%9D%E5%A7%8B%E7%8A%B6%E6%80%81
   */
  initialState: {},
  /**
   * @name layout 插件
   * @doc https://umijs.org/docs/max/layout-menu
   */
  title: 'AiAdmin',
  layout: {
    locale: true,
    ...defaultSettings,
  },
  /**
   * @name moment2dayjs 插件
   * @description 将项目中的 moment 替换为 dayjs
   * @doc https://umijs.org/docs/max/moment2dayjs
   */
  moment2dayjs: {
    preset: 'antd',
    plugins: ['duration', 'relativeTime'],
  },
  /**
   * @name 国际化插件
   * @doc https://umijs.org/docs/max/i18n
   */
  locale: {
    // 默认中文
    default: 'zh-CN',
    antd: true,
    // 不跟随浏览器语言,避免非中文环境被切到英文
    baseNavigator: false,
  },
  /**
   * @name antd 插件
   * @description 内置了 babel import 插件
   * @doc https://umijs.org/docs/max/antd#antd
   */
  antd: {
    appConfig: {},
    configProvider: {
      /**
       * 录入类控件（输入框 / 下拉 / 日期 / 数字框）的变体。
       *
       * ⚠️ **为什么是 outlined（issue #322）**：
       * `filled` 变体的背景是 `token.colorFillTertiary`（= `rgba(0,0,0,0.04)`），
       * 也就是人说的「录入框背景是灰色的」⇒ 全站的输入框/下拉/日期都是灰底。
       * `outlined` 变体没有底色（背景透明 ⇒ 跟所在卡片同色）+ 一圈浅灰边框。
       *
       * ⇒ 这是**全局**配置 ⇒ 全站录入控件一次改齐；
       * ⇒ **组件级 `variant` 优先于全局**（antd 的 `useVariants` 合并顺序），
       *   所以业务组件里不要再单独写 `variant="filled"`（那会把灰底带回来）。
       */
      variant: 'outlined',
      theme: {
        token: {
          fontFamily: 'AlibabaSans, sans-serif',
        },
      },
    },
  },
  /**
   * @name 网络请求配置
   * @description 它基于 axios 和 ahooks 的 useRequest 提供了一套统一的网络请求和错误处理方案。
   * @doc https://umijs.org/docs/max/request
   */
  request: {},
  /**
   * @name React Query 插件
   * @description 使用 react-query 管理服务端状态
   * @doc https://umijs.org/docs/max/react-query
   */
  reactQuery: {},
  /**
   * @name 权限插件
   * @description 基于 initialState 的权限插件，必须先打开 initialState
   * @doc https://umijs.org/docs/max/access
   */
  access: {},
  /**
   * @name <head> 中额外的 script
   * @description 配置 <head> 中额外的 script
   */
  headScripts: [
    // 解决首次加载时白屏的问题
    /*
     * ⚠️ **issue #589**：以前这里用 Node 的 `path.join` 拼
     *    ⇒ 在 **Windows** 上拼出 `\scripts\loading.js`
     *    ⇒ 产物 `index.html` 里实测是 `<script async src="\scripts\loading.js">`
     *    ⇒ ⇒ **反斜杠路径本身就是错的**（浏览器按 URL 解析）。
     * ⇒ ⇒ 现在**手动拼 URL**（`PUBLIC_PATH` **一定以 `/` 结尾** ⇒ 不会漏斜杠）。
     */
    { src: `${PUBLIC_PATH}scripts/loading.js`, async: true },
  ],

  //================ pro 插件配置 =================
  plugins: ['@umijs/request-record'],

  tailwindcss: {},

  mock: {
    include: ['src/pages/**/_mock.ts'],
    exclude: ['mock/requestRecord.mock.js'],
  },
  utoopack: {
    module: {
      rules: {
        '*.md': {
          loaders: [{ loader: join(__dirname, 'md-raw-loader.cjs') }],
          as: '*.js',
        },
      },
    },
    devServer: {
      dynamicHmrChunkLists: true,
      lazyDynamicImports: true,
    },
  },
  requestRecord: {},
  exportStatic: {},
  define: {
    'process.env.CI': process.env.CI,
    'process.env.COMMIT_HASH': commitHash,
    __APP_VERSION__: require('./../package.json').version,
    __UMI_VERSION__: require('@umijs/max/package.json').version,
    __UTOO_VERSION__: require('@utoo/pack/package.json').version,
  },
};

export default config;
