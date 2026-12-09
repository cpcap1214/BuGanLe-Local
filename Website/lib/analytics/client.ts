const pendingKey='buganle_analytics_sign_in';
export function identifyWebUser(id: string | null) {
  void id;
}
export function trackWeb(event:string,properties:Record<string,unknown>={}){void fetch('/api/compat/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event,properties})}).catch(()=>{});}
export function startWebSignIn(provider: 'google' | 'apple') {
  trackWeb('sign_in_started', { provider });
  try {
    sessionStorage.setItem(
      pendingKey,
      JSON.stringify({ provider, at: Date.now() }),
    );
  } catch {
    /* Optional. */
  }
}
export function finishWebSignIn(success: boolean) {
  try {
    const pending = JSON.parse(sessionStorage.getItem(pendingKey) || 'null');
    sessionStorage.removeItem(pendingKey);
    if (
      pending &&
      ['google', 'apple'].includes(pending.provider) &&
      Date.now() - pending.at < 15 * 60_000
    )
      trackWeb(success ? 'sign_in_completed' : 'sign_in_failed', {
        provider: pending.provider,
      });
  } catch {
    /* Optional. */
  }
}
