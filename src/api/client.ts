import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { config } from '../config';
import {
  API_ERROR_CODES,
  AUTH,
  AUTHORIZATION_HEADER,
  CLIENT_MARKER_HEADER,
  CLIENT_MARKER_VALUE,
  PUBLIC_FRONTEND_TOKEN,
} from '../constants/api';
import type { AuthSessionDto } from '../types';
import { trimFormData, trimRequestData } from '../lib/trimRequestData';

declare module 'axios' {
  export interface AxiosRequestConfig {
    /**
     * When true, the Authorization header is not attached. Used by the auth endpoints
     * (`register`, `login`, `refresh`, `logout`, ...) that require no bearer token.
     */
    skipAuthHeader?: boolean;
    /**
     * Set by the request interceptor: true when the request carried the public frontend
     * token because no user access token was in memory. A 401 on such a request is
     * anonymous and must not trigger a refresh attempt.
     */
    _usedPublicToken?: boolean;
    /** Token generation used by this request, for avoiding refresh after another tab already rotated it. */
    _authTokenVersion?: number;
  }
}

// Memory-only access token; the refresh token lives in an HttpOnly cookie owned by the browser.
let accessToken: string | null = null;

// A definitive refresh refusal is latched so later 401s do not create a retry loop.
let refreshRefused = false;
let tokenVersion = 0;

export const authToken = {
  set: (token: string | null): void => {
    accessToken = token;
    tokenVersion += 1;
    if (token) {
      refreshRefused = false;
    }
  },
};

export const apiClient: AxiosInstance = axios.create({
  baseURL:
    typeof window === 'undefined' && process.env.NODE_ENV === 'production'
      ? config.siteUrl
      : config.apiBaseUrl,
  withCredentials: true,
});

apiClient.interceptors.request.use((requestConfig: InternalAxiosRequestConfig) => {
  if (requestConfig.data instanceof FormData) {
    requestConfig.data = trimFormData(requestConfig.data);
  } else if (requestConfig.data !== undefined) {
    requestConfig.data = trimRequestData(requestConfig.data);
  }

  requestConfig.headers.set(CLIENT_MARKER_HEADER, CLIENT_MARKER_VALUE);

  if (!requestConfig.skipAuthHeader) {
    if (accessToken) {
      requestConfig.headers.set(AUTHORIZATION_HEADER, `Bearer ${accessToken}`);
      requestConfig._usedPublicToken = false;
      requestConfig._authTokenVersion = tokenVersion;
    } else {
      requestConfig.headers.set(AUTHORIZATION_HEADER, `Bearer ${PUBLIC_FRONTEND_TOKEN}`);
      requestConfig._usedPublicToken = true;
    }
  }

  return requestConfig;
});

const REFRESH_LOCK_NAME = 'hacktrip-auth-refresh';
const REFRESH_CHANNEL_NAME = 'hacktrip-auth-refresh';

const refreshChannel =
  typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel(REFRESH_CHANNEL_NAME)
    : null;

refreshChannel?.addEventListener('message', (event: MessageEvent<unknown>) => {
  const message = event.data;
  if (
    typeof message === 'object' &&
    message !== null &&
    'type' in message &&
    message.type === 'token-refreshed' &&
    'token' in message &&
    typeof message.token === 'string'
  ) {
    authToken.set(message.token);
  } else if (
    typeof message === 'object' &&
    message !== null &&
    'type' in message &&
    message.type === 'refresh-rejected'
  ) {
    refreshRefused = true;
    authToken.set(null);
  }
});

export type RefreshResult =
  | { status: 'ok'; token: string }
  | { status: 'accountError' }
  | { status: 'rejected' }
  | { status: 'transient' };

const ACCOUNT_STATUS_CODES = [
  API_ERROR_CODES.EMAIL_NOT_VERIFIED,
  API_ERROR_CODES.ACCOUNT_SUSPENDED,
  API_ERROR_CODES.ACCOUNT_DEACTIVATED,
] as const;

export function isAccountStatusError(code?: string): boolean {
  return code !== undefined && (ACCOUNT_STATUS_CODES as readonly string[]).includes(code);
}

