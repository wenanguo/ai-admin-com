import type { ApiResponse } from './types';

/** 后端成功业务码:RET.OK = 0,RET.SUCCESS = 200 */
const SUCCESS_CODES = [0, 200];

/** 后端未授权业务码:RET.UNAUTHORIZED = 401,认证失败 = 10401 */
const UNAUTHORIZED_CODES = [401, 10401];

export function isApiResponse(value: unknown): value is ApiResponse {
  return (
    !!value &&
    typeof value === 'object' &&
    'code' in value &&
    typeof (value as { code?: unknown }).code === 'number'
  );
}

export function isSuccess(value: unknown): boolean {
  if (!isApiResponse(value)) return false;
  return SUCCESS_CODES.includes(value.code);
}

export function isUnauthorized(value: unknown): boolean {
  if (!isApiResponse(value)) return false;
  return UNAUTHORIZED_CODES.includes(value.code);
}

export type BizError = Error & {
  name: 'BizError';
  info: { code: number; msg: string; data: unknown };
};

export function createBizError(res: ApiResponse): BizError {
  const msg = res.msg || '请求失败';
  const error = new Error(msg) as BizError;
  error.name = 'BizError';
  error.info = { code: res.code, msg, data: res.data };
  return error;
}

/**
 * 从异常里取出**可读**的错误文案。
 *
 * 请求层（`requestErrorConfig`）已经把业务错误转成 `BizError`
 * ⇒ 后端给的那句人话在 `error.info.msg` 里。
 * ⇒ 页面要在**自己那块地方**（弹窗内的提示条、表格上方的提示条）
 * 再显示一次时，就用这个函数取文案 —— 不要自己写 `error.message`
 * （axios 的 message 是 "Request failed with status code 500"，不是人话）。
 *
 * @param error 捕获到的异常
 * @param fallback 连 `message` 都没有时的兜底文案
 */
export function readableErrorMessage(
  error: unknown,
  fallback = '请求失败，请稍后重试',
): string {
  if (error && typeof error === 'object') {
    const candidate = error as { info?: { msg?: string }; message?: string };
    if (candidate.info?.msg) return candidate.info.msg;
    if (candidate.message) return candidate.message;
  }
  return fallback;
}
