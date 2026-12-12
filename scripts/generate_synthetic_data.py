"""Generate realistic synthetic user-side data for the course demo.

Job, company, skill and occupation rows come from the public snapshot and are
never modified. This script only adds data that cannot be obtained for real:
accounts, career profiles, saved / hidden jobs, company follows and MongoDB
behaviour events.

Every synthetic account uses the username prefix ``synth_`` and every synthetic
MongoDB event carries ``properties.synthetic = true``, so running the script
again first removes the previous synthetic rows and then rebuilds them with the
same random seed. The built-in demo accounts are left untouched.

Run from the project root (Docker services must be up):

    ./scripts/compose.sh exec -T app python - < scripts/generate_synthetic_data.py
    ./scripts/compose.sh exec -T app python - --users 3000 --seed 7 < scripts/generate_synthetic_data.py
"""
import argparse
import bisect
import hashlib
import json
import math
import os
import random
import secrets
import time
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

import psycopg
from psycopg.rows import dict_row
from pymongo import MongoClient

TAIPEI = timezone(timedelta(hours=8))
START = datetime(2026, 9, 1, tzinfo=TAIPEI)
END = datetime(2026, 12, 11, tzinfo=TAIPEI)

# Rough frequency of common Taiwanese surnames, then characters for given names.
SURNAMES = ('陳' * 11 + '林' * 8 + '黃' * 6 + '張' * 5 + '李' * 5 + '王' * 4 + '吳' * 4 + '劉' * 3
            + '蔡' * 3 + '楊' * 3 + '許詹郭洪邱曾廖賴徐周葉蘇莊呂江何蕭羅高潘簡朱鍾彭游胡施沈余盧梁趙顏柯翁魏孫戴')
GIVEN = '家冠宇承俊庭怡婷雅欣佳翔哲柏廷宗育芳彥君瑋思妤詠安子恩宏嘉凱文琪涵晴柔郁維志明昱辰'

HOURLY = [2, 1, .6, .4, .3, .4, .8, 1.5, 2.5, 3, 3.2, 3.5, 4.5, 4.2, 3.4, 3.3, 3.4, 3.6, 3.8, 4.5, 5.5, 6, 5.5, 4]
WEEKDAY = [1.1, 1.15, 1.1, 1.05, .95, .7, .85]

PERSONAS = {  # share, experience ranges, interactions multiplier
    'student': (.58, ['none', 'none', 'less_than_one'], 1.15),
    'junior': (.27, ['less_than_one', 'one_to_two', 'one_to_two'], 1.0),
    'experienced': (.15, ['three_to_five', 'three_to_five', 'six_to_ten', 'more_than_ten'], .7),
}
ROLE_INTEREST = {
    'software_engineer': 30, 'data_analyst': 14, 'machine_learning_engineer': 10, 'product_manager': 10,
    'data_scientist': 8, 'ui_ux_designer': 6, 'project_manager': 5, 'digital_marketing': 5,
    'business_development': 4, 'financial_analyst': 4, 'human_resources': 2, 'operations_management': 2,
}
STUDENT_TITLES = ['資管系學生', '資工系學生', '電機系學生', '統計系學生', '財金系學生', '企管系學生', '資料科學碩士生', '經濟系學生']
EXTRA_KEYWORDS = {'實習': 30, '新鮮人': 10, 'AI': 25, '前端': 8, '後端': 8, '韌體': 6, '半導體': 9, 'PM': 6,
                  'Data': 12, 'Engineer': 15, 'Intern': 18, '遠端': 6, 'ChatGPT': 4, '區塊鏈': 3, '遊戲': 4,
                  '電動車': 3, 'ESG': 3, 'Marketing': 6, 'Finance': 5}
