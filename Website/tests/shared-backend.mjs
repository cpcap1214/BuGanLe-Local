// Integration test uses two disposable identities, never an existing user.
// Requires the developer's Supabase CLI login in macOS Keychain.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
const project = 'sbqsuwtakuotkaeklxht';
const url = `https://${project}.supabase.co`;
const publicKey = 'sb_publishable_spQmVNVxNw9BJ9Tnpj6aPw_G_9NM0hA';
let token = execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-a', 'supabase', '-w'], { encoding: 'utf8' }).trim();
if (token.startsWith('go-keyring-base64:')) token = Buffer.from(token.split(':')[1], 'base64').toString();
const response = await fetch(`https://api.supabase.com/v1/projects/${project}/api-keys`, { headers: { Authorization: `Bearer ${token}` } });
assert(response.ok, 'Management API unavailable');
const keys = await response.json();
const secret = keys.find(k => k.name === 'service_role')?.api_key;
assert(secret, 'Service test credential unavailable');
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, secret, options);
const anon = createClient(url, publicKey, options);
const created = [];
const check = (result, label) => { if (result.error) throw new Error(`${label}: ${result.error.message}`); return result.data; };
async function makeUser() {
 const email = `shared-qa-${randomUUID()}@example.invalid`, password = randomUUID() + randomUUID();
 const data = check(await admin.auth.admin.createUser({ email, password, email_confirm: true }), 'QA create');
 created.push(data.user.id);
 const client = createClient(url, publicKey, options);
 check(await client.auth.signInWithPassword({ email, password }), 'QA login');
 return { id: data.user.id, client };
}
try {
 const jobs = check(await anon.rpc('browse_jobs', { p_limit: 3 }), 'Anonymous jobs');
 assert.equal(jobs.length, 3); assert(jobs.every(j => j.status === 'active'));
 const companies = check(await anon.rpc('browse_companies'), 'Anonymous companies');
 assert(companies.length > 6);
 assert((await anon.from('career_profiles').select('*').limit(1)).error, 'Anonymous profile access denied');
 assert((await anon.functions.invoke('jobs-feed', { body: { section: 'recommended', limit: 10 } })).error, 'Anonymous recommendations denied');
 console.log(`PASS anonymous: active jobs, ${companies.length} companies, private access denied`);
 const a = await makeUser(), b = await makeUser();
 const row = { user_id: a.id, target_roles: ['Software Engineer'], preferred_cities: ['不限地點'], core_skills: ['Python', 'SQL'], job_search: { job_types: ['full_time'], highest_education: 'bachelor' }, quick_onboarding_completed_at: new Date().toISOString() };
 check(await a.client.from('career_profiles').insert(row), 'Quick profile');
 const profile = check(await a.client.from('career_profiles').select('*').eq('user_id', a.id).single(), 'Own profile');
 assert(profile.quick_onboarding_completed_at);
 assert.equal(check(await b.client.from('career_profiles').select('*').eq('user_id', a.id), 'Other profile').length, 0);
 const save = { job_id: jobs[0].id, action: 'save' };
 check(await a.client.functions.invoke('job-feedback', { body: save }), 'Save');
 const saved = check(await a.client.functions.invoke('jobs-feed', { body: { section: 'saved', limit: 30 } }), 'Read saved');
 assert(saved.items.some(i => i.job.id === jobs[0].id));
 const otherSaved = check(await b.client.functions.invoke('jobs-feed', { body: { section: 'saved', limit: 30 } }), 'Other saved');
 assert.equal(otherSaved.items.length, 0);
 check(await a.client.functions.invoke('job-feedback', { body: { ...save, action: 'hide', hide_reason: 'wrong_role' } }), 'Hide');
 const hidden = check(await a.client.functions.invoke('jobs-feed', { body: { section: 'hidden', limit: 30 } }), 'Read hidden');
 assert(hidden.items.some(i => i.job.id === jobs[0].id));
 check(await a.client.functions.invoke('job-feedback', { body: { ...save, action: 'unhide' } }), 'Unhide');
 check(await a.client.functions.invoke('company-follows', { method: 'GET' }), 'Read follows');
 const recommended = check(await a.client.functions.invoke('jobs-feed', { body: { section: 'recommended', limit: 10, recommendation_window: '7d' } }), 'Recommendations');
 assert(Array.isArray(recommended.items));
 assert(recommended.items.every(i => !i.skill_match), 'Unpaid skill analysis stays protected');
 console.log(`PASS authenticated: quick profile, user isolation, saved/hidden sync, follows, ${recommended.items.length} recommendations`);
} catch (error) {
 console.error(error.message); process.exitCode = 1;
} finally {
 for (const id of created) {
  const result = await admin.auth.admin.deleteUser(id);
  if (result.error) { console.error('QA cleanup failed; inspect test identities'); process.exitCode = 1; }
 }
 console.log(`Cleaned ${created.length} disposable QA identities`);
}
