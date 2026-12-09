type Session = { user: { id: string }; access_token: string };
type SessionResult = { data: { session: Session | null }; error?: unknown };

export class ResumeApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const retryableSaveError = (error: unknown) =>
  error instanceof ResumeApiError && (error.status === 0 || error.status === 429 || error.status >= 500);

export function createResumeTransport(auth: {
  getSession: () => Promise<SessionResult>;
  refreshSession: () => Promise<SessionResult>;
}, fetcher: typeof fetch = fetch) {
  let identity: string | null | undefined;
  let generation = 0;
  return {
    bind(owner: string | null) { if (identity !== owner) { identity = owner; generation++; } },
    invalidate() { identity = undefined; generation++; },
    async fetch(url: string, init: RequestInit = {}) {
      const owner = identity, epoch = generation;
      const check = (session: Session | null) => {
        if (owner === undefined || identity !== owner || epoch !== generation || (session?.user.id ?? null) !== owner)
          throw new ResumeApiError('帳號已變更，請重新開啟履歷。', 401);
      };
      try {
        let { data: { session } } = await auth.getSession();
        check(session);
        const send = () => {
          check(session);
          const headers = new Headers(init.headers);
          headers.delete('authorization');
          if (session) headers.set('authorization', `Bearer ${session.access_token}`);
          return fetcher(url, { ...init, headers, cache: 'no-store' });
        };
        let response = await send();
        check(session);
        if (response.status === 401 && session) {
          const refreshed = await auth.refreshSession();
          session = refreshed.data.session;
          if (refreshed.error || !session) throw new ResumeApiError('登入已失效，請重新登入；這台裝置的修改仍保留。', 401);
          check(session);
          response = await send();
          check(session);
        }
        return response;
      } catch (error) {
        if (error instanceof ResumeApiError) throw error;
        throw new ResumeApiError('暫時無法連線；這台裝置的修改仍保留，連線恢復後會重試。', 0);
      }
    },
  };
}