# What people actually type into the search box for each target role (titles are mostly English).
ROLE_KEYWORDS = {
    'software_engineer': ['Software Engineer', 'Backend', 'Frontend', 'Firmware', '軟體工程師', 'Engineer'],
    'data_analyst': ['Data Analyst', 'Analyst', '資料分析', 'Business Analyst'],
    'machine_learning_engineer': ['Machine Learning', 'AI Engineer', 'Deep Learning', 'AI'],
    'product_manager': ['Product Manager', 'PM', '產品經理'],
    'data_scientist': ['Data Scientist', 'Data', 'Machine Learning'],
    'ui_ux_designer': ['UX', 'UI', 'Designer', '設計師'],
    'project_manager': ['Project Manager', 'Program Manager', '專案經理'],
    'digital_marketing': ['Marketing', '行銷', 'Digital Marketing'],
    'business_development': ['Business Development', 'Sales', '業務'],
    'financial_analyst': ['Financial Analyst', 'Finance', '財務'],
    'human_resources': ['HR', '人力資源', 'Recruiter'],
    'operations_management': ['Operations', '營運', 'Supply Chain'],
}
# Skills a job seeker would plausibly search for; soft skills are never typed into a search box.
SEARCHABLE_SKILLS = {'Python', 'C/C++', 'SQL', 'Linux', 'Excel', 'Power BI', 'Git', 'ERP', '機器學習', '生成式 AI',
                     '資料分析', '半導體製程', '韌體開發', '電路設計', '資訊安全', '資料視覺化', '軟體測試', '系統設計'}
REASONS = ['wrong_role', 'wrong_skills', 'wrong_location', 'wrong_seniority', 'wrong_company', 'other']


def parse_args():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--users', type=int, default=50000)
    p.add_argument('--seed', type=int, default=115)
    p.add_argument('--mean-interactions', type=float, default=36.0,
                   help='average saved+hidden jobs per active user')
    return p.parse_args()


class Clock:
    """Sample timestamps with semester growth, recruiting peaks, weekday and hour-of-day patterns."""

    def __init__(self, rng):
        self.rng = rng
        self.days, cum, total = [], [], 0.0
        day = START
        while day < END:
            progress = (day - START) / (END - START)
            w = 0.6 + 0.8 * progress
            if datetime(2026, 10, 5, tzinfo=TAIPEI) <= day < datetime(2026, 10, 19, tzinfo=TAIPEI):
                w += 0.8  # internship recruiting season
            if datetime(2026, 11, 23, tzinfo=TAIPEI) <= day < datetime(2026, 12, 7, tzinfo=TAIPEI):
                w += 0.5  # new-grad applications before finals
            total += w * WEEKDAY[day.weekday()]
            self.days.append(day)
            cum.append(total)
            day += timedelta(days=1)
        self.cum = cum
        self.hour_cum = []
        acc = 0.0
        for h in HOURLY:
            acc += h
            self.hour_cum.append(acc)

    def between(self, lo, hi):
        if hi <= lo:
            return lo
        i0 = max(0, bisect.bisect_right(self.days, lo) - 1)
        i1 = min(len(self.days) - 1, bisect.bisect_right(self.days, hi) - 1)
        base = self.cum[i0 - 1] if i0 else 0.0
        for _ in range(6):
            d = self.days[bisect.bisect_left(self.cum, self.rng.uniform(base, self.cum[i1]))]
            h = bisect.bisect_left(self.hour_cum, self.rng.uniform(0, self.hour_cum[-1]))
            t = d + timedelta(hours=h, seconds=self.rng.randrange(3600))
            if lo <= t <= hi:
                return t
        return lo + (hi - lo) * self.rng.random()


def weighted_sample(rng, items, weights, k):
    """k distinct items, probability proportional to weight (Efraimidis-Spirakis)."""
    keyed = [(rng.random() ** (1.0 / w), x) for x, w in zip(items, weights) if w > 0]
    keyed.sort(reverse=True)
    return [x for _, x in keyed[:k]]


