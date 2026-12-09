import { companyFollows } from "./company_follows.ts";
import { companySendWindow } from "./company_digest.ts";
import { assert, assertEquals } from "jsr:@std/assert@1";
import { notificationSettings } from "./notification_settings.ts";
import {
  createPersonalPushHandler,
  pickPersonalJob,
  taiwanDay,
} from "./personal_job_push.ts";
const now = new Date("2026-09-05T01:00:00Z");
const taxonomy = [{
  kind: "role" as const,
  id: "engineer",
  label_zh: "工程師",
  label_en: "Engineer",
  aliases: [],
}, {
  kind: "skill" as const,
  id: "python",
  label_zh: "Python",
  label_en: "Python",
  aliases: [],
}];
taxonomy.push({
  kind: "skill",
  id: "sql",
  label_zh: "SQL",
  label_en: "SQL",
  aliases: [],
});
const profile = {
  core_skills: ["Python", "SQL"],
  target_roles: ["工程師"],
  preferred_cities: [],
  preferred_industries: [],
  preferred_work_mode: null,
  experience_range: null,
  current_title: null,
  current_city: null,
};
const job = {
  id: "job",
  company_id: "c",
  company_name: "Company",
  status: "active",
  posted_at: "2026-01-01T00:00:00Z",
  first_seen_at: "2026-09-04T20:00:00Z",
  payload: { title: "Engineer", employment_type: "full_time" },
};
const feature = {
  job_id: "job",
  role_ids: ["engineer"],
  skill_ids: ["python", "sql"],
  industry_ids: [],
  city_ids: [],
  min_experience_years: null,
  seniority: null,
  inferred_work_mode: null,
  status: "ready",
};
class Db {
  tables: Record<string, any[]> = {
    notification_config: [{
      id: true,
      daily_enabled: true,
      pro_enabled: true,
      minimum_score: .6,
    }],
    notification_preferences: [],
    notification_devices: [{
      id: "d",
      user_id: "u",
      token: "token",
      revision: 1,
      enabled: true,
      updated_at: now.toISOString(),
    }],
    notification_runs: [{
      id: "r",
      user_id: "u",
      kind: "pro",
      digest_date: "2026-09-05",
      lease_id: "lease",
      status: "processing",
    }],
    notification_deliveries: [],
    jobs: [{ ...job }],
    job_features: [{ ...feature, taxonomy_version: "v1" }],
    recommendation_config: [{ id: "default", taxonomy_version: "v1" }],
    recommendation_taxonomy: taxonomy.map((t) => ({
      ...t,
      taxonomy_version: "v1",
    })),
    career_profiles: [{ ...profile, user_id: "u" }],
    user_job_preferences: [],
  };
  companyItems = [{job_id: "job", company_id: "c", company_name: "Company", title: "Engineer"}];
  digest = "ready";
  async rpc(name: string) {
    if (name === "company_digest_items") return {data: this.companyItems};
    if (name === "set_company_follow") return {data: {following: true}};
    if (name === "daily_job_digest") {
      return {
        data: {
          status: this.digest,
          digest_date: "2026-09-05",
          batch_id: "batch",
          new_total: 1,
          partial: false,
        },
      };
    }
    if (name === "claim_notification_runs") {
      return {
        data: this.tables.notification_runs.filter((r) => r.status !== "done")
          .map((r) => ({ ...r })),
      };
    }
    return { data: true };
  }
  from(table: string) {
    const db = this;
    let rows = db.tables[table] ??= [];
    let filters: ((r: any) => boolean)[] = [];
    let action = "read", values: any;
    let single = false;
    let range: [number, number] | undefined;
    const q: any = {
      select() {
        return q;
      },
      eq(k: string, v: any) {
        filters.push((r) => r[k] === v);
        return q;
      },
      in(k: string, v: any[]) {
        filters.push((r) => v.includes(r[k]));
        return q;
      },
      not(k: string, _op: string, v: any) {
        filters.push((r) => r[k] != v);
        return q;
      },
      gte(k: string, v: any) {
        filters.push((r) => r[k] >= v);
        return q;
      },
      lte(k: string, v: any) {
        filters.push((r) => r[k] <= v);
        return q;
      },
      gt(k: string, v: any) {
        filters.push((r) => r[k] > v);
        return q;
      },
      order() {
        return q;
      },
      limit(n: number) { range = [0, n-1]; return q; },
      range(a: number, b: number) {
        range = [a, b];
        return q;
      },
      maybeSingle() {
        single = true;
        return q;
      },
      single() {
        single = true;
        return q;
      },
      update(v: any) {
        action = "update";
        values = v;
        return q;
      },
      insert(v: any) {
        action = "insert";
        values = v;
        return q;
      },
      upsert(v: any) {
        action = "upsert";
        values = v;
        return q;
      },
      delete() {
        action = "delete";
        return q;
      },
      then(resolve: any, reject: any) {
        return Promise.resolve().then(() => {
          let result = rows.filter((r) => filters.every((f) => f(r)));
          if (action === "insert") {
            if (
              table === "notification_deliveries" &&
              rows.some((r) =>
                r.run_id === values.run_id && r.device_id === values.device_id
              )
            ) return { data: null, error: { code: "23505" } };
            rows.push({ ...values });
            result = [values];
          }
          if (action === "upsert") {
            let row = rows.find((r) => r.user_id === values.user_id);
            if (!row) {
              row = { daily_enabled: true, pro_enabled: null };
              rows.push(row);
            }
            Object.assign(row, values);
            result = [row];
          }
          if (action === "update") {
            result.forEach((r) => Object.assign(r, values));
          }
          if (action === "delete") {
            db.tables[table] = rows.filter((r) => !result.includes(r));
          }
          if (range) result = result.slice(range[0], range[1] + 1);
          return {
            data: single ? (result[0] ?? null) : result.map((r) => ({ ...r })),
            error: null,
          };
        }).then(resolve, reject);
      },
    };
    return q;
  }
}
Deno.test("Taiwan midnight, collection date not posted date, and deterministic ranking", () => {
  assertEquals(taiwanDay(new Date("2026-09-04T16:00:00Z")).date, "2026-09-05");
  assertEquals(
    pickPersonalJob(profile, taxonomy, [job], [feature], [], [], now)?.id,
    "job",
  );
  assertEquals(
    pickPersonalJob(
      profile,
      taxonomy,
      [{ ...job, first_seen_at: "2026-09-04T15:59:59Z" }],
      [feature],
      [],
      [],
      now,
    ),
    null,
  );
  const b = { ...job, id: "b" }, fb = { ...feature, job_id: "b" };
  assertEquals(
    pickPersonalJob(profile, taxonomy, [job, b], [feature, fb], [], [], now)
      ?.id,
    "b",
  );
});
Deno.test("eligibility excludes hidden, saved, old, inactive, wrong role, absent data and low score", () => {
  for (const state of ["hidden", "saved"]) {
    assertEquals(
      pickPersonalJob(
        profile,
        taxonomy,
        [job],
        [feature],
        [{ job_id: "job", state }],
        [],
        now,
      ),
      null,
    );
  }
  assertEquals(
    pickPersonalJob(profile, taxonomy, [job], [feature], [], ["job"], now),
    null,
  );
  assertEquals(
    pickPersonalJob(
      profile,
      taxonomy,
      [{ ...job, status: "inactive" }],
      [feature],
      [],
      [],
      now,
    ),
    null,
  );
  assertEquals(
    pickPersonalJob(
      profile,
      taxonomy,
      [job],
      [{ ...feature, role_ids: ["other"] }],
      [],
      [],
      now,
    ),
    null,
  );
  assertEquals(
    pickPersonalJob(profile, taxonomy, [job], [], [], [], now),
    null,
  );
  assertEquals(
    pickPersonalJob(profile, taxonomy, [job], [feature], [], [], now, .99),
    null,
  );
  assertEquals(
    pickPersonalJob(
      { ...profile, job_search: { job_types: ["internship"] } },
      taxonomy,
      [job],
      [feature],
      [],
      [],
      now,
    ),
    null,
  );
});
const request = (body: any) =>
  new Request("https://test/notification-settings", {
    method: "POST",
    body: JSON.stringify(body),
  });
