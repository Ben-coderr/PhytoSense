import { Platform, NativeModules } from 'react-native';
import Constants from 'expo-constants';

/**
 * The deployed API. Baked in at build time so an installed app knows where to
 * go without any configuration on the device.
 */
export const PRODUCTION_API_URL = 'https://phyto-sense-rose.vercel.app';

/**
 * Resolves the API base URL.
 *
 * The order matters, and getting it wrong is not a visible failure: it is an
 * app that installs, opens, and quietly cannot reach anything. That is exactly
 * what shipped in v2.1.0. The old implementation tried Metro's host first and
 * fell through to `http://10.0.2.2:8000` on Android -- the *emulator's*
 * loopback to its host machine, which on a real phone is nothing at all. Every
 * online feature in that build was dead on arrival.
 *
 * So: an explicit override wins, then the URL baked into the build, and the
 * dev-server discovery is confined to `__DEV__` where it belongs. A release
 * build can no longer reach a localhost branch, because it cannot see one.
 */
export function getApiBaseUrl(): string {
  const strip = (u: string) => u.replace(/\/+$/, '');

  // 1. Explicit override, for pointing a build at a different backend.
  if (process.env.EXPO_PUBLIC_API_URL) {
    return strip(process.env.EXPO_PUBLIC_API_URL);
  }

  // 2. Development only: talk to the uvicorn running on the machine serving
  //    Metro. Guarded by __DEV__ so none of it can survive into a release.
  if (__DEV__) {
    try {
      const hostUri =
        Constants.expoConfig?.hostUri ||
        (Constants as any).manifest2?.extra?.expoGo?.debuggerHost ||
        (Constants as any).manifest?.debuggerHost ||
        '';
      const host = hostUri.split(':')[0];
      if (host && host !== 'localhost' && host !== '127.0.0.1') {
        return `http://${host}:8000`;
      }
    } catch {
      /* Constants unavailable; fall through */
    }

    try {
      const scriptURL = NativeModules.SourceCode?.scriptURL;
      const match = scriptURL?.match(/https?:\/\/([^:/]+)/);
      if (match?.[1] && match[1] !== 'localhost' && match[1] !== '127.0.0.1') {
        return `http://${match[1]}:8000`;
      }
    } catch {
      /* SourceCode unavailable; fall through */
    }

    // 10.0.2.2 is how the Android emulator reaches its host. Useful here,
    // meaningless on a real device -- hence __DEV__ only.
    return Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000';
  }

  // 3. Release: the URL compiled into the build. HTTPS, so Android 9+'s
  //    cleartext block is satisfied by being correct rather than by opting out
  //    of it in the manifest.
  const configured = (Constants.expoConfig?.extra as any)?.apiUrl;
  return strip(typeof configured === 'string' && configured ? configured : PRODUCTION_API_URL);
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
}

/**
 * Checks whether an error is caused by network unreachability, timeout, or cancellation.
 */
export function isNetworkError(err: any): boolean {
  if (!err) return false;
  const msg = (err.message || String(err)).toLowerCase();
  return (
    err.name === 'AbortError' ||
    msg.includes('fetchrequestcanceledexception') ||
    msg.includes('canceled') ||
    msg.includes('cancelled') ||
    msg.includes('network request failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('failed to connect') ||
    msg.includes('connection refused') ||
    msg.includes('unreachable') ||
    msg.includes('could not connect') ||
    msg.includes('socket') ||
    // Android's DNS failures, which is what being offline actually looks
    // like on a phone. Without these the screen printed the raw Java
    // exception -- "fetch failed: java.net.UnknownHostException: Unable to
    // resolve host ..." -- at a reader who only needed to know they were
    // offline.
    msg.includes('unknownhostexception') ||
    msg.includes('unable to resolve host') ||
    msg.includes('no address associated') ||
    msg.includes('fetch failed') ||
    msg.includes('network is unreachable') ||
    msg.includes('econnreset') ||
    msg.includes('enotfound')
  );
}

/**
 * Error carrying enough context for the UI to tell three cases apart:
 * the device is offline, the feature is unconfigured on the server, or the
 * request itself was wrong. Previously all three collapsed into one string,
 * and a structured `detail` object stringified to "[object Object]".
 */
export class ApiError extends Error {
  status: number;
  offline: boolean;
  requiresApiKey: boolean;
  code?: string;

  constructor(
    message: string,
    opts: { status?: number; offline?: boolean; requiresApiKey?: boolean; code?: string } = {}
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status ?? 0;
    this.offline = opts.offline ?? false;
    this.requiresApiKey = opts.requiresApiKey ?? false;
    this.code = opts.code;
  }
}

/**
 * How long an endpoint is allowed to take before we call it a network failure.
 *
 * 6s suits a catalogue lookup and is far too short for anything that waits on
 * a model or an image service: a research call takes 3-7s on a warm instance
 * and longer when Gemini is slow enough to fail over to Groq. Aborting at 6s
 * reports that as "you appear to be offline", which is both wrong and exactly
 * the kind of false negative that makes a working feature look broken.
 *
 * Defaulting per endpoint rather than per call site means no screen has to
 * remember, and a new caller gets the right value for free.
 */
const SLOW_ENDPOINTS: Array<[RegExp, number]> = [
  [/\/v1\/research/, 45000],   // two providers, each with its own timeout
  [/\/v1\/identify/, 30000],   // image upload + Pl@ntNet
  [/\/predict$/, 30000],       // model call
];

function defaultTimeoutFor(endpoint: string): number {
  for (const [pattern, ms] of SLOW_ENDPOINTS) {
    if (pattern.test(endpoint)) return ms;
  }
  return 12000;
}

export async function apiFetch<T = any>(endpoint: string, options: ApiFetchOptions = {}): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
  const timeoutMs = options.timeoutMs || defaultTimeoutFor(endpoint);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      let detail: any = errText || `HTTP ${response.status}`;
      try {
        detail = JSON.parse(errText).detail ?? detail;
      } catch {
        /* body was not JSON */
      }

      // The API returns `detail` as an object for states the UI must
      // distinguish, such as "no API key configured".
      if (detail && typeof detail === 'object') {
        throw new ApiError(detail.message || `HTTP ${response.status}`, {
          status: response.status,
          requiresApiKey: Boolean(detail.requires_api_key),
          code: detail.error,
        });
      }
      throw new ApiError(String(detail), { status: response.status });
    }

    return (await response.json()) as T;
  } catch (err: any) {
    if (err instanceof ApiError) throw err;
    if (isNetworkError(err)) {
      throw new ApiError('Server unreachable.', { offline: true });
    }
    const cleanMsg = (err.message || 'Network request failed')
      .replace(/\(at Expo\/NativeResponse\.swift:\d+\)/g, '')
      .replace(/FetchRequestCanceledException:?/g, 'Request timed out:')
      .trim();
    throw new ApiError(cleanMsg);
  } finally {
    clearTimeout(timer);
  }
}