def load_catalog(c):
    jobs = {r['job_id']: dict(r, skills=set(), roles=set(), cities=set()) for r in c.execute(
        "SELECT job_id,company_id,title,job_type,experience_level,first_seen_at FROM job WHERE status='active'")}
    for r in c.execute('SELECT job_id,skill_id FROM job_skill'):
        if r['job_id'] in jobs:
            jobs[r['job_id']]['skills'].add(r['skill_id'])
    for r in c.execute('SELECT job_id,occupation_id FROM job_role'):
        if r['job_id'] in jobs:
            jobs[r['job_id']]['roles'].add(r['occupation_id'])
    for r in c.execute('SELECT job_id,city_name FROM job_location'):
        if r['job_id'] in jobs:
            jobs[r['job_id']]['cities'].add(r['city_name'])
    companies = {r['company_id']: r['company_name'] for r in c.execute('SELECT company_id,company_name FROM company')}
    skills = {r['skill_id']: r['skill_name'] for r in c.execute('SELECT skill_id,skill_name FROM skill')}
    roles = {r['occupation_id']: r['occupation_name'] for r in c.execute('SELECT occupation_id,occupation_name FROM occupation')}
    return jobs, companies, skills, roles


def build_users(rng, clock, n, jobs, roles, password):
    role_skill = defaultdict(Counter)
    city_count = Counter()
    for j in jobs.values():
        for r in j['roles']:
            role_skill[r].update(j['skills'])
        city_count.update(j['cities'])
    # Only city-like names are offered as preferences (drop fab / campus / country labels).
    cities = [(name, cnt) for name, cnt in city_count.most_common(40)
              if not any(t in name for t in ('-', 'Fab', '園區', 'Taiwan', ','))][:18]
    role_ids = [r for r in ROLE_INTEREST if r in roles]
    personas = list(PERSONAS)
    users = []
    for i in range(n):
        persona = rng.choices(personas, [PERSONAS[p][0] for p in personas])[0]
        created = clock.between(START, END - timedelta(days=1))
        targets = weighted_sample(rng, role_ids, [ROLE_INTEREST[r] for r in role_ids], rng.choices([1, 2, 3], [50, 35, 15])[0])
        skill_pool = Counter()
        for r in targets:
            skill_pool.update(role_skill[r])
        size = rng.randint(3, 8) if persona == 'student' else rng.randint(5, 12)
        top = skill_pool.most_common(60)
        skills = weighted_sample(rng, [s for s, _ in top], [cnt ** 0.8 for _, cnt in top], size)
        prefs = [] if rng.random() < .4 else weighted_sample(
            rng, [x for x, _ in cities], [cnt for _, cnt in cities], rng.choices([1, 2, 3], [55, 30, 15])[0])
        main = roles[targets[0]]
        title = rng.choice(STUDENT_TITLES) if persona == 'student' else ('資深' + main if persona == 'experienced' and rng.random() < .6 else main)
        edits = rng.choices([0, 1, 2, 3, 4], [35, 30, 18, 10, 7])[0]
        # Most people search intensively for a few weeks after signing up, then drift away.
        active_until = min(END, created + timedelta(days=3 + rng.expovariate(1 / 32)))
        updated = clock.between(created, active_until) if edits else created
        users.append({
            'user_id': uuid.UUID(int=rng.getrandbits(128), version=4),
            'username': f'synth_{i + 1:05d}',
            'display_name': rng.choice(SURNAMES) + rng.choice(GIVEN) + rng.choice(GIVEN),
            'password_hash': password,
            'created_at': created,
            'active_until': active_until,
            'persona': persona,
            'experience_range': rng.choice(PERSONAS[persona][1]),
            'work_mode': rng.choices(['any', 'onsite', 'hybrid', 'remote'], [50, 20, 20, 10])[0],
            'title': title,
            'revision': 1 + edits,
            'profile_updated': updated,
            'roles': targets,
            'skills': skills,
            'cities': prefs,
            'admin': False,
        })
    for u in rng.sample(users, 8):
        u['admin'] = True  # business operators who maintain jobs
    return users


