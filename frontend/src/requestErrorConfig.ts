/**
 * 请求层的统一错误处理与提示。
 *
 * 提示走 `App.useApp()` 的实例(见 `@/utils/appMessage`):
 * 静态 message API 不吃 ConfigProvider 的上下文,提示会与页面主题不一致。
 * 桥组件还没挂上时 `getMessage()` 会退回静态 API,不会崩。
 */
import type { RequestOptions } from '@@/plugin-request/request';
import type { RequestConfig } from '@umijs/max';
import { getIntl, getRequestInstance, history } from '@umijs/max';
import { createUnauthorizedError, refreshSession } from '@/auth/session';
import { clearAuth, getAccessToken } from '@/auth/token';
import { AUTH_FREE_API_PATHS } from '@/services/http';
import {
  createBizError,
  isApiResponse,
  isSuccess,
  isUnauthorized,
} from '@/services/response';
import { getMessage } from '@/utils/appMessage';

/** 重放标记:防止刷新后仍然 401 时无限递归 */
const RETRIED_FLAG = '__aiadminRetried';

/**
 * **按请求**的开关:这个请求的失败**不许**影响登录态,也**不弹**全局提示。
 *
 * ## 为什么需要它
 * 顶栏的通知铃铛（`GET /pm_project/pm/notify/feed`）与页面上的「我的统计」
 * （`GET /pm_project/pm/me/stats`）是**后台取数**:它们 401 的时候,
 * 页面上的其它东西多半也该 401 了 —— 但**由这两个请求把用户踢出登录**是错的
 * （一个角标取不到数,不该把人踢出工作台）。
 *
 * ⚠️ `skipErrorHandler` **挡不住**这条：`errorHandler` 里未授权的分支
 *    是**先于** `skipErrorHandler` 判的（登录态失效是全局问题）
 *    ⇒ 需要一个**单独的**开关。
 *
 * ## 语义
 * - 401 / 未授权信封 ⇒ **不刷新 token、不清登录态、不跳登录页**，错误原样抛给调用方；
 * - 其它错误 ⇒ 不弹全局 toast（调用方自己在组件里落空态）。
 *
 * 默认**不传** ⇒ 行为与以前完全一样。
 */
const SKIP_UNAUTHORIZED = 'skipUnauthorized';

/**
 * **按请求**的开关：这个请求**成功时也不弹**全局 toast。
 *
 * ## 为什么需要它（issue #593）
 *
 * 「创建项目 ⇒ 自动把创建人加进成员」是**一次用户操作** ⇒ ⇒ 它发**两个** POST
 * （建项目 + 加成员）⇒ ⇒ 请求层会弹**两个**成功提示 ⇒ ⇒ 用户看到两条「成功」很懵。
 * ⇒ ⇒ 给「加成员」那个请求带上这个开关 ⇒ ⇒ **只弹一条**（建项目那条）。
 *
 * ⚠️ 只挡**成功**提示；**失败**提示要调用方自己给（要写得更可读）。
 *
 * 默认**不传** ⇒ 行为与以前完全一样。
 */
const SKIP_SUCCESS_MESSAGE = 'skipSuccessMessage';

/** 这个请求是不是「不弹成功提示」的那一个 */
function skipsSuccessMessage(config: unknown): boolean {
  return Boolean(
    (config as Record<string, unknown> | undefined | null)?.[
      SKIP_SUCCESS_MESSAGE
    ],
  );
}

/** 这个请求是不是「不许影响登录态」的那一个 */
function skipsUnauthorized(config: unknown): boolean {
  return Boolean(
    (config as Record<string, unknown> | undefined | null)?.[SKIP_UNAUTHORIZED],
  );
}

function redirectToLogin() {
  const { pathname, search, hash } = window.location;

  // 已经在登录页就不再跳,避免叠加 redirect 参数
  if (pathname === '/user/login') return;

  history.replace(
    `/user/login?redirect=${encodeURIComponent(pathname + search + hash)}`,
  );
}

/**
 * 未授权的统一处理:刷新 token → 重放原请求。
 * 刷新失败则清理登录态并跳转登录页。
 */