Deno.test("settings authorize Pro enable but preserve explicit opt-out without entitlement", async () => {
  const db = new Db();
  assertEquals(
    (await notificationSettings(request({ pro_enabled: true }), undefined, db))
      .status,
    401,
  );
  assertEquals(
    (await notificationSettings(
      request({ pro_enabled: true }),
      "u",
      db,
      async () => false,
    )).status,
    403,
  );
  assertEquals(
    (await notificationSettings(
      request({ pro_enabled: true }),
      "u",
      db,
      async () => {
        throw Error();
      },
    )).status,
    503,
  );
  assertEquals(
    (await notificationSettings(
      request({ pro_enabled: false }),
      "u",
      db,
      async () => {
        throw Error();
      },
    )).status,
    200,
  );
  await notificationSettings(request({ daily_enabled: false }), "u", db);
  assertEquals(db.tables.notification_preferences[0].pro_enabled, false);
  assertEquals(
    (await notificationSettings(
      request({ user_id: "other", daily_enabled: false }),
      "u",
      db,
    )).status,
    400,
  );
});
Deno.test("notification receipt cannot be opened by another account", async () => {
  const db = new Db();
  db.tables.notification_runs[0].id = "00000000-0000-4000-8000-000000000001";
  db.tables.notification_runs[0].job_id = "job";
  const get = new Request(
    "https://test/notification-settings?receipt=00000000-0000-4000-8000-000000000001",
  );
  assertEquals((await notificationSettings(get, "other", db)).status, 404);
  assertEquals((await notificationSettings(get, "u", db)).status, 200);
  db.tables.jobs[0].status = "inactive";
  assertEquals((await notificationSettings(get, "u", db)).status, 404);
});
const key = await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
);
const pem = "-----BEGIN PRIVATE KEY-----\n" +
  btoa(
    String.fromCharCode(
      ...new Uint8Array(await crypto.subtle.exportKey("pkcs8", key.privateKey)),
    ),
  ) + "\n-----END PRIVATE KEY-----";