def build_preferences(rng, clock, users, jobs, companies, mean):
    job_ids = list(jobs)
    by_company = Counter(j['company_id'] for j in jobs.values())
    brand = {cid: math.exp(rng.gauss(0, .8)) for cid in companies}  # long-tail company appeal
    company_weight = {cid: brand[cid] * by_company[cid] ** .35 for cid in companies}
    role_jobs = defaultdict(list)
    for jid, j in jobs.items():
        for r in j['roles']:
            role_jobs[r].append(jid)
    prefs, follows = [], []
    for u in users:
        if rng.random() < .15:
            u['activity'] = 0
            continue
        k = int(min(400, rng.lognormvariate(math.log(mean * PERSONAS[u['persona']][2]) - .45, .95)))
        u['activity'] = k
        if not k:
            continue
        pool = set(rng.sample(job_ids, 350))
        for r in u['roles']:
            pool.update(role_jobs[r])
        pool = [x for x in pool if jobs[x]['first_seen_at'] <= u['active_until']]
        user_roles, user_skills, user_cities = set(u['roles']), set(u['skills']), set(u['cities'])

        def appeal(j):
            w = company_weight[j['company_id']] * (3 if j['roles'] & user_roles else 1)
            if user_cities and j['cities'] & user_cities:
                w *= 1.5
            if u['persona'] == 'student' and (j['job_type'] == 'internship' or j['experience_level'] == 'intern_apprentice'):
                w *= 4
            return w

        chosen = weighted_sample(rng, pool, [appeal(jobs[x]) for x in pool], k)
        saved_companies = Counter()
        for jid in chosen:
            j = jobs[jid]
            role_match = bool(j['roles'] & user_roles)
            overlap = len(j['skills'] & user_skills) / max(1, len(j['skills']))
            city_match = not user_cities or bool(j['cities'] & user_cities)
            senior_mismatch = (u['persona'] == 'student' and j['experience_level'] == 'advanced') or (
                u['persona'] == 'experienced' and (j['job_type'] == 'internship' or j['experience_level'] == 'intern_apprentice'))
            p_save = .22 + .33 * role_match + .35 * overlap + .1 * city_match - .35 * senior_mismatch
            at = clock.between(max(u['created_at'], j['first_seen_at'].astimezone(TAIPEI)), u['active_until'])
            if rng.random() < min(.95, max(.05, p_save)):
                prefs.append((u['user_id'], jid, 'saved', None, at))
                saved_companies[j['company_id']] += 1
            else:
                reason = rng.choices(REASONS, [
                    .3 if role_match else 3, 2 * (1 - overlap) + .1, 3 if not city_match else .2,
                    3 if senior_mismatch else .2, .6 / brand[j['company_id']] ** .5, .3])[0]
                prefs.append((u['user_id'], jid, 'hidden', reason, at))
        n_follow = 0 if rng.random() < .3 else min(12, 1 + int(rng.expovariate(1 / 2.2)))
        cids = list(companies)
        weights = [company_weight[c] * (1 + 3 * saved_companies[c]) for c in cids]
        for cid in weighted_sample(rng, cids, weights, n_follow):
            follows.append((u['user_id'], cid, clock.between(u['created_at'], u['active_until'])))
    return prefs, follows


