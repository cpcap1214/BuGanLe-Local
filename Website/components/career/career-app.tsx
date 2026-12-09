'use client';
/* Native links are required by the static Vinext build. */
/* oxlint-disable next/no-html-link-for-pages */
import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bookmark,
  BookmarkCheck,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronDown,
  ExternalLink,
  Gem,
  Eye,
  EyeOff,
  GraduationCap,
  MapPin,
  LockKeyhole,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { identifyWebUser, trackWeb } from '../../lib/analytics/client';
import * as api from '../../lib/career/api';
import { createRecommendationCache } from '../../lib/career/recommendation-cache';
import { safeResumeReturn, resumeReturnKey } from '../../lib/resume/auth-return';
import { jobSnapshotKey, jobResumeHref, toResumeJob } from '../../lib/resume/job-target';
import type { Company, Job } from '../../lib/career/data';
import './career.css';
import { ResumeAllowance } from './resume-allowance';
import { JobFitCheck } from './job-fit-check';
import { BatchResumes } from './batch-resumes';
import { AppTabs } from './app-tabs';
import { useJobSets } from './use-job-sets';
import { PreferencesFields, PreferencesNavigation } from './preferences-fields';
import { ProfileTools, SkillAnalysis } from './profile-tools';
import { Upgrade, type SubscriptionStatus } from './upgrade';
import { careerRequest } from '../../lib/career/profile-tools';
import { Onboarding, needsOnboarding } from './onboarding';
type View =
  | 'jobs'
  | 'companies'
  | 'saved'
  | 'hidden'
  | 'preferences'
  | 'cv'
  | 'evidence'
  | 'upgrade'
  | 'batch'
  | 'internships'
  | 'newgrad'
  | 'onboarding';