const env = (name: string) =>
  name === "DAILY_PUSH_SECRET"
    ? "secret"
    : name === "FIREBASE_SERVICE_ACCOUNT"
    ? JSON.stringify({
      project_id: "test",
      client_email: "test@example.com",
      private_key: pem,
    })
    : undefined;
const push = (dry = false) =>
  new Request("https://test/personal-job-push", {
    method: "POST",
    headers: { authorization: "Bearer secret" },
    body: JSON.stringify({ kind: "pro", dry_run: dry }),
  });
Deno.test("dry run never claims or sends; unfinished batch and schedule window do not send", async () => {
  const db = new Db();
  const forbidden = async () => {
    throw Error("must not send");
  };
  const handler = createPersonalPushHandler(
    db,
    env,
    forbidden,
    async () => true,
    () => now,
  );
  assertEquals((await (await handler(push(true))).json()).selected, 1);
  assertEquals(db.tables.notification_deliveries.length, 0);
  db.digest = "crawl_running";
  assertEquals((await (await handler(push())).json()).status, "crawl_running");
  const early = createPersonalPushHandler(
    db,
    env,
    forbidden,
    async () => true,
    () => new Date("2026-09-05T00:00:00Z"),
  );
  assertEquals((await (await early(push())).json()).status, "outside_window");
});
Deno.test("successful send fixes one job, duplicate run cannot send a second notification", async () => {
  const db = new Db();
  let sends = 0;
  const fetcher: typeof fetch = async (url, init) => {
    if (String(url).includes("oauth")) {
      return Response.json({ access_token: "token" });
    }
    const msg = JSON.parse(String(init!.body)).message;
    assertEquals(msg.data, { type: "personal_job", receipt_id: "r" });
    assertEquals(msg.token, "token");
    assert(!("topic" in msg));
    sends++;
    return Response.json({ name: "sent" });
  };
  const handler = createPersonalPushHandler(
    db,
    env,
    fetcher,
    async () => true,
    () => now,
  );
  await handler(push());
  await handler(push());
  assertEquals(sends, 1);
  assertEquals(db.tables.notification_runs[0].job_id, "job");
  assertEquals(db.tables.notification_deliveries[0].status, "sent");
});
Deno.test("timeout remains unknown and is not blindly retried", async () => {
  const db = new Db();
  let sends = 0;
  const fetcher: typeof fetch = async (url) => {
    if (String(url).includes("oauth")) {
      return Response.json({ access_token: "token" });
    }
    sends++;
    throw Error("timeout");
  };
  const handler = createPersonalPushHandler(
    db,
    env,
    fetcher,
    async () => true,
    () => now,
  );
  await handler(push());
  await handler(push());
  assertEquals(sends, 1);
  assertEquals(db.tables.notification_deliveries[0].status, "unknown");
});
Deno.test("expired Pro or failed entitlement never sends", async () => {
  for (
    const pro of [async () => false, async () => {
      throw Error("offline");
    }]
  ) {
    const db = new Db();
    let sends = 0;
    await createPersonalPushHandler(
      db,
      env,
      async () => {
        sends++;
        throw Error();
      },
      pro,
      () => now,
    )(push());
    assertEquals(sends, 0);
    assertEquals(db.tables.notification_runs[0].status, "pending");
  }
});
Deno.test("no matching jobs retry without reserving a fake recommendation", async () => {
  const db = new Db();
  db.tables.jobs = [];
  await createPersonalPushHandler(db, env, fetch, async () => true, () => now)(
    push(),
  );
  assertEquals(db.tables.notification_runs[0].job_id, undefined);
  assertEquals(db.tables.notification_runs[0].status, "pending");
});
Deno.test("one device rejection does not block another device; invalid token is removed", async () => {
  const db = new Db();
  db.tables.notification_devices.push({
    ...db.tables.notification_devices[0],
    id: "d2",
    token: "valid",
  });
  const fetcher: typeof fetch = async (url, init) => {
    if (String(url).includes("oauth")) {
      return Response.json({ access_token: "token" });
    }
    return JSON.parse(String(init!.body)).message.token === "token"
      ? Response.json({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, {
        status: 404,
      })
      : Response.json({ name: "sent" });
  };
  await createPersonalPushHandler(
    db,
    env,
    fetcher,
    async () => true,
    () => now,
  )(push());
  assertEquals(db.tables.notification_devices[0].enabled, false);
  assertEquals(db.tables.notification_deliveries.map((d) => d.status), [
    "failed",
    "sent",
  ]);
});

Deno.test("personal selection filters canonical type before choosing the first candidate", () => {
  const jobs = [
    ...Array.from({ length: 40 }, (_, i) => ({ ...job, id: `regular-${i}`, job_type: "regular" })),
    { ...job, id: "unknown", job_type: "unknown" },
    { ...job, id: "intern", job_type: "internship" },
  ];
  const features = jobs.map((j) => ({ ...feature, job_id: j.id }));
  assertEquals(pickPersonalJob({ ...profile, job_search: { job_types: ["internship"] } },
    taxonomy, jobs, features, [], [], now)?.id, "intern");
  assertEquals(pickPersonalJob({ ...profile, job_search: { job_types: ["internship"] } },
    taxonomy, jobs.slice(0, -1), features, [], [], now), null);
});

const companyNow = new Date('2026-09-05T01:30:00Z');
const companyPush = (dry_run = false) => new Request('https://test/personal-job-push', {
  method: 'POST', headers: {authorization:'Bearer secret'}, body: JSON.stringify({kind:'company',dry_run})});
function companyDb() {
  const db = new Db();
  db.tables.notification_config[0].company_enabled = true;
  db.tables.notification_preferences = [{user_id:'u',company_enabled:true}];
  db.tables.notification_runs[0].kind = 'company';
  return db;
}
Deno.test('company window is 09:30 inclusive through noon exclusive', () => {
  assert(!companySendWindow(new Date('2026-09-05T01:29:59Z')));
  assert(companySendWindow(companyNow));
  assert(companySendWindow(new Date('2026-09-05T03:59:59Z')));
  assert(!companySendWindow(new Date('2026-09-05T04:00:00Z')));
});
Deno.test('company dry run is read only, disabled and no updates never send', async () => {
  for (const mode of ['dry','disabled','empty','expired']) {
    const db = companyDb();
    if (mode==='disabled') db.tables.notification_config[0].company_enabled=false;
    if (mode==='empty') db.companyItems=[];
    const handler = createPersonalPushHandler(db,env,async()=>{throw Error('must not send')},async()=>mode!=='expired',()=>companyNow);
    await handler(companyPush(mode==='dry'));
    assertEquals(db.tables.notification_deliveries.length,0);
    if (mode==='dry') assertEquals(db.tables.notification_runs[0].company_snapshot,undefined);
  }
});
Deno.test('company snapshot, repeated invocation, account binding and receipt access', async () => {
  const db=companyDb(); let sends=0;
  const handler=createPersonalPushHandler(db,env,async(input,init)=> {
    if(String(input).includes('oauth2')) return Response.json({access_token:'access'});
    const message=JSON.parse(init!.body as string).message;
    assertEquals(message.data.type,'company_digest');
    assertEquals(message.notification.title,'追蹤公司有新職缺');
    assert(message.notification.body.includes('1 個職缺'));
    sends++; return Response.json({name:'fcm/id'});
  },async()=>true,()=>companyNow);
  await handler(companyPush());
  assertEquals(db.tables.notification_runs[0].company_snapshot,db.companyItems);
  await handler(companyPush()); assertEquals(sends,1);
  db.tables.notification_runs[0].id='00000000-0000-4000-8000-000000000001';
  const get=new Request('https://test/company-follows?receipt=00000000-0000-4000-8000-000000000001');
  assertEquals((await companyFollows(get,'other',db)).status,404);
  db.tables.jobs[0].status='inactive';
  const data=await (await companyFollows(get,'u',db)).json();
  assertEquals(data.total,1); assertEquals(data.items[0].job,null);
});
Deno.test('company cancellation before sending suppresses frozen receipt', async()=>{
  const db=companyDb(); db.tables.notification_runs[0].company_snapshot=[...db.companyItems];
  db.companyItems=[];
  await createPersonalPushHandler(db,env,async()=>{throw Error('must not send')},async()=>true,()=>companyNow)(companyPush());
  assertEquals(db.tables.notification_runs[0].outcome,'no_company_updates');
  assertEquals(db.tables.notification_deliveries.length,0);
});
Deno.test('company follow API rejects unauthorized and forged inputs; unfollow needs no Pro',async()=>{
  const db=companyDb();
  const req=(body:unknown)=>new Request('https://test/company-follows',{method:'POST',body:JSON.stringify(body)});
  assertEquals((await companyFollows(req({company_id:'c',following:true}),undefined,db)).status,401);
  assertEquals((await companyFollows(req({company_id:'c',following:true}),'u',db,async()=>false)).status,403);
  assertEquals((await companyFollows(req({company_id:'c',following:true}),'u',db,async()=>{throw Error()})).status,503);
  assertEquals((await companyFollows(req({company_id:'c',following:false}),'u',db,async()=>{throw Error()})).status,200);
  assertEquals((await companyFollows(req({company_id:'c',following:true,user_id:'other'}),'u',db)).status,400);
  assertEquals((await notificationSettings(new Request('https://test/notification-settings',{method:'POST',body:'{"company_enabled":true}'}),'u',db,async()=>false)).status,403);
});
Deno.test('company timeout reserves unknown and never retries the same device',async()=>{
  const db=companyDb(); let sends=0;
  const handler=createPersonalPushHandler(db,env,async(input)=>{
    if(String(input).includes('oauth2')) return Response.json({access_token:'access'});
    sends++; throw Error('ambiguous network timeout');
  },async()=>true,()=>companyNow);
  await handler(companyPush());
  db.tables.notification_runs[0].status='pending';
  await handler(companyPush());
  assertEquals(sends,1); assertEquals(db.tables.notification_deliveries[0].status,'unknown');
});