def build_events(rng, clock, users, prefs, follows, jobs, companies, skills, roles, coll):
    """Write behaviour events to MongoDB in batches and return the count per event type."""
    titles = [(j['title'].lower(), companies[j['company_id']].lower()) for j in jobs.values()]
    skill_freq = Counter(s for j in jobs.values() for s in j['skills'])
    vocab = Counter(EXTRA_KEYWORDS)
    for rid, words in ROLE_KEYWORDS.items():
        for word in words:
            vocab[word] += ROLE_INTEREST[rid] * 2 / len(words)
    for sid, cnt in skill_freq.items():
        if skills[sid] in SEARCHABLE_SKILLS:
            vocab[skills[sid]] += max(1, cnt // 60)
    for cid, cnt in Counter(j['company_id'] for j in jobs.values()).most_common(40):
        vocab[companies[cid]] = max(2, cnt // 25)
    results = {kw: sum(kw.lower() in t or kw.lower() in c for t, c in titles) for kw in vocab}
    kw_list, kw_weights = list(vocab), list(vocab.values())
    job_ids = list(jobs)
    job_weights = [1 + len(j['roles']) for j in jobs.values()]

    events, totals = [], Counter()

    def flush():
        if events:
            coll.insert_many(events, ordered=False)
            events.clear()

    def add(event, person, ts, **props):
        totals[event] += 1
        if len(events) >= 20000:
            flush()
        events.append({
            'event_id': str(uuid.UUID(int=rng.getrandbits(128), version=4)),
            'event': event,
            'timestamp': ts.astimezone(timezone.utc),
            'person_id': str(person) if person else None,
            'properties': {**props, 'app': 'buganle_local', 'platform': 'web', 'environment': 'local', 'synthetic': True},
        })

    def search(person, ts, related=()):
        kw = rng.choice(related) if related and rng.random() < .6 else rng.choices(kw_list, kw_weights)[0]
        add('job_search', person, ts, keyword=kw, company_id='', job_type='', results=results.get(kw, 0))

    by_user = defaultdict(list)
    for p in prefs:
        by_user[p[0]].append(p)
    for u in users:
        related = [w for r in u['roles'] for w in ROLE_KEYWORDS.get(r, [])] + [
            skills[s] for s in u['skills'] if skills[s] in SEARCHABLE_SKILLS]
        add('sign_in_completed', u['user_id'], u['created_at'], first=True)
        for _ in range(u['revision']):
            add('preferences_saved', u['user_id'], clock.between(u['created_at'], u['profile_updated']))
        mine = by_user[u['user_id']]
        for _, jid, state, reason, at in mine:
            j = jobs[jid]
            view_at = at - timedelta(seconds=rng.randint(20, 600))
            if rng.random() < .35:
                search(u['user_id'], view_at - timedelta(seconds=rng.randint(10, 300)), related)
            add('job_viewed', u['user_id'], view_at, job_id=jid, company_id=j['company_id'])
            add('job_' + state, u['user_id'], at, job_id=jid, reason_code=reason)
            if state == 'saved' and rng.random() < .45:
                add('job_source_opened', u['user_id'], at + timedelta(seconds=rng.randint(5, 900)), job_id=jid)
        # Browsing that did not end in a saved / hidden decision.
        for _ in range(int(len(mine) * rng.uniform(.6, 1.6)) + rng.randint(0, 6)):
            ts = clock.between(u['created_at'], u['active_until'])
            if rng.random() < .4:
                search(u['user_id'], ts, related)
            else:
                jid = rng.choices(job_ids, job_weights)[0]
                add('job_viewed', u['user_id'], ts, job_id=jid, company_id=jobs[jid]['company_id'])
                if rng.random() < .1:
                    add('job_source_opened', u['user_id'], ts + timedelta(seconds=rng.randint(5, 600)), job_id=jid)
        for _ in range(rng.randint(1, max(1, len(mine) // 6))):
            add('sign_in_completed', u['user_id'], clock.between(u['created_at'], u['active_until']))
    for uid, cid, at in follows:
        add('company_followed', uid, at, company_id=cid)
    # Anonymous visitors browse and search without an account.
    for _ in range(int(sum(totals.values()) * .18)):
        ts = clock.between(START, END)
        if rng.random() < .45:
            search(None, ts)
        else:
            jid = rng.choices(job_ids, job_weights)[0]
            add('job_viewed', None, ts, job_id=jid, company_id=jobs[jid]['company_id'])
    flush()
    return totals


def copy(c, table, columns, rows):
    with c.cursor().copy(f'COPY {table} ({columns}) FROM STDIN') as cp:
        for row in rows:
            cp.write_row(row)


def main():
    args = parse_args()
    rng = random.Random(args.seed)
    clock = Clock(rng)
    started = time.time()
    # A random secret nobody knows: synthetic accounts cannot be used to sign in.
    salt = secrets.token_hex(16)
    locked = salt + ':' + hashlib.pbkdf2_hmac('sha256', secrets.token_bytes(32), salt.encode(), 240000).hex()

    with psycopg.connect(os.environ['DATABASE_URL'], row_factory=dict_row,
                         options='-c search_path=buganle,public') as c:
        jobs, companies, skills, roles = load_catalog(c)
        users = build_users(rng, clock, args.users, jobs, roles, locked)
        prefs, follows = build_preferences(rng, clock, users, jobs, companies, args.mean_interactions)
        removed = c.execute(r"DELETE FROM user_account WHERE username LIKE 'synth\_%' RETURNING 1").rowcount
        copy(c, 'user_account', 'user_id,username,display_name,password_hash,created_at',
             [(u['user_id'], u['username'], u['display_name'], u['password_hash'], u['created_at']) for u in users])
        copy(c, 'user_role', 'user_id,role',
             [(u['user_id'], 'User') for u in users] + [(u['user_id'], 'Admin') for u in users if u['admin']])
        copy(c, 'career_profile', 'user_id,current_title,experience_range,preferred_work_mode,revision,updated_at',
             [(u['user_id'], u['title'], u['experience_range'], u['work_mode'], u['revision'], u['profile_updated']) for u in users])
        copy(c, 'user_skill', 'user_id,skill_id', [(u['user_id'], s) for u in users for s in u['skills']])
        copy(c, 'user_target_role', 'user_id,occupation_id', [(u['user_id'], r) for u in users for r in u['roles']])
        copy(c, 'preferred_city', 'user_id,city_name', [(u['user_id'], x) for u in users for x in u['cities']])
        copy(c, 'job_preference', 'user_id,job_id,state,reason_code,updated_at', prefs)
        copy(c, 'company_follow', 'user_id,company_id,followed_at', follows)
        c.commit()
        c.execute('ANALYZE')

        mongo = MongoClient(os.environ.get('MONGO_URL', 'mongodb://localhost:27119'))
        coll = mongo.buganle.events
        mongo_removed = coll.delete_many({'properties.synthetic': True}).deleted_count
        totals = build_events(rng, clock, users, prefs, follows, jobs, companies, skills, roles, coll)
        coll.create_index('event_id', unique=True)
        coll.create_index([('event', 1), ('timestamp', 1)])
        coll.create_index([('person_id', 1), ('timestamp', 1)])

        tables = ['user_account', 'user_role', 'career_profile', 'user_skill', 'user_target_role', 'preferred_city',
                  'job_preference', 'company_follow', 'company', 'job', 'job_location', 'skill', 'occupation',
                  'job_skill', 'job_role']
        counts = {t: c.execute(f'SELECT count(*) AS n FROM {t}').fetchone()['n'] for t in tables}
        counts['mongodb.events'] = coll.count_documents({})
        print(json.dumps({
            'seed': args.seed, 'synthetic_users': len(users), 'removed_previous_users': removed,
            'removed_previous_events': mongo_removed, 'generated': {
                'job_preference': len(prefs), 'saved': sum(p[2] == 'saved' for p in prefs),
                'hidden': sum(p[2] == 'hidden' for p in prefs), 'company_follow': len(follows),
                'mongodb_events': sum(totals.values()),
                'events_by_type': dict(totals.most_common())},
            'table_counts': counts, 'seconds': round(time.time() - started, 1)}, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