async function handleUnauthorized(config: any): Promise<any> {
  const url = String(config?.url ?? '');

  if (config?.[RETRIED_FLAG]) throw createUnauthorizedError();
  if (url.includes('/system/auth/token/refresh'))
    throw createUnauthorizedError();

  // 刷新失败的两类结局在 doRefresh 里就分好了:
  //   服务端明确拒绝 → UnauthorizedError(errorHandler 会清登录态 + 跳登录页)
  //   纯网络故障     → 原样抛出,不登出
  const token = await refreshSession();

  return getRequestInstance().request({
    ...config,
    [RETRIED_FLAG]: true,
    headers: {
      ...(config?.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
  });
}

export const errorConfig: RequestConfig = {
  errorConfig: {
    /**
     * 错误接收及处理。
     *
     * 注意:业务码判定放在 responseInterceptors 的 fulfilled 分支,
     * 因为后端存在 success=true 但 code 是错误值(如 SuccessResponse(code=400))的响应,
     * umi 内置的 errorThrower 只在 success === false 时触发,会漏判。
     */
    errorHandler: (error: any, opts: any) => {
      // ⚠️ **未授权不受 `skipErrorHandler` 影响**：
      //    登录态失效是**全局**问题（用户在这个系统里什么都不该做）⇒
      //    必须清登录态 + 跳登录页。
      //    而 AI 服务的请求也设了 `skipErrorHandler: true`（不想在每个页面上
      //    弹一次全局提示）—— 若连这条也跳过，token 过期后用户就**卡在
      //    一个登不进去也退不出来的界面**里。
      //
      // ⚠️ 但 `skipUnauthorized`（按请求的开关）是**另一回事**：
      //    调用方明确说了「这个请求的失败不许影响登录态」
      //    （顶栏铃铛 / 我的统计这种后台取数）⇒ 静默失败，错误抛给调用方。
      if (opts?.skipUnauthorized) {
        return;
      }

      if (error?.name === 'UnauthorizedError') {
        clearAuth();
        redirectToLogin();
        return;
      }

      // 其余错误：AI 服务不可达之类**不弹全局提示**（侧栏自己会说）
      if (opts?.skipErrorHandler) throw error;

      // 业务错误
      if (error?.name === 'BizError') {
        const info = error.info;
        if (info?.code === 403) {
          getMessage().error('无权限访问');
          return;
        }
        getMessage().error(info?.msg || '请求失败');
        return;
      }

      // axios 错误:可能有业务信封(后端业务错误常返回 HTTP 500)
      if (error?.response) {
        const body = error.response.data;
        if (isApiResponse(body)) {
          getMessage().error(body.msg || '请求失败');
          return;
        }
        getMessage().error(`服务异常 (${error.response.status})`);
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        getMessage().error(
          getIntl().formatMessage({
            id: 'app.request.offline',
            defaultMessage: '网络不可用，请检查连接后重试。',
          }),
        );
        return;
      }

      getMessage().error('网络连接异常，请稍后重试');
    },
  },

  // 请求拦截器:注入 Bearer token
  requestInterceptors: [
    (config: RequestOptions) => {
      const url = String(config.url ?? '');

      if (!AUTH_FREE_API_PATHS.some((path) => url.includes(path))) {
        const token = getAccessToken();
        if (token) {
          config.headers = {
            ...(config.headers as Record<string, unknown> | undefined),
            Authorization: `Bearer ${token}`,
          } as RequestOptions['headers'];
        }
      }

      return config;
    },
  ],

  // 响应拦截器:业务码校验 + 401 静默刷新重放
  //
  // 注意:必须写成 tuple 形式 [onFulfilled, onRejected]。
  // umi 的注册逻辑是 `interceptor instanceof Array ? use(interceptor[0], interceptor[1]) : use(interceptor)`,
  // 写成两个平级函数的话,第二个函数会被注册成 **fulfilled** 钩子 ——
  // 成功响应也会被它抛掉,而真正的 HTTP 错误反而永远走不到它。
  responseInterceptors: [
    [
      async (response: any) => {
        const body = response?.data;

        if (isApiResponse(body) && !isSuccess(body)) {
          if (isUnauthorized(body)) {
            // ⚠️ 「不许影响登录态」的请求 ⇒ 不刷新 token、不登出，
            //    只把错误抛给调用方（它自己落空态）
            if (skipsUnauthorized(response.config)) {
              throw createUnauthorizedError();
            }
            return handleUnauthorized(response.config);
          }
          throw createBizError(body);
        }

        // 成功提示:非 GET 且不是登录/登出/刷新这类机制性接口
        // ⚠️ **issue #593**：有些流程是「一次用户操作 ⇒ 两个 POST」
        //    ⇒ ⇒ 调用方可以给第二个请求带上 `skipSuccessMessage`
        //    ⇒ ⇒ 只弹**一条**成功提示（别让用户看到两条「成功」）。
        const method = String(response?.config?.method ?? 'GET').toUpperCase();
        const url = String(response?.config?.url ?? '');
        if (
          !skipsSuccessMessage(response?.config) &&
          isApiResponse(body) &&
          body.msg &&
          method !== 'GET' &&
          !url.includes('login') &&
          !url.includes('logout') &&
          !url.includes('token/refresh')
        ) {
          getMessage().success(body.msg);
        }

        return response;
      },
      async (error: any) => {
        // 未授权判定与 HTTP 状态码无关:后端可能用 500 携带 401/10401 业务码
        if (
          error?.response?.status === 401 ||
          isUnauthorized(error?.response?.data)
        ) {
          // ⚠️ 「不许影响登录态」的请求 ⇒ 不刷新 token、不登出，
          //    只把错误抛给调用方（它自己落空态）
          if (skipsUnauthorized(error.config)) {
            throw createUnauthorizedError();
          }
          return handleUnauthorized(error.config);
        }

        // 后端的业务异常走 HTTP 500 + 信封,axios 会 reject 成原始错误。
        // 这里统一转成 BizError,调用方只需要认一种错误形态(error.info.msg)。
        const body = error?.response?.data;
        if (isApiResponse(body) && !isSuccess(body)) {
          throw createBizError(body);
        }

        throw error;
      },
    ],
  ],
};