type Directory = 'internships' | 'newgrad';
const directoryNames: Record<Directory, string> = { internships: '2027 實習', newgrad: '2027 New Grad' };
const isDirectory = (view: View): view is Directory => view === 'internships' || view === 'newgrad';
/* The curated 2027 lists point at crawled jobs; entries without one stay on the public site. */
async function loadDirectory(view: Directory) {
  const entries =
    view === 'internships'
      ? (await import('../../lib/internships/data')).internships
      : (await import('../../lib/new-grad/data')).newGrads;
  const ids = entries.flatMap((entry) => (entry.jobId ? [entry.jobId] : []));
  return { jobs: await api.jobsByIds(ids) };
}
type Route = { view: View; company?: string; job?: string };
type PrivateData = {
  userId: string;
  saved: Job[];
  hidden: Job[];
  follows: string[];
  profile: api.Profile | null;
};
function readRoute(): Route {
  const p = new URLSearchParams(window.location.hash.slice(1)),
    v = p.get('view');
  return {
    view:
      v === 'companies' ||
      v === 'saved' ||
      v === 'hidden' ||
      v === 'preferences' ||
      v === 'cv' ||
      v === 'upgrade' ||
      v === 'evidence' ||
      v === 'internships' ||
      v === 'newgrad' ||
      v === 'onboarding' ||
      (v === 'batch' && process.env.NEXT_PUBLIC_RESUME_ENABLED === '1')
        ? v
        : 'jobs',
    company: p.get('company') || undefined,
    job: p.get('job') || undefined,
  };
}
function Logo({
  id,
  name,
  large = false,
}: {
  id: string;
  name: string;
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`career-logo ${large ? 'large' : ''}`}>
      {failed ? (
        <Building2 aria-label={name} />
      ) : (
        <Image
          width={128}
          height={128}
          unoptimized
          src={`${api.SUPABASE_URL}/storage/v1/object/public/company-logos/${id.replace(/[^a-z0-9-]/g, '-')}.png`}
          alt={`${name} 標誌`}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <span className="career-select">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
      <ChevronDown size={15} />
    </span>
  );
}
function onboardingSkippedEarlier(key: string) {
  try { return !!key && sessionStorage.getItem(key) === '1'; } catch { return false; }
}
const message = (e: unknown) =>
  e instanceof Error ? e.message : '暫時無法完成，請稍後重試。';
type JobPreference = 'saved' | 'hidden' | null;
/** A job holds at most one preference state, matching user_job_preferences. */
function withPreference(data: PrivateData, job: Job, state: JobPreference): PrivateData {
  const saved = data.saved.filter((j) => j.id !== job.id);
  const hidden = data.hidden.filter((j) => j.id !== job.id);
  if (state === 'saved') saved.unshift(job);
  if (state === 'hidden') hidden.unshift(job);
  return { ...data, saved, hidden };
}
export default function CareerApp() {
  const [route, setRoute] = useState<Route>({ view: 'jobs' });
  const [user, setUser] = useState<User | null>(null),
    [authReady, setAuthReady] = useState(false);
  // A persisted session means INITIAL_SESSION will almost always sign the user in:
  // render the signed-in layout right away instead of flashing guest/sync states.
  const [expectUser, setExpectUser] = useState(false);
  const signedIn = !!user || (!authReady && expectUser);
  const hintedFeed = useRef(false);
  const jobSets = useJobSets(user?.id || null, process.env.NEXT_PUBLIC_RESUME_ENABLED === '1');
  const [privateData, setPrivateData] = useState<PrivateData | null>(null),
    [privateError, setPrivateError] = useState('');
  // The profile arrives before saved/hidden/follows, and is all recommendations need.
  const [earlyProfile, setEarlyProfile] = useState<{ userId: string; profile: api.Profile | null } | null>(null);
  const privateLoad = useRef<{ owner: string; running: boolean; again: boolean } | null>(null);
  const lastRefresh = useRef(0);
  const [companies, setCompanies] = useState<Company[]>([]),
    [companyError, setCompanyError] = useState(''),
    [companyReady, setCompanyReady] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]),
    [detail, setDetail] = useState<Job | null>(null);
  const listContext = useRef('');
  const listScroll = useRef(0);
  const [recommendationCache] = useState(() => createRecommendationCache<Job[]>());
  const [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const [query, setQuery] = useState(''),
    [search, setSearch] = useState('');
  const [mode, setMode] = useState('工作模式'),
    [type, setType] = useState('全部類型');
  const [recommendationWindow, setRecommendationWindow] = useState<'7d' | 'all'>('7d');
  const [feed, setFeed] = useState('所有職缺'),
    [sort, setSort] = useState('名稱排序');
  const [page, setPage] = useState(0),
    [hasMore, setHasMore] = useState(false),
    [revision, setRevision] = useState(0);
  const refreshData = useCallback(() => {
    recommendationCache.clear();
    setRevision((v) => v + 1);
  }, [recommendationCache]);
  const [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<'account' | 'hide'>('account');
  const [draft, setDraft] = useState(api.blankPreferences),
    [editingProfile, setEditingProfile] = useState<api.Profile | null>(null);
  const preferenceReturn = useRef<Route>({ view: 'jobs' });
  const [preferenceOwner, setPreferenceOwner] = useState<string | null>(null);
  const [preferenceError, setPreferenceError] = useState('');
  const [hideTarget, setHideTarget] = useState<Job | null>(null);
  const [hideReason, setHideReason] = useState('wrong_role'),
    [dialogError, setDialogError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null),
    identity = useRef<string | null>(null);
  const activeUser = user?.id ?? null;
  const [subscription, setSubscription] = useState<{ owner: string; status: SubscriptionStatus } | null>(null);
  const subscriptionStatus: SubscriptionStatus = !activeUser ? 'guest' : subscription?.owner === activeUser ? subscription.status : 'checking';
  const previousSubscription = useRef<{ owner: string; pro: boolean } | null>(null);
  useEffect(() => {
    if (!activeUser) { previousSubscription.current = null; return; }
    let live = true;
    const owner = activeUser;
    queueMicrotask(() => { if (live) setSubscription({ owner, status: 'checking' }); });
    careerRequest<{ is_pro: boolean; is_ultra: boolean }>(owner, 'subscription-status', 'POST', {})
      .then((r) => {
        if (!live) return;
        const previous = previousSubscription.current;
        previousSubscription.current = { owner, pro: r.is_pro };
        if (previous?.owner === owner && previous.pro !== r.is_pro) refreshData();
        setSubscription({ owner, status: r.is_ultra ? 'ultra' : r.is_pro ? 'pro' : 'free' });
      })
      .catch(() => { if (live) setSubscription({ owner, status: 'error' }); });
    return () => { live = false; };
  }, [activeUser, revision, refreshData]);
  const privateCurrent =
    privateData?.userId === activeUser ? privateData : null;
  // Optimistic save/hide state shown immediately, keyed by job, until the server confirms.
  const [pendingPreferences, setPendingPreferences] = useState<{ owner: string | null; jobs: Record<string, { job: Job; state: JobPreference }> }>({ owner: null, jobs: {} });
  const pendingJobs = pendingPreferences.owner === activeUser ? pendingPreferences.jobs : {};
  const shownPrivate = privateCurrent && Object.values(pendingJobs).reduce((data, p) => withPreference(data, p.job, p.state), privateCurrent);
  const earlyCurrent = earlyProfile?.userId === activeUser ? earlyProfile : null;
  const profileLoaded = !!privateCurrent || !!earlyCurrent;
  const currentProfile = privateCurrent?.profile ?? earlyCurrent?.profile ?? null,
    saved = shownPrivate?.saved ?? [],
    hidden = shownPrivate?.hidden ?? [];
  const recommended =
    feed === '為你推薦' && route.view === 'jobs' && !route.company;
  const privateView =
    route.view === 'saved' || route.view === 'hidden' || recommended;
  // Recommendations depend on confirmed saved/hidden jobs, but must not wait for
  // those lists on first load. Bump a version only when they change afterwards.
  const preferenceSignature = privateCurrent
    ? JSON.stringify([privateCurrent.saved.map((job) => job.id).sort(), privateCurrent.hidden.map((job) => job.id).sort()])
    : null;
  const lastPreferenceSignature = useRef<{ owner: string; signature: string } | null>(null);
  const [preferenceVersion, setPreferenceVersion] = useState(0);
  useEffect(() => {
    if (!activeUser || preferenceSignature === null) return;
    const previous = lastPreferenceSignature.current;
    lastPreferenceSignature.current = { owner: activeUser, signature: preferenceSignature };
    if (previous?.owner === activeUser && previous.signature !== preferenceSignature)
      queueMicrotask(() => setPreferenceVersion((v) => v + 1));
  }, [activeUser, preferenceSignature]);
  // Recommendations are requested in parallel with the profile, so the profile's
  // first arrival must not change the scope (that would discard the request).
  // Only a later edit of the profile does.
  const profileSignature = profileLoaded ? (currentProfile?.updated_at ?? 'none') : null;
  const [initialProfile, setInitialProfile] = useState<{ owner: string; signature: string } | null>(null);
  const profileBaseline = initialProfile?.owner === activeUser ? initialProfile.signature : profileSignature;
  useEffect(() => {
    if (!activeUser || profileSignature === null || initialProfile?.owner === activeUser) return;
    const owner = activeUser, signature = profileSignature;
    queueMicrotask(() => setInitialProfile({ owner, signature }));
  }, [activeUser, profileSignature, initialProfile]);
  const profileScope = profileSignature === null || profileSignature === profileBaseline ? 'initial' : profileSignature;
  const recommendationScope = JSON.stringify([activeUser, profileScope, preferenceVersion]);
  const currentCompany = companies.find((c) => c.id === route.company);
  const currentJob =
    [...jobs, ...saved, ...hidden].find((j) => j.id === route.job) ??
    (detail?.id === route.job ? detail : null);
  const analyticsScreen = useRef('');
  const analyticsJob = useRef('');
  const analyticsSource = recommended ? 'recommended' : route.company ? 'company' : route.view;
  useEffect(() => {
    if (!authReady) return;
    const screen = route.job ? 'job_detail' : route.company ? 'company_jobs' : recommended ? 'recommendations' : route.view;
    if (analyticsScreen.current !== screen) {
      trackWeb('$screen', { $screen_name: screen });
      analyticsScreen.current = screen;
    }
    if (!route.job) analyticsJob.current = '';
    if (currentJob && route.job === currentJob.id && analyticsJob.current !== currentJob.id) {
      trackWeb('job_viewed', { job_id: currentJob.id, company_id: currentJob.company, source: analyticsSource });
      analyticsJob.current = currentJob.id;
    }
  }, [authReady, route.view, route.company, route.job, recommended, currentJob, analyticsSource]);
  const profileReady = !!currentProfile;
  // First-run setup: shown on the plain jobs landing (or explicitly) until the three
  // required answers exist. 先逛逛職缺 hides it for this browser session.
  const onboardingKey = activeUser ? `career-onboarding-skipped:${activeUser}` : '';
  const [skippedOnboarding, setSkippedOnboarding] = useState<string | null>(null);
  const [onboardingBusy, setOnboardingBusy] = useState(false),
    [onboardingError, setOnboardingError] = useState('');
  const onboardingDue = !!user && profileLoaded && needsOnboarding(currentProfile);
  const showOnboarding =
    onboardingDue &&
    (route.view === 'onboarding' ||
      (route.view === 'jobs' && !route.company && !route.job &&
        skippedOnboarding !== onboardingKey && !onboardingSkippedEarlier(onboardingKey)));
  // #view=onboarding with nothing to set up (guest, or already answered) is the jobs list.
  useEffect(() => {
    if (route.view !== 'onboarding' || !authReady || (user && !profileLoaded) || onboardingDue) return;
    window.history.replaceState(window.history.state, '', '#view=jobs');
    queueMicrotask(() => setRoute({ view: 'jobs' }));
  }, [route.view, authReady, user, profileLoaded, onboardingDue]);
  const prefs = api.toPreferences(currentProfile);
  const gated =
    privateView &&
    (!authReady ||
      !user ||
      (recommended ? !profileLoaded || !currentProfile : !privateCurrent));
  // Still waiting for auth or account data: show the list skeleton, not a message.
  const syncing =
    !privateError &&
    (!authReady ? expectUser : !!user && !(recommended ? profileLoaded : privateCurrent));
  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      if (route.view !== 'preferences' || !activeUser) {
        setPreferenceOwner(null);
      } else if (privateCurrent && preferenceOwner !== activeUser) {
        setDraft(api.toPreferences(currentProfile));
        setEditingProfile(currentProfile);
        setPreferenceError('');
        setPreferenceOwner(activeUser);
      }
    });
    return () => {
      live = false;
    };
  }, [route.view, activeUser, privateCurrent, currentProfile, preferenceOwner]);
  useEffect(() => {
    const update = () => setRoute(readRoute());
    update();
    if (api.hasStoredSession()) {
      const landing = readRoute();
      hintedFeed.current = landing.view === 'jobs' && !landing.company && !landing.job;
      // Queued before supabase-js can emit INITIAL_SESSION (it reads storage asynchronously).
      queueMicrotask(() => {
        setExpectUser(true);
        if (hintedFeed.current) setFeed('為你推薦');
      });
    }
    window.addEventListener('hashchange', update);
    window.addEventListener('popstate', update);
    const { data } = api.client().auth.onAuthStateChange((_event, session) => {
      identifyWebUser(session?.user.id ?? null);
      const changed = identity.current !== (session?.user.id ?? null);
      if (session?.user && (changed || _event === 'INITIAL_SESSION')) {
        try {
          const saved = JSON.parse(sessionStorage.getItem(resumeReturnKey) || 'null');
          const next = safeResumeReturn(saved?.path ?? null);
          if (next && Date.now() - saved.at < 15 * 60_000) {
            sessionStorage.removeItem(resumeReturnKey);
            window.location.assign(next);
            return;
          }
        } catch { /* A damaged return path must never prevent sign-in. */ }
        const landing = readRoute();
        if (landing.view === 'jobs' && !landing.company && !landing.job)
          setFeed('為你推薦');
      }
      // The stored session was expired or revoked: fall back to the guest feed.
      if (!session?.user && hintedFeed.current) setFeed('所有職缺');
      hintedFeed.current = false;
      identity.current = session?.user.id ?? null;
      setUser(session?.user ?? null);
      setAuthReady(true);
      if (changed || _event === 'INITIAL_SESSION') {
        recommendationCache.clear();
        privateLoad.current = null;
        setEarlyProfile(null);
        setPrivateData(null);
        setPrivateError('');
        setJobs([]);
        setDetail(null);
        setPage(0);
      }
      // Token refreshes and repeated sign-in events for the same user must not
      // restart every request; user changes already re-run user-keyed effects.
      if (changed) {
        lastRefresh.current = Date.now();
        setRevision((v) => v + 1);
      }
    });
    lastRefresh.current = Date.now();
    const refresh = () => {
      // focus and visibilitychange fire together; refresh at most once a minute.
      if (document.visibilityState !== 'visible' || Date.now() - lastRefresh.current < 60_000) return;
      lastRefresh.current = Date.now();
      setRevision((v) => v + 1);
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      data.subscription.unsubscribe();
      window.removeEventListener('hashchange', update);
      window.removeEventListener('popstate', update);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [recommendationCache]);
  useEffect(() => {
    let live = true;
    api
      .companies()
      .then((value) => {
        if (live) {
          setCompanies(value);
          setCompanyError('');
          setCompanyReady(true);
        }
      })
      .catch(() => {
        if (live) {
          setCompanyError('公司資料載入失敗');
          setCompanyReady(true);
        }
      });
    return () => {
      live = false;
    };
  }, [revision]);
  useEffect(() => {
    if (!activeUser) return;
    const owner = activeUser;
    if (privateLoad.current?.owner !== owner)
      privateLoad.current = { owner, running: false, again: false };
    const load = privateLoad.current;
    // A refresh during an in-flight load queues one more pass instead of
    // discarding the requests already made (which restarted sync on startup).
    if (load.running) {
      load.again = true;
      return;
    }
    const current = () => privateLoad.current === load && identity.current === owner;
    async function all(section: string) {
      const result: Job[] = [];
      let cursor: string | undefined;
      do {
        const value = await api.feed(section, cursor);
        result.push(...value.jobs);
        cursor = value.cursor || undefined;
      } while (cursor && current());
      return result;
    }
    async function run() {
      load.running = true;
      try {
        do {
          load.again = false;
          try {
            const [profile, saved, hidden, follows] = await Promise.all([
              api.profile(owner).then((profile) => {
                if (current()) setEarlyProfile({ userId: owner, profile });
                return profile;
              }),
              all('saved'),
              all('hidden'),
              api.followedCompanies(),
            ]);
            if (!current()) return;
            setPrivateData({ userId: owner, profile, saved, hidden, follows });
            setPrivateError('');
          } catch {
            if (current()) setPrivateError('帳號資料載入失敗，請重試。');
          }
        } while (load.again && current());
      } finally {
        load.running = false;
      }
    }
    void run();
  }, [activeUser, revision]);
  useEffect(() => {
    let live = true;
    if (
      !authReady ||
      route.view === 'upgrade' ||
      route.view === 'onboarding' ||
      route.view === 'batch' ||
      route.view === 'preferences' ||
      route.view === 'cv' ||
      route.view === 'evidence' ||
      route.view === 'saved' ||
      route.view === 'hidden' ||
      (route.view === 'companies' && !route.company) ||
      (recommended && (!activeUser || (profileLoaded && !profileReady)))
    ) {
      queueMicrotask(() => {
        if (live) {
          setLoading(false);
          setJobs([]);
        }
      });
      return () => {
        live = false;
      };
    }
    const context = JSON.stringify([
      activeUser,
      route.view,
      route.company,
      search,
      mode,
      type,
      recommended,
      recommendationWindow,
    ]);
    const changedContext = listContext.current !== context;
    listContext.current = context;
    const cached = recommended ? recommendationCache.read(recommendationScope, recommendationWindow) : undefined;
    if (cached !== undefined) {
      queueMicrotask(() => {
        if (live) { setJobs(cached); setLoading(false); setError(''); setHasMore(false); }
      });
      return () => { live = false; };
    }
    queueMicrotask(() => {
      if (live) {
        if (changedContext) setJobs([]);
        setLoading(true);
        setError('');
      }
    });
    const directory = isDirectory(route.view) ? route.view : null;
    const request = recommended
      ? recommendationCache.load(recommendationScope, recommendationWindow, () =>
          api.feed('recommended', undefined, recommendationWindow).then((r) => r.jobs))
      : directory
        ? loadDirectory(directory).then((result) => {
            const term = search.toLowerCase();
            const typeLabel = type === '正職' || type === '實習' ? type : '';
            return result.jobs.filter(
              (job) =>
                (!term || `${job.title} ${job.companyName}`.toLowerCase().includes(term)) &&
                (mode === '工作模式' || job.mode === mode) &&
                (!typeLabel || job.skills.includes(typeLabel)),
            );
          })
        : api.browsePages(
          {
            p_company_id: route.company ?? null,
            p_query: search || null,
            p_work_mode:
              (
                {
                  辦公室: 'onsite',
                  混合辦公: 'hybrid',
                  遠端: 'remote',
                } as Record<string, string>
              )[mode] ?? null,
            p_job_type:
              type === '正職'
                ? 'regular'
                : type === '實習'
                  ? 'internship'
                  : null,
          },
          page,
        );
    request
      .then((value) => {
        if (live) {
          // Curated directories are short and load whole.
          setJobs(directory ? value : value.slice(0, (page + 1) * 30));
          setHasMore(!recommended && !directory && value.length > (page + 1) * 30);
        }
      })
      .catch(() => {
        if (live) {
          setJobs([]);
          setError('職缺載入失敗，請重試。');
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [
    authReady,
    activeUser,
    profileLoaded,
    profileReady,
    page,
    route.view,
    route.company,
    search,
    mode,
    type,
    recommended,
    recommendationWindow,
    recommendationScope,
    recommendationCache,
    revision,
  ]);
  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (live) setDetail(null);
    });
    if (route.job)
      api
        .browse({ p_job_id: route.job, p_limit: 1 })
        .then((rows) => {
          if (live) {
            setDetail(rows[0] ?? null);
            if (!rows.length) setNotice('這個職缺已下架或不存在。');
          }
        })
        .catch(() => {
          if (live) setNotice('職缺內容暫時無法載入。');
        });
    return () => {
      live = false;
    };
  }, [route.job]);
  useEffect(() => {
    if (!route.job) return;
    const frame = requestAnimationFrame(() => {
      // Scroll only the rail; scrollIntoView would also move the window.
      const rail = document.querySelector<HTMLElement>('.career-detail-list');
      const card = rail?.querySelector<HTMLElement>('.career-job.selected');
      if (!rail || !card) return;
      const top = card.getBoundingClientRect().top - rail.getBoundingClientRect().top + rail.scrollTop;
      if (top < rail.scrollTop || top + card.offsetHeight > rail.scrollTop + rail.clientHeight)
        rail.scrollTop = top - (rail.clientHeight - card.offsetHeight) / 2;
    });
    return () => cancelAnimationFrame(frame);
  }, [route.job]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(''), 6000);
      return () => clearTimeout(t);
    }
  }, [notice]);
  function navigate(next: Route) {
    const p = new URLSearchParams({ view: next.view });
    if (next.company) p.set('company', next.company);
    if (next.job) p.set('job', next.job);
    const sameList = next.view === route.view && next.company === route.company;
    // Opening a job from the list remembers where the list was; 返回列表 restores it.
    if (sameList && !route.job && next.job) listScroll.current = window.scrollY;
    const top = sameList && route.job && !next.job ? listScroll.current : 0;
    // Internal panels are client state, not framework/server navigations.
    window.history.pushState(window.history.state, '', `#${p.toString()}`);
    setRoute(next);
    if (top) requestAnimationFrame(() => window.scrollTo({ top, behavior: 'instant' }));
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function reset() {
    setQuery('');
    setSearch('');
    setMode('工作模式');
    setType('全部類型');
    setPage(0);
  }
  function switchView(view: View) {
    reset();
    setFeed('所有職缺');
    navigate({ view });
  }
  function startLogin() {
    if (!authReady || busy) return;
    window.location.assign('/login/');
  }
  function openModal(next: typeof modal) {
    if (next === 'account' && !user) {
      startLogin();
      return;
    }
    setDialogError('');
    setModal(next);
    dialog.current?.showModal();
  }
  function preferences() {
    if (!user) {
      openModal('account');
      return;
    }
    if (!privateCurrent) {
      setNotice('帳號資料尚未載入，請稍後再試。');
      return;
    }
    if (route.view !== 'preferences') preferenceReturn.current = route;
    dialog.current?.close();
    navigate({ view: 'preferences' });
  }
  function skipOnboarding() {
    try { sessionStorage.setItem(onboardingKey, '1'); } catch { /* Skips for this page view only. */ }
    setSkippedOnboarding(onboardingKey);
    trackWeb('onboarding_skipped');
    reset();
    setFeed('所有職缺');
    navigate({ view: 'jobs' });
  }
  async function completeOnboarding(draft: api.Preferences) {
    if (!user || onboardingBusy) return;
    const owner = user.id;
    setOnboardingBusy(true);
    setOnboardingError('');
    try {
      const saved = await api.saveProfile(owner, currentProfile, draft);
      if (identity.current !== owner) return;
      setEarlyProfile({ userId: owner, profile: saved });
      setPrivateData((data) => (data?.userId === owner ? { ...data, profile: saved } : data));
      refreshData();
      trackWeb('onboarding_completed', { roles: draft.roles.length, cities: draft.cities.length });
      reset();
      setFeed('為你推薦');
      navigate({ view: 'jobs' });
      setNotice('已依你的方向推薦職缺');
    } catch (e) {
      if (identity.current === owner) setOnboardingError(message(e));
    } finally {
      setOnboardingBusy(false);
    }
  }
  async function action(job: Job, feedbackAction: 'save' | 'unsave' | 'hide' | 'unhide', reason?: string) {
    if (!user) {
      openModal('account');
      return;
    }
    if (!privateCurrent || pendingJobs[job.id]) return;
    const owner = user.id;
    const state: JobPreference =
      feedbackAction === 'save' ? 'saved' : feedbackAction === 'hide' ? 'hidden' : null;
    const setPending = (value: { job: Job; state: JobPreference } | null) =>
      setPendingPreferences((current) => {
        const jobs = { ...(current.owner === owner ? current.jobs : {}) };
        if (value) jobs[job.id] = value;
        else delete jobs[job.id];
        return { owner, jobs };
      });
    // Show the result right away; the server write happens in the background.
    setPending({ job, state });
    dialog.current?.close();
    try {
      await api.feedback(job, feedbackAction, reason);
      if (identity.current === owner) {
        const event = ({ save: 'job_saved', unsave: 'job_unsaved', hide: 'job_hidden', unhide: 'job_unhidden' } as Record<string, string>)[feedbackAction];
        trackWeb(event, { job_id: job.id, source: analyticsSource });
        // Commit locally instead of reloading every account list from the server.
        setPrivateData((data) => (data?.userId === owner ? withPreference(data, job, state) : data));
      }
    } catch (e) {
      if (identity.current === owner) setNotice(`${message(e)}（${job.title} 未同步，已還原）`);
    } finally {
      setPending(null);
    }
  }
  async function toggleFollow(companyId: string) {
    if (!user) {
      openModal('account');
      return;
    }
    if (!privateCurrent) return;
    const owner = user.id;
    setBusy(true);
    try {
      await api.invoke('company-follows', {
        company_id: companyId,
        following: !privateCurrent.follows.includes(companyId),
      });
      if (identity.current === owner) {
        refreshData();
        trackWeb(privateCurrent.follows.includes(companyId) ? 'company_unfollowed' : 'company_followed', { company_id: companyId });
        setNotice('公司追蹤已同步');
      }
    } catch (e) {
      if (identity.current === owner) {
        setNotice(message(e));
        if (message(e).includes('Pro')) navigate({ view: 'upgrade' });
      }
    } finally {
      setBusy(false);
    }
  }
  function openJob(job: Job) {
    navigate({ ...route, job: job.id });
    if (user) void api.feedback(job, 'detail_opened').catch(() => {});
  }
  function saveButton(job: Job, text = false) {
    const selected = saved.some((j) => j.id === job.id);
    return (
      <button
        disabled={!!pendingJobs[job.id] || (!!user && !privateCurrent)}
        className={text ? 'career-button secondary' : 'career-icon-button'}
        aria-label={`${selected ? '取消收藏' : '收藏'} ${job.title}`}
        aria-pressed={selected}
        onClick={() => void action(job, selected ? 'unsave' : 'save')}
      >
        {selected && !text ? (
          <BookmarkCheck size={20} />
        ) : (
          <Bookmark size={text ? 19 : 20} fill={selected ? 'currentColor' : 'none'} />
        )}
        {text && (selected ? '已收藏' : '收藏')}
      </button>
    );
  }
  function toggleHidden(job: Job) {
    if (!user) openModal('account');
    else if (hidden.some((j) => j.id === job.id)) void action(job, 'unhide');
    else {
      setHideTarget(job);
      openModal('hide');
    }
  }
  const resumeButton = (job: Job) =>
    process.env.NEXT_PUBLIC_RESUME_ENABLED === '1' ? (
      <a className="career-button secondary career-resume-action"
        href={jobResumeHref(job.id)}
        aria-label={`用此職缺製作 CV：${job.companyName} ${job.title}`}
        onClick={() => {
          try { sessionStorage.setItem(jobSnapshotKey(job.id), JSON.stringify(toResumeJob(job))); }
          catch { /* The destination can load this job by ID without browser storage. */ }
        }}>
        <Sparkles size={16} aria-hidden="true" />用此職缺製作 CV
      </a>
    ) : null;

  function card(job: Job, compact = false) {
    // Match mobile jobs_page.dart: clamp to 0..1, then round to 0..100.
    const score = job.feedback?.section === 'recommended' &&
      typeof job.feedback.score === 'number' && Number.isFinite(job.feedback.score)
      ? Math.round(Math.min(1, Math.max(0, job.feedback.score)) * 100) : null;
    const scoreLabel = score === null ? null : (
      <span className="career-recommendation-score" title="依語意、職務、技能與求職偏好等因素綜合計分，含加分項；不是技能符合率或錄取機率。">
        推薦分數 <strong>{score}</strong>
      </span>
    );
    if (compact) {
      return (
        <article
          key={job.id}
          className={`career-job compact ${currentJob?.id === job.id ? 'selected' : ''}`}
        >
          <button
            className="career-compact-target"
            onClick={() => openJob(job)}
            aria-label={`查看職缺：${job.title}，${job.companyName}`}
            aria-current={currentJob?.id === job.id ? 'true' : undefined}
          >
            <Logo id={job.company} name={job.companyName} />
            <span className="career-compact-copy">
              {scoreLabel}
              <span className="career-compact-title" title={job.title}>
                {job.title}
              </span>
              <span className="career-compact-company" title={job.companyName}>
                {job.companyName}
              </span>
              <span
                className="career-compact-location"
                title={[job.location, job.mode !== '未註明' ? job.mode : '']
                  .filter(Boolean)
                  .join(' · ')}
              >
                {job.location}
                {job.mode !== '未註明' && ` · ${job.mode}`}
              </span>
            </span>
          </button>
          {saveButton(job)}
        </article>
      );
    }
    return (
      <article
        key={job.id}
        className={`career-job ${currentJob?.id === job.id ? 'selected' : ''}`}
      >
        <div className="career-job-head">
          <div className="career-job-main">
            <div className="career-job-company">
              <Logo id={job.company} name={job.companyName} />
              <span>{job.companyName}</span>
            </div>
            <button
              className="career-job-title career-card-target"
              aria-label={`查看職缺：${job.title}，${job.companyName}`}
              onClick={() => openJob(job)}
            >
              {job.title}
            </button>
            <p className="career-job-facts">
              {[job.location, ...job.skills, job.mode !== '未註明' ? job.mode : '']
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          {score !== null && (
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Composite score graphic includes text and a bar, not an image file.
            <div className="career-score" role="img" aria-label={`推薦分數 ${score}`}>
              <span className="career-score-value">{score}</span>
              <span className="career-score-track">
                <span style={{ width: `${score}%` }} />
              </span>
              <span className="career-score-label">推薦分數</span>
            </div>
          )}
        </div>
        <div className="career-job-foot">
          <p className="career-job-reason">{job.reasons[0] ?? '企業官方職缺'}</p>
          {saveButton(job)}
          <button
            disabled={!!pendingJobs[job.id] || (!!user && !privateCurrent)}
            className="career-icon-button"
            aria-label={`${hidden.some((j) => j.id === job.id) ? '恢復顯示' : '不感興趣'} ${job.title}`}
            onClick={() => toggleHidden(job)}
          >
            {hidden.some((j) => j.id === job.id) ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
        </div>

      </article>
    );
  }

  const sourceJobs =
    route.view === 'saved' ? saved : route.view === 'hidden' ? hidden : jobs;
  const visible = sourceJobs
    .filter(
      (j) => route.view === 'hidden' || !hidden.some((h) => h.id === j.id),
    )
    .filter(
      (j) =>
        !['saved', 'hidden'].includes(route.view) ||
        !search ||
        `${j.title} ${j.companyName}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    );
  const listHeading =
    route.view === 'saved'
      ? '收藏的職缺'
      : route.view === 'hidden'
        ? '隱藏的職缺'
        : currentCompany
          ? '開放職缺'
          : isDirectory(route.view)
            ? directoryNames[route.view]
            : feed;
  const skeletons = (
    <output className="career-skeletons" aria-label="正在載入職缺">
      {[0, 1, 2].map((i) => (
        <div className="career-skeleton-card" key={i} aria-hidden="true">
          <div className="career-skeleton-logo" />
          <div className="career-skeleton-copy">
            <span />
            <span />
            <span />
          </div>
        </div>
      ))}
    </output>
  );
  function list() {
    if (gated && syncing)
      return (
        <>
          <div className="career-results-heading">
            <h2>{listHeading}</h2>
            <span>載入中…</span>
          </div>
          <div className="career-job-list" aria-busy="true">
            {skeletons}
          </div>
        </>
      );
    if (gated)
      return (
        <div className="career-empty">
          <UserRound size={30} />
          <h2>
            {!authReady
              ? '正在確認登入狀態'
              : !user
                ? '登入後查看你的職缺'
                : privateError ||
                  (!(recommended ? profileLoaded : privateCurrent) ? '正在同步帳號資料' : '先設定你的求職方向')}
          </h2>
          {authReady && !user ? (
            <button
              className="career-button"
              onClick={() => openModal('account')}
            >
              登入／註冊
            </button>
          ) : privateError ? (
            <button
              className="career-button secondary"
              onClick={() => refreshData()}
            >
              重試
            </button>
          ) : onboardingDue ? (
            <button className="career-button" onClick={() => navigate({ view: 'onboarding' })}>
              開始設定
            </button>
          ) : (
            privateCurrent && (
              <button className="career-button" onClick={preferences}>
                設定求職偏好
              </button>
            )
          )}
        </div>
      );
    return (
      <>
        {recommended && (
          <fieldset className="career-recommendation-window" aria-label="推薦職缺時間範圍">
            {(['7d', 'all'] as const).map((window) => (
              <button
                key={window}
                type="button"
                className={`career-button ${recommendationWindow === window ? '' : 'secondary'}`}
                aria-pressed={recommendationWindow === window}
                onClick={() => {
                  if (recommendationWindow === window) return;
                  const cached = recommendationCache.read(recommendationScope, window);
                  setJobs(cached ?? []);
                  setError('');
                  setLoading(cached === undefined);
                  setPage(0);
                  setRecommendationWindow(window);
                }}
              >
                {window === '7d' ? '近 7 天' : '所有職缺'}
              </button>
            ))}
          </fieldset>
        )}
        <div className="career-results-heading">
          <h2>{listHeading}</h2>
          <span>{loading ? '載入中…' : `已載入 ${visible.length} 個`}</span>
        </div>

        {error ? (
          <div className="career-empty" role="alert">
            <p>{error}</p>
            <button
              className="career-button secondary"
              onClick={() => refreshData()}
            >
              重試
            </button>
          </div>
        ) : (
          <div className="career-job-list" aria-busy={loading}>
            {loading && !visible.length && skeletons}
            {visible.map((j) => card(j))}
            {recommended && !loading && subscriptionStatus === 'free' && jobs.length >= 5 && (
              <section className="career-locked-recommendations" aria-label="Pro 推薦職缺">
                {/* Decorative previews only: paid job data stays behind the backend limit. */}
                <div className="career-locked-previews" aria-hidden="true">
                  {[0, 1].map((i) => (
                    <div className="career-locked-preview" key={i}>
                      <div className="career-locked-logo" />
                      <div className="career-locked-copy"><span /><span /><span /></div>
                      <Bookmark size={19} />
                    </div>
                  ))}
                </div>
                <div className="career-locked-action">
                  <LockKeyhole size={22} strokeWidth={1.6} aria-hidden="true" />
                  <h3>更多適合你的機會</h3>
                  <p>用 Pro 解鎖更多推薦職缺</p>
                  <button className="career-button" onClick={() => navigate({ view: 'upgrade' })}>
                    解鎖 Pro <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </section>
            )}
            {recommended && !loading && subscriptionStatus === 'error' && (
              <output className="career-subscription-retry">
                <span>暫時無法確認訂閱狀態</span>
                <button className="career-text-link" onClick={() => refreshData()}>重新確認</button>
              </output>
            )}
            {!loading && !visible.length && (
              <div className="career-empty">
                <Search size={28} />
                <h2>{recommended && recommendationWindow === '7d' ? '近 7 天沒有符合的職缺' : '目前沒有職缺'}</h2>
                <button
                  className="career-button secondary"
                  onClick={() => {
                    if (recommended && recommendationWindow === '7d') {
                      setLoading(true);
                      setRecommendationWindow('all');
                    } else switchView('jobs');
                  }}
                >
                  {recommended && recommendationWindow === '7d' ? '查看所有推薦職缺' : '瀏覽所有職缺'}
                </button>
              </div>
            )}
          </div>
        )}
        {!privateView && hasMore && !error && (
          <button
            disabled={loading}
            className="career-load career-button secondary"
            onClick={() => setPage((v) => v + 1)}
          >
            {loading ? '載入中…' : '載入更多'}
            <ChevronDown size={16} />
          </button>
        )}
      </>
    );
  }
  if (showOnboarding)
    return (
      <div className="career-app">
        <Onboarding
          key={activeUser}
          profile={currentProfile}
          busy={onboardingBusy}
          error={onboardingError}
          onSkip={skipOnboarding}
          onSubmit={(draft) => void completeOnboarding(draft)}
          onBrand={skipOnboarding}
        />
      </div>
    );
  const companyList = companies
    .filter(
      (c) => !search || c.name.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === '職缺數量'
        ? b.jobCount - a.jobCount
        : a.name.localeCompare(b.name),
    );
  return (
    <div className="career-app">
      <header className="career-header">
        <button className="career-brand" onClick={() => switchView('jobs')}>
          不幹了
          <span />
        </button>
        <AppTabs
          className="career-nav-item"
          active={route.view === 'batch' ? 'batch' : route.view === 'upgrade' ? null : 'jobs'}
          onSelect={(tab) => switchView(tab)}
        />
        <div className="career-header-actions">
          <button
            className={`career-plan-button${route.view === 'upgrade' ? ' active' : ''}`}
            aria-current={route.view === 'upgrade' ? 'page' : undefined}
            aria-label="方案與升級"
            onClick={() => navigate({ view: 'upgrade' })}
          >
            <Gem size={18} />
            <span>方案與升級</span>
          </button>
          <button
            className="career-account"
            disabled={!authReady || busy}
            onClick={() => openModal('account')}
            aria-label={signedIn ? '帳號' : '登入／註冊'}
          >
            <UserRound size={20} />
            <span>{signedIn ? '帳號' : '登入／註冊'}</span>
          </button>
        </div>
      </header>
      {route.view !== 'batch' && <nav className="career-mobile-navigation" aria-label="職缺導覽">
        <button
          className={!recommended && route.view === 'jobs' ? 'active' : ''}
          onClick={() => switchView('jobs')}
        >
          所有職缺
        </button>
        <button
          className={recommended ? 'active' : ''}
          onClick={() => {
            reset();
            navigate({ view: 'jobs' });
            setFeed('為你推薦');
          }}
        >
          為你推薦
        </button>
        <button
          className={route.view === 'companies' ? 'active' : ''}
          onClick={() => switchView('companies')}
        >
          探索公司
        </button>
        <button
          className={route.view === 'saved' ? 'active' : ''}
          onClick={() => switchView('saved')}
        >
          我的收藏
        </button>
        {signedIn && (
          <button
            className={route.view === 'hidden' ? 'active' : ''}
            onClick={() => switchView('hidden')}
          >
            隱藏的職缺
          </button>
        )}
        <button
          className={route.view === 'internships' ? 'active' : ''}
          onClick={() => switchView('internships')}
        >
          2027 實習
        </button>
        <button
          className={route.view === 'newgrad' ? 'active' : ''}
          onClick={() => switchView('newgrad')}
        >
          2027 New Grad
        </button>
      </nav>}
      <main className={`career-shell ${currentJob ? 'with-detail' : ''}${route.view === 'batch' ? ' with-batch' : ''}`}>
        {!currentJob &&
          !currentCompany &&
          route.view !== 'batch' &&
          (route.view === 'preferences' ? (
            <PreferencesNavigation
              disabled={
                busy || !privateCurrent || preferenceOwner !== activeUser
              }
            />
          ) : (
            <aside className="career-sidebar">
              <button
                className={
                  route.view === 'jobs' && !recommended ? 'active' : ''
                }
                onClick={() => switchView('jobs')}
              >
                <BriefcaseBusiness size={20} />
                所有職缺
              </button>
              <button
                className={recommended ? 'active' : ''}
                onClick={() => {
                  reset();
                  navigate({ view: 'jobs' });
                  setFeed('為你推薦');
                }}
              >
                <Sparkles size={20} />
                為你推薦
              </button>

              <button
                className={route.view === 'companies' ? 'active' : ''}
                onClick={() => switchView('companies')}
              >
                <Building2 size={20} />
                探索公司
              </button>
              <button
                className={route.view === 'saved' ? 'active' : ''}
                onClick={() => switchView('saved')}
              >
                <Bookmark size={20} />
                我的收藏
                {saved.length > 0 && <span className="career-count">{saved.length}</span>}
              </button>
              <button
                className={route.view === 'internships' ? 'active' : ''}
                onClick={() => switchView('internships')}
              >
                <GraduationCap size={20} />
                2027 實習
              </button>
              <button
                className={route.view === 'newgrad' ? 'active' : ''}
                onClick={() => switchView('newgrad')}
              >
                <BadgeCheck size={20} />
                2027 New Grad
              </button>
              {signedIn && (
                <button
                  className={route.view === 'hidden' ? 'active' : ''}
                  onClick={() => switchView('hidden')}
                >
                  <EyeOff size={20} />
                  隱藏的職缺
                </button>
              )}
              <div className="career-sidebar-bottom">
                <button onClick={preferences}>
                  <SlidersHorizontal size={19} />
                  求職偏好
                  <ArrowRight size={16} />
                </button>
              </div>
            </aside>
          ))}
        <div className="career-content">
          {privateError && user && (
            <div className="career-inline-error" role="alert">
              {privateError}
              <button onClick={() => refreshData()}>重試</button>
            </div>
          )}
          {route.view === 'batch' ? (
            !authReady ? (
              <div className="career-empty career-loading" aria-busy="true">正在載入…</div>
            ) : (
              <BatchResumes
                key={`${user?.id || 'guest'}:${jobSets.key}`}
                owner={user?.id || null}
                saved={saved}
                onLogin={() => openModal('account')}
                onBrowseJobs={() => switchView('jobs')}
                collection={jobSets.collection}
                saveSource={jobSets.saveSource}
                setBusy={jobSets.busy}
                setReady={jobSets.ready}
                setError={jobSets.error}
                reloadSet={jobSets.reload}
              />
            )
          ) : route.view === 'upgrade' ? (
            <Upgrade email={user?.email} status={subscriptionStatus}
              onLogin={() => openModal('account')}
              onRefresh={() => refreshData()}
              onRecommendations={() => { setFeed('為你推薦'); navigate({ view: 'jobs' }); }} />
          ) : route.view === 'cv' || route.view === 'evidence' ? (
            !authReady ? (
              <div className="career-empty career-loading" aria-busy="true">正在載入…</div>
            ) : !user ? (
              <div className="career-empty">
                <p>登入後即可編輯職涯資料</p>
                <button
                  className="career-button"
                  onClick={() => openModal('account')}
                >
                  登入／註冊
                </button>
              </div>
            ) : (
              <ProfileTools
                key={`${user.id}-${route.view}`}
                owner={user.id}
                mode={route.view}
                onBack={() => navigate({ view: 'preferences' })}
                onSaved={() => refreshData()}
              />
            )
          ) : route.view === 'preferences' ? (
            <section className="career-preferences-page">
              <button
                className="career-back"
                disabled={busy}
                onClick={() => navigate(preferenceReturn.current)}
              >
                <ArrowLeft size={18} />
                返回
              </button>
              <h1>求職偏好</h1>
              {user && (
                <div className="career-tools-links">
                  <button
                    className="career-button secondary"
                    onClick={() => navigate({ view: 'cv' })}
                  >
                    CV 匯入
                  </button>
                  <button
                    className="career-button secondary"
                    onClick={() => navigate({ view: 'evidence' })}
                  >
                    經歷與學歷
                  </button>
                </div>
              )}
              {!authReady ? (
                <div className="career-empty career-loading" aria-busy="true">正在載入…</div>
              ) : !user ? (
                <div className="career-empty">
                  <p>登入後即可編輯求職偏好</p>
                  <button
                    className="career-button"
                    onClick={() => openModal('account')}
                  >
                    登入／註冊
                  </button>
                </div>
              ) : !privateCurrent || preferenceOwner !== activeUser ? (
                <div className="career-empty career-loading" aria-busy="true">正在載入求職偏好…</div>
              ) : (
                <form
                  className="career-preferences-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!user) return;
                    const owner = user.id;
                    setBusy(true);
                    setPreferenceError('');
                    try {
                      const updatedProfile = await api.saveProfile(
                        owner,
                        editingProfile,
                        draft,
                      );
                      if (identity.current === owner) {
                        setPrivateData((data) =>
                          data?.userId === owner
                            ? { ...data, profile: updatedProfile }
                            : data,
                        );
                        refreshData();
                        setPage(0);
                        trackWeb('preferences_saved');
                        setNotice('求職偏好已同步');
                        navigate(preferenceReturn.current);
                      }
                    } catch (e) {
                      setPreferenceError(message(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <fieldset className="career-pref-editor" disabled={busy}>
                    <PreferencesFields
                      draft={draft}
                      onChange={setDraft}
                      onError={setPreferenceError}
                    />
                  </fieldset>
                  <div className="career-preferences-actions">
                    {preferenceError && (
                      <p role="alert" className="career-inline-error">
                        {preferenceError}
                      </p>
                    )}
                    <button
                      className="career-button secondary"
                      type="button"
                      disabled={busy}
                      onClick={() => navigate(preferenceReturn.current)}
                    >
                      返回
                    </button>
                    <button
                      className="career-button"
                      type="submit"
                      disabled={busy}
                    >
                      {busy ? '儲存中…' : '完成更新'}
                      <Check size={17} />
                    </button>
                  </div>
                </form>
              )}
            </section>
          ) : currentCompany && !currentJob ? (
            <>
              <button
                className="career-back"
                onClick={() => switchView('companies')}
              >
                <ArrowLeft size={16} />
                所有公司
              </button>
              <section className="career-company-profile">
                <div className="career-company-banner">
                  <Image
                    width={1916}
                    height={821}
                    unoptimized
                    src="/career/workspace.png"
                    alt="辦公空間示意"
                  />
                  <span>辦公空間示意</span>
                </div>
                <div className="career-company-identity">
                  <Logo
                    id={currentCompany.id}
                    name={currentCompany.name}
                    large
                  />
                  <div>
                    <h1>{currentCompany.name}</h1>
                    <div className="career-meta">
                      {currentCompany.jobCount} 個開放職缺
                    </div>
                  </div>
                  <button
                    className="career-button secondary"
                    disabled={busy || (!!user && !privateCurrent)}
                    onClick={() => toggleFollow(currentCompany.id)}
                  >
                    {privateCurrent?.follows.includes(currentCompany.id)
                      ? '取消追蹤'
                      : '追蹤公司'}
                  </button>
                </div>
              </section>
              <div className="career-company-body">
                <aside className="career-panel career-about">
                  <h2>關於職缺</h2>
                  <p>
                    職缺來自 {currentCompany.name}{' '}
                    的官方招募頁。點選職缺可查看完整條件與申請連結。
                  </p>
                </aside>
                <section>{list()}</section>
              </div>
            </>
          ) : (
            <>
              {!currentJob && (
                <div
                  key={`${route.view}-${feed}`}
                  className="career-page-heading"
                >
                  <h1>
                    {route.view === 'companies'
                      ? '先找到你想加入的公司。'
                      : route.view === 'saved'
                        ? '留住心動的機會。'
                        : route.view === 'hidden'
                          ? '隱藏的職缺'
                          : route.view === 'internships'
                            ? '2027 台灣實習'
                            : route.view === 'newgrad'
                              ? '2027 New Grad'
                              : '找到值得換的下一份工作。'}
                  </h1>
                </div>
              )}
              {!recommended && (
                <form
                  className="career-search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setPage(0);
                    setSearch(query.trim());
                    if (currentJob) navigate({ view: 'jobs' });
                  }}
                >
                  <div>
                    <Search size={21} />
                    <input
                      aria-label="搜尋"
                      maxLength={120}
                      placeholder={
                        route.view === 'companies'
                          ? '搜尋公司名稱'
                          : '搜尋職稱或公司'
                      }
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    {query && (
                      <button
                        type="button"
                        aria-label="清除搜尋"
                        onClick={() => {
                          setQuery('');
                          setSearch('');
                          setPage(0);
                        }}
                      >
                        <X size={17} />
                      </button>
                    )}
                  </div>
                  <button className="career-button" type="submit">
                    搜尋
                  </button>
                </form>
              )}
              {!privateView && route.view !== 'companies' && (
                <div className="career-filter-row">
                  <Select
                    label="工作模式"
                    value={mode}
                    options={['工作模式', '辦公室', '混合辦公', '遠端']}
                    onChange={(v) => {
                      setMode(v);
                      setPage(0);
                    }}
                  />
                  <Select
                    label="工作類型"
                    value={type}
                    options={['全部類型', '正職', '實習']}
                    onChange={(v) => {
                      setType(v);
                      setPage(0);
                    }}
                  />
                  {(search || mode !== '工作模式' || type !== '全部類型') && (
                    <button className="career-text-link" onClick={reset}>
                      清除篩選
                    </button>
                  )}
                </div>
              )}
              {currentJob ? (
                <div className="career-detail-layout">
                  <aside className="career-detail-list">
                    {visible.map((j) => card(j, true))}
                  </aside>
                  <article
                    key={currentJob.id}
                    className="career-detail career-panel"
                  >
                    <button
                      className="career-back"
                      onClick={() =>
                        navigate({ view: route.view, company: route.company })
                      }
                    >
                      <ArrowLeft size={16} />
                      返回列表
                    </button>
                    <div className="career-detail-columns"><div className="career-detail-content">
                    <div className="career-detail-company">
                      <Logo
                        id={currentJob.company}
                        name={currentJob.companyName}
                      />
                      <strong>{currentJob.companyName}</strong>
                      <button
                        className="career-text-link"
                        onClick={() => {
                          reset();
                          setFeed('所有職缺');
                          navigate({
                            view: 'companies',
                            company: currentJob.company,
                          });
                        }}
                      >
                        查看公司
                        <ArrowRight size={15} />
                      </button>
                    </div>
                    <h1>{currentJob.title}</h1>
                    <div className="career-meta">
                      <MapPin size={16} />
                      {currentJob.location}
                      {currentJob.mode !== '未註明' && (
                        <>
                          <span>·</span>
                          <span>{currentJob.mode}</span>
                        </>
                      )}
                    </div>
                    <div className="career-detail-actions">
                      {currentJob.url && (
                        <a
                          className="career-button"
                          href={currentJob.url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => {
                            trackWeb('job_source_opened', { job_id: currentJob.id, source: analyticsSource });
                            if (user)
                              void api
                                .feedback(currentJob, 'apply_clicked')
                                .catch(() => {});
                          }}
                        >
                          前往公司官網
                          <ExternalLink size={17} />
                        </a>
                      )}
                      {saveButton(currentJob, true)}
                      {resumeButton(currentJob)}
                      <button
                        className="career-button secondary"
                        disabled={!!pendingJobs[currentJob.id] || (!!user && !privateCurrent)}
                        onClick={() => toggleHidden(currentJob)}
                      >
                        <EyeOff size={17} />
                        {hidden.some((j) => j.id === currentJob.id)
                          ? '恢復顯示'
                          : '不感興趣'}
                      </button>
                    </div>
                    {process.env.NEXT_PUBLIC_RESUME_ENABLED === '1' && <JobFitCheck key={`${currentJob.id}:${user?.id || 'guest'}`} job={currentJob} owner={user?.id || null} />}
                    {user && currentJob.reasons.length > 0 && (
                      <div className="career-reason">
                        <h3>
                          <Sparkles size={17} />
                          推薦原因
                        </h3>
                        {currentJob.reasons.map((r) => (
                          <p key={r}>{r}</p>
                        ))}
                      </div>
                    )}
                    <div className="career-description">
                      {currentJob.responsibilities.length > 0 && (
                        <>
                          <h2>工作內容</h2>
                          <ul>
                            {currentJob.responsibilities.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        </>
                      )}
                      <h2>職缺說明</h2>
                      <p>
                        {currentJob.description ||
                          '請前往公司官網查看完整內容。'}
                      </p>
                      {(
                        [
                          ['基本條件', currentJob.minimum],
                          ['加分條件', currentJob.preferred],
                        ] as const
                      ).map(
                        ([title, lines]) =>
                          lines.length > 0 && (
                            <section key={title}>
                              <h2>{title}</h2>
                              <ul>
                                {lines.map((line, i) => (
                                  <li key={i}>{line}</li>
                                ))}
                              </ul>
                            </section>
                          ),
                      )}
                    </div>
                    <p className="career-data-note">
                      最後確認：
                      {currentJob.date
                        ? new Date(currentJob.date).toLocaleDateString('zh-TW')
                        : '未提供'}
                      。招募狀態請以企業官網為準。
                    </p>
                    </div>
                    <SkillAnalysis
                      onUpgrade={() => navigate({ view: 'upgrade' })}
                      key={`${user?.id}-${currentJob.id}-${currentProfile?.updated_at}`}
                      owner={user?.id ?? null}
                      jobId={currentJob.id}
                      profileVersion={currentProfile?.updated_at ?? undefined}
                      onLogin={() => openModal('account')}
                      onPreferences={preferences}
                    />
                    </div>
                  </article>
                </div>
              ) : route.view === 'companies' ? (
                <>
                  <div className="career-results-heading">
                    <h2>
                      全部公司 <span>{companyList.length}</span>
                    </h2>
                    <Select
                      label="公司排序"
                      value={sort}
                      options={['名稱排序', '職缺數量']}
                      onChange={setSort}
                    />
                  </div>
                  {companyError ? (
                    <div className="career-empty" role="alert">
                      <p>{companyError}</p>
                      <button
                        className="career-button secondary"
                        onClick={() => refreshData()}
                      >
                        重試
                      </button>
                    </div>
                  ) : (
                    <div className="career-company-grid">
                      {companyList.map((c, i) => (
                        <article
                          className={`career-company-card cover-${i % 6}`}
                          key={c.id}
                        >
                          <button
                            className="career-company-target"
                            aria-label={`查看公司：${c.name}`}
                            onClick={() => {
                              reset();
                              navigate({ view: 'companies', company: c.id });
                            }}
                          />
                          <div className="career-cover">
                            <Image
                              width={1916}
                              height={821}
                              unoptimized
                              src="/career/workspace.png"
                              alt="辦公空間示意"
                            />
                            <span>空間示意</span>
                          </div>
                          <div className="career-company-card-body">
                            <Logo id={c.id} name={c.name} />
                            <span className="career-company-name">
                              {c.name}
                            </span>
                            <div className="career-meta">
                              {c.jobCount} 個開放職缺
                            </div>
                            <div className="career-company-card-actions">
                              <span
                                className="career-text-link"
                                aria-hidden="true"
                              >
                                查看職缺 <ArrowRight size={17} />
                              </span>
                              <button
                                className="career-button secondary career-company-follow"
                                disabled={busy || (!!user && !privateCurrent)}
                                aria-label={`${privateCurrent?.follows.includes(c.id) ? '取消追蹤' : '追蹤'} ${c.name}`}
                                onClick={() => toggleFollow(c.id)}
                              >
                                {privateCurrent?.follows.includes(c.id)
                                  ? '取消追蹤'
                                  : '追蹤公司'}
                              </button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                  {!companyReady && (
                    <div className="career-empty">正在載入公司…</div>
                  )}
                  {companyReady && !companyList.length && !companyError && (
                    <div className="career-empty">沒有符合的公司</div>
                  )}
                </>
              ) : (
                <div className="career-feed-layout">
                  <section>{list()}</section>
                  <aside className="career-right">
                    <ResumeAllowance userId={user?.id ?? null} onLogin={() => openModal('account')} />
                    <section className="career-panel career-preferences">
                      <div>
                        <h2>{user ? '我的求職方向' : '你的下一步'}</h2>
                        <button
                          className="career-icon-button"
                          aria-label="編輯偏好"
                          onClick={preferences}
                        >
                          <Settings2 size={18} />
                        </button>
                      </div>
                      {user ? (
                        <>
                          <p>
                            <BriefcaseBusiness size={19} />
                            {prefs.roles.join('、') || '尚未設定職務'}
                          </p>
                          <p>
                            <MapPin size={19} />
                            {prefs.cities.join('、') || '尚未設定地點'}
                          </p>
                          <p>
                            <SlidersHorizontal size={19} />
                            {prefs.skills.join('、') || '尚未設定技能'}
                          </p>
                          <button
                            className="career-text-link"
                            onClick={preferences}
                          >
                            調整偏好
                            <ArrowRight size={15} />
                          </button>
                        </>
                      ) : (
                        <button
                          className="career-button"
                          onClick={() => openModal('account')}
                        >
                          登入查看推薦
                        </button>
                      )}
                    </section>
                    {user && profileReady && (() => {
                      // Optional answers that sharpen recommendations, next to the 3 required ones.
                      const optional = [
                        { label: '核心技能', done: prefs.skills.length > 0 },
                        { label: '正職年資', done: !!prefs.experience },
                        { label: '工作模式', done: !!prefs.workMode },
                        { label: '偏好產業', done: prefs.industries.length > 0 },
                      ];
                      const missing = optional.filter((item) => !item.done);
                      if (!missing.length) return null;
                      const done = 3 + optional.length - missing.length;
                      return (
                        <section className="career-panel career-improve" aria-labelledby="career-improve-title">
                          <div>
                            <h2 id="career-improve-title">讓推薦更準</h2>
                            <span>{done} / {3 + optional.length}</span>
                          </div>
                          <span className="career-improve-bar" aria-hidden="true">
                            <span style={{ width: `${(done / (3 + optional.length)) * 100}%` }} />
                          </span>
                          <ul>
                            {missing.map((item) => (
                              <li key={item.label}>
                                <button onClick={preferences}>
                                  {item.label}
                                  <ArrowRight size={15} aria-hidden="true" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        </section>
                      );
                    })()}
                  </aside>
                </div>
              )}
            </>
          )}
          <footer className="career-footer">
            <span>不幹了 · 企業官方職缺</span>

          </footer>
        </div>
      </main>
      <dialog
        ref={dialog}
        className="career-dialog"
        aria-labelledby="career-dialog-title"
      >
        <div className="career-dialog-heading">
          <h2 id="career-dialog-title">
            {modal === 'hide'
              ? '不感興趣的原因'
              : user
                ? '我的帳號'
                : '登入／註冊不幹了'}
          </h2>
          <button
            className="career-icon-button"
            aria-label="關閉"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        {modal === 'account' ? (
          <div className="career-account-options">
            {user ? (
              <>
                <p>{user.email}</p>
                <button className="career-button" onClick={preferences}>
                  求職偏好
                </button>
                <button
                  className="career-button secondary"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const { error } = await api
                      .client()
                      .auth.signOut({ scope: 'local' });
                    setBusy(false);
                    if (error) setDialogError('登出失敗，請重試。');
                    else {
                      setFeed('所有職缺');
                      navigate({ view: 'jobs' });
                      dialog.current?.close();
                    }
                  }}
                >
                  登出
                </button>
              </>
            ) : null}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (hideTarget) void action(hideTarget, 'hide', hideReason);
            }}
          >
            <label>
              原因
              <select
                value={hideReason}
                onChange={(e) => setHideReason(e.target.value)}
              >
                {[
                  ['wrong_role', '職務不符合'],
                  ['wrong_skills', '技能不符合'],
                  ['wrong_location', '地點不符合'],
                  ['wrong_seniority', '年資不符合'],
                  ['wrong_company', '公司不符合'],
                  ['other', '其他'],
                ].map(([v, title]) => (
                  <option key={v} value={v}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <button className="career-button" disabled={busy} type="submit">
              隱藏職缺
            </button>
          </form>
        )}
        {dialogError && (
          <p role="alert" className="career-inline-error">
            {dialogError}
          </p>
        )}
      </dialog>
      <output className="career-toast" aria-live="polite">
        {notice && <span>{notice}</span>}
      </output>
    </div>
  );
}