let refreshPromise: Promise<RefreshResult> | null = null;

// The refresh call lives here rather than in `src/api/auth` because the 401 interceptor owns
// this single-flight flow; importing `api/auth` (which imports this client) would be circular.
function refreshSession(): Promise<RefreshResult> {
  return apiClient
    .post<AuthSessionDto>(`${AUTH}/refresh`, undefined, { skipAuthHeader: true })
    .then((response) => {
      const token = response.data.accessToken;
      authToken.set(token);
      refreshChannel?.postMessage({ type: 'token-refreshed', token });
      return { status: 'ok' as const, token };
    })
    .catch((error) => {
      const apiError = normalizeApiError(error);
      if (
        axios.isAxiosError(error) &&
        (error.response?.status === 429 || /too many requests|rate.?limit/i.test(apiError.message))
      ) {
        // The refresh cookie may still be valid. A temporary limit is not a logout signal.
        return { status: 'transient' as const };
      }
      if (isAccountStatusError(apiError.code)) {
        authToken.set(null);
        return { status: 'accountError' as const };
      }
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        if (status === 401 || status === 403) {
          refreshRefused = true;
          authToken.set(null);
          refreshChannel?.postMessage({ type: 'refresh-rejected' });
          return { status: 'rejected' as const };
        }
      }
      return { status: 'transient' as const };
    });
}

export function restoreSession(expectedTokenVersion?: number): Promise<RefreshResult> {
  if (refreshRefused) {
    return Promise.resolve({ status: 'rejected' });
  }

  if (expectedTokenVersion === undefined && accessToken) {
    return Promise.resolve({ status: 'ok', token: accessToken });
  }

  if (refreshPromise) {
    return refreshPromise;
  }

  const tokenVersionAtRequest = expectedTokenVersion ?? tokenVersion;
  if (accessToken && tokenVersion > tokenVersionAtRequest) {
    return Promise.resolve({ status: 'ok', token: accessToken });
  }
  const coordinatedRefresh = async (): Promise<RefreshResult> => {
    if (typeof navigator !== 'undefined' && navigator.locks) {
      return navigator.locks.request<RefreshResult>(
        REFRESH_LOCK_NAME,
        { mode: 'exclusive' },
        async () => {
          if (refreshRefused) {
            return { status: 'rejected' };
          }

          // Another tab may have refreshed while this tab was waiting for the shared lock.
          if (tokenVersion > tokenVersionAtRequest && accessToken) {
            return { status: 'ok', token: accessToken };
          }

          return refreshSession();
        },
      );
    }

    return refreshSession();
  };

  refreshPromise = coordinatedRefresh().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as
      | (InternalAxiosRequestConfig & {
          _retry?: boolean;
          _usedPublicToken?: boolean;
          _authTokenVersion?: number;
        })
      | undefined;

    if (
      original &&
      !original._retry &&
      !original.skipAuthHeader &&
      !original._usedPublicToken &&
      error.response?.status === 401
    ) {
      original._retry = true;
      const result = await restoreSession(original._authTokenVersion);

      if (result.status === 'ok') {
        original.headers.set(AUTHORIZATION_HEADER, `Bearer ${result.token}`);
        return apiClient(original);
      }
      if (result.status === 'transient') {
        return Promise.reject(
          new ApiError(
            'Session refresh temporarily unavailable',
            'SESSION_REFRESH_TEMPORARY',
            503,
          ),
        );
      }
    }

    return Promise.reject(error);
  },
);

/** Normalized backend error, exposing the documented `error.code` where available. */
export class ApiError extends Error {
  readonly code?: string;
  readonly status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
  };
}

/**
 * Converts any thrown value into an `ApiError`, preferring the backend `error.code`
 * over message text (see API_CONTRACT.md §4).
 */
export function normalizeApiError(error: unknown): ApiError {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const body = error.response?.data as ApiErrorBody | undefined;
    const code = body?.error?.code;
    const message = body?.error?.message ?? error.message;
    return new ApiError(message, code, status);
  }

  if (error instanceof Error) {
    return new ApiError(error.message);
  }

  return new ApiError('Unknown error');
}
