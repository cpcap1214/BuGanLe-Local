// Only explicit product events and non-content metadata may leave the app.
export const fields: Record<string, readonly string[]> = {
  $pageview: ['screen'],
  $screen: ['$screen_name'],
  app_opened: ['launch_type'],
  sign_in_started: ['provider'],
  sign_in_completed: ['provider'],
  sign_in_failed: ['provider'],
  signed_out: [],
  job_viewed: ['job_id', 'company_id', 'source'],
  job_saved: ['job_id', 'source'],
  job_unsaved: ['job_id', 'source'],
  job_hidden: ['job_id', 'source'],
  job_unhidden: ['job_id', 'source'],
  job_source_opened: ['job_id', 'source'],
  company_followed: ['company_id'],
  company_unfollowed: ['company_id'],
  preferences_saved: [],
};
const sdkFields = new Set([
  'token',
  'distinct_id',
  '$device_id',
  '$user_id',
  '$anon_distinct_id',
  '$session_id',
  '$window_id',
  '$lib',
  '$lib_version',
  '$browser',
  '$browser_version',
  '$os',
  '$os_version',
  '$device_type',
  '$screen_height',
  '$screen_width',
  '$viewport_height',
  '$viewport_width',
  '$is_identified',
  '$process_person_profile',
  '$insert_id',
  '$time',
]);
export function sanitizeProperties(
  event: string,
  input: Record<string, unknown>,
) {
  if (!Object.hasOwn(fields, event) && event !== '$identify') return null;
  const allowed = new Set([
    ...sdkFields,
    ...(fields[event] ?? []),
    'app',
    'platform',
    'environment',
    '$current_url',
    '$pathname',
  ]);
  return Object.fromEntries(
    Object.entries(input)
      .filter(
        ([key, value]) =>
          allowed.has(key) &&
          (typeof value === 'string' ||
            typeof value === 'number' ||
            typeof value === 'boolean'),
      )
      .map(([key, value]) => {
        if (key === '$current_url') {
          try {
            const url = new URL(String(value));
            return [key, `${url.origin}${url.pathname}`];
          } catch {
            return [key, ''];
          }
        }
        return [key, value];
      }),
  );
}
export interface Transport {
  get_property(key: string): unknown;
  identify(id: string): void;
  reset(): void;
  capture(event: string, properties: Record<string, unknown>): unknown;
}
export function createTracker(sdk: Transport) {
  let ready = false;
  return {
    identify(userId: string | null) {
      ready = false;
      try {
        const previous = sdk.get_property('$user_id');
        if (previous && previous !== userId) sdk.reset();
        if (userId) sdk.identify(userId);
        ready = true;
      } catch {
        /* Drop events when identity cannot be established. */
      }
    },
    capture(event: string, properties: Record<string, unknown> = {}) {
      if (!ready) return;
      const payload = sanitizeProperties(event, properties);
      if (!payload) return;
      try {
        sdk.capture(event, payload);
      } catch {
        /* Analytics cannot break the app. */
      }
    },
  };
}
