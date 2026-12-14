export interface ApiResponse<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

const RETRYABLE_STATUSES = new Set([502, 503, 504]);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function apiFetchJson<T = Record<string, unknown>>(
  url: string,
  init?: RequestInit,
  retries = 1
): Promise<ApiResponse<T>> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'Your browser appears to be offline. Please check your internet connection.',
    };
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        credentials: 'same-origin',
        ...init,
      });

      if (RETRYABLE_STATUSES.has(res.status) && attempt < retries) {
        await delay(800);
        continue;
      }

      const rawText = await res.text();
      let parsed: T | null = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText) as T;
        } catch {
          parsed = null;
        }
      }

      if (!res.ok) {
        const serverErr =
          parsed && typeof parsed === 'object' && 'error' in parsed
            ? String((parsed as Record<string, unknown>).error)
            : res.status === 403 || res.status === 401
              ? `Blocked before reaching the app server (HTTP ${res.status}). Your browser or school profile may be blocking preview iframe cookies—try allowing third-party cookies or opening the app directly in a new tab.`
              : res.status >= 500
                ? `The app server is waking up or unavailable (HTTP ${res.status}). Please retry in a moment.`
                : `Request failed with HTTP ${res.status}.`;
        return {
          ok: false,
          status: res.status,
          data: parsed,
          error: serverErr,
        };
      }

      if (parsed === null && rawText) {
        return {
          ok: false,
          status: res.status,
          data: null,
          error:
            'The preview server returned a non-JSON page (the backend may still be starting or your preview session expired). Refresh the page and try again.',
        };
      }

      return {
        ok: true,
        status: res.status,
        data: parsed,
        error: null,
      };
    } catch {
      if (attempt < retries) {
        await delay(800);
        continue;
      }
      return {
        ok: false,
        status: 0,
        data: null,
        error:
          'Could not reach the backend server (the preview container may have just woken up or restarted). Please refresh or retry in a moment.',
      };
    }
  }

  return {
    ok: false,
    status: 0,
    data: null,
    error: 'Request could not be completed. Please try again.',
  };
}
