import { searchAnswers, searchDocument, } from "./job_search.mjs";
export const RECOMMENDED_LIMIT = 10;
export function compareSkills(profile, feature, taxonomy) {
    const required = [...new Set(feature.skill_ids)];
    if (!required.length || profile.hasSkills === false || (!profile.skillIds.length && profile.hasSkills !== true))
        return null;
    const owned = new Set(profile.skillIds);
    const labels = new Map(taxonomy.filter((term) => term.kind === "skill")
        .map((term) => [term.id, term.label_zh || term.label_en || term.id]));
    const matchedIds = required.filter((id) => owned.has(id));
    const missingIds = required.filter((id) => !owned.has(id));
    return {
        matched: matchedIds.length,
        total: required.length,
        score: matchedIds.length / required.length,
        matched_skills: matchedIds.map((id) => labels.get(id) ?? id),
        missing_skills: missingIds.map((id) => labels.get(id) ?? id),
    };
}
export function canonicalizeProfile(profile, taxonomy) {
    const roleIds = mapValues(profile.target_roles, "role", taxonomy);
    const skillIds = mapValues(profile.core_skills, "skill", taxonomy);
    const industryIds = mapValues(profile.preferred_industries, "industry", taxonomy);
    const cityIds = mapValues(profile.preferred_cities.filter((value) => value !== "不限地點"), "city", taxonomy);
    const workMode = profile.preferred_work_mode === "remote_first"
        ? "remote"
        : profile.preferred_work_mode === "hybrid"
            ? "hybrid"
            : profile.preferred_work_mode === "onsite"
                ? "onsite"
                : null;
    const jobSearch = searchAnswers(profile.job_search);
    const experienceYears = experienceRangeYears(jobSearch.career_change === "yes"
        ? typeof jobSearch.related_experience === "string"
            ? jobSearch.related_experience
            : null
        : profile.experience_range);
    const normalized = {
        current_title: clean(profile.current_title),
        experience_range: profile.experience_range,
        current_city: clean(profile.current_city),
        core_skills: sortedUnique(profile.core_skills),
        target_roles: sortedUnique(profile.target_roles),
        preferred_cities: sortedUnique(profile.preferred_cities),
        preferred_industries: sortedUnique(profile.preferred_industries),
        preferred_work_mode: profile.preferred_work_mode,
    };
    const document = [
        `Current role: ${normalized.current_title ?? "not specified"}`,
        `Experience: ${normalized.experience_range ?? "not specified"}`,
        `Current city: ${normalized.current_city ?? "not specified"}`,
        `Target roles: ${normalized.target_roles.join(", ")}`,
        `Core skills: ${normalized.core_skills.join(", ")}`,
        `Preferred cities: ${normalized.preferred_cities.join(", ")}`,
        `Preferred industries: ${normalized.preferred_industries.join(", ")}`,
        `Preferred work mode: ${normalized.preferred_work_mode ?? "not specified"}`,
        searchDocument(jobSearch),
    ].filter(Boolean).join("\n");
    return {
        document,
        roleIds,
        skillIds,
        industryIds,
        cityIds,
        workMode,
        experienceYears,
        jobSearch,
        hasSkills: profile.core_skills.length > 0,
        sparse: !profile.current_title || !profile.current_city || !profile.experience_range ||
            !profile.core_skills.length || !profile.preferred_industries.length || !profile.preferred_work_mode,
        available: {
            skills: profile.core_skills.length > 0,
            industry: profile.preferred_industries.length > 0,
            city: cityIds.length > 0,
            workMode: profile.preferred_work_mode != null,
            experience: experienceYears != null,
        },
    };
}
export async function sha256Hex(value) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
}
export function scoreCandidate(input) {
    const semantic = input.semanticSimilarity == null
        ? 0.5
        : clamp01(input.semanticSimilarity);
    const role = categoricalScore(input.profile.roleIds, input.feature.role_ids);
    const skills = skillScore(input.profile.skillIds, input.feature.skill_ids);
    const cityMatch = categoricalScore(input.profile.cityIds, input.feature.city_ids);
    const city = cityMatch === 0 && input.profile.jobSearch?.relocation === "yes" &&
        input.profile.jobSearch?.city_requirement !== "required"
        ? 0.5
        : cityMatch;
    const industry = categoricalScore(input.profile.industryIds, input.feature.industry_ids);
    const workMode = softScalarScore(input.profile.workMode, input.feature.inferred_work_mode);
    const experience = experienceScore(input.profile.experienceYears, input.feature.min_experience_years);
    const freshness = freshnessScore(input.postedAt ?? input.firstSeenAt, input.now);
    const parts = {
        semantic,
        role,
        skills,
        city,
        industry,
        workMode,
        experience,
        freshness,
    };
    const available = input.profile.available ?? {
        skills: input.profile.skillIds.length > 0,
        industry: input.profile.industryIds.length > 0,
        city: input.profile.cityIds.length > 0,
        workMode: input.profile.workMode != null,
        experience: input.profile.experienceYears != null,
    };
    const axes = [
        [semantic, .40, true], [role, .20, true],
        [skills, .15, available.skills], [city, .08, available.city],
        [industry, .07, available.industry], [workMode, .05, available.workMode],
        [experience, .03, available.experience], [freshness, .02, true],
    ];
    const active = axes.filter(([, , present]) => present);
    const weighted = active.reduce((sum, [value, weight]) => sum + value * weight, 0) /
        active.reduce((sum, [, weight]) => sum + weight, 0);
    return {
        score: Math.max(0, weighted + clamp(input.feedbackAdjustment ?? 0, -0.08, 0.05)),
        parts,
    };
}
export function feedbackAdjustment(candidateCompanyId, candidate, saved, hidden) {
    const savedMatch = saved.some(({ feature }) => overlaps(candidate.role_ids, feature.role_ids) ||
        overlaps(candidate.skill_ids, feature.skill_ids) ||
        overlaps(candidate.industry_ids, feature.industry_ids));
    let penalty = 0;
    for (const source of hidden) {
        const applies = source.reason === "wrong_company"
            ? candidateCompanyId === source.companyId
            : source.reason === "wrong_role"
                ? overlaps(candidate.role_ids, source.feature.role_ids)
                : source.reason === "wrong_skills"
                    ? overlaps(candidate.skill_ids, source.feature.skill_ids)
                    : source.reason === "wrong_location"
                        ? overlaps(candidate.city_ids, source.feature.city_ids)
                        : source.reason === "wrong_seniority"
                            ? candidate.seniority != null &&
                                candidate.seniority === source.feature.seniority
                            : false;
        if (applies)
            penalty = -0.08;
    }
    return clamp((savedMatch ? 0.05 : 0) + penalty, -0.08, 0.05);
}
export function recommendationReasons(profile, feature, taxonomy, freshness) {
    const labels = new Map(taxonomy.map((term) => [term.id, term.label_zh]));
    const roleMatches = intersection(profile.roleIds, feature.role_ids);
    const skillMatches = intersection(profile.skillIds, feature.skill_ids).slice(0, 2);
    const cityMatches = intersection(profile.cityIds, feature.city_ids);
    const industryMatches = intersection(profile.industryIds, feature.industry_ids);
    const reasons = [];
    if (roleMatches.length) {
        const values = roleMatches.map((id) => labels.get(id) ?? id);
        reasons.push({
            code: "role",
            message: `符合你的${values[0]}方向`,
            matched_values: values,
        });
    }
    if (skillMatches.length) {
        const values = skillMatches.map((id) => labels.get(id) ?? id);
        reasons.push({
            code: "skills",
            message: `技能符合：${values.join("、")}`,
            matched_values: values,
        });
    }
    if (cityMatches.length) {
        const values = cityMatches.map((id) => labels.get(id) ?? id);
        reasons.push({
            code: "city",
            message: `偏好城市：${values[0]}`,
            matched_values: values,
        });
    }
    if (industryMatches.length) {
        const values = industryMatches.map((id) => labels.get(id) ?? id);
        reasons.push({
            code: "industry",
            message: `符合偏好產業：${values[0]}`,
            matched_values: values,
        });
    }
    if (profile.workMode && profile.workMode === feature.inferred_work_mode) {
        const label = profile.workMode === "remote"
            ? "遠端"
            : profile.workMode === "hybrid"
                ? "混合"
                : "現場";
        reasons.push({
            code: "work_mode",
            message: `工作模式符合：${label}`,
            matched_values: [label],
        });
    }
    if (!reasons.length && freshness > 0.65) {
        reasons.push({
            code: "fresh",
            message: "近期刊登職缺",
            matched_values: [],
        });
    }
    return (profile.sparse ? reasons.filter((reason) => reason.code === "role" || reason.code === "city") : reasons).slice(0, 2);
}
export function selectRecommendations(candidates, options) {
    const explorationSeed = options.explorationSeed;
    const ordered = [...candidates].sort((a, b) => b.score - a.score || a.jobId.localeCompare(b.jobId));
    const top = pickWithCompanyCap(ordered, 8, new Map());
    const companyCounts = countsByCompany(top);
    const chosen = new Set(top.map((candidate) => candidate.jobId));
    const exploration = ordered
        .filter((candidate) => !chosen.has(candidate.jobId))
        .sort((a, b) => {
        const aValue = a.freshness * 0.7 +
            stableUnit(`${explorationSeed}:${a.jobId}`) * 0.3;
        const bValue = b.freshness * 0.7 +
            stableUnit(`${explorationSeed}:${b.jobId}`) * 0.3;
        return bValue - aValue || a.jobId.localeCompare(b.jobId);
    });
    return [...top, ...pickWithCompanyCap(exploration, 2, companyCounts)];
}
export function encodeCursor(cursor) {
    return toBase64Url(JSON.stringify(cursor));
}
export function decodeCursor(value) {
    if (!value)
        return null;
    try {
        const parsed = JSON.parse(fromBase64Url(value));
        if (typeof parsed !== "object" || parsed == null ||
            typeof parsed.time !== "string" ||
            Number.isNaN(Date.parse(parsed.time)) ||
            typeof parsed.id !== "string" || !parsed.id)
            throw new Error("invalid cursor");
        return { time: parsed.time, id: parsed.id };
    }
    catch {
        throw new TypeError("cursor is invalid");
    }
}
export function isFeedSection(value) {
    return value === "recommended" || value === "latest" ||
        value === "saved" || value === "hidden";
}
function mapValues(values, kind, taxonomy) {
    const wanted = new Set(values.map(normalize));
    return taxonomy
        .filter((term) => term.kind === kind)
        .filter((term) => [term.label_zh, term.label_en, ...term.aliases]
        .some((alias) => wanted.has(normalize(alias))))
        .map((term) => term.id)
        .sort();
}
function categoricalScore(preferred, offered) {
    if (!preferred.length || !offered.length)
        return 0.5;
    return overlaps(preferred, offered) ? 1 : 0;
}
function skillScore(preferred, offered) {
    if (!preferred.length || !offered.length)
        return 0.5;
    return Math.min(intersection(preferred, offered).length / 3, 1);
}
function softScalarScore(preferred, offered) {
    if (!preferred || !offered)
        return 0.5;
    return preferred === offered ? 1 : 0;
}
function experienceScore(userYears, minimumYears) {
    if (userYears == null || minimumYears == null)
        return 0.5;
    return userYears >= minimumYears ? 1 : 0;
}
function experienceRangeYears(value) {
    return value === "none"
        ? 0
        : value === "less_than_one"
            ? 0.5
            : value === "one_to_two" || value === "zero_to_two"
                ? 2
                : value === "three_to_five"
                    ? 5
                    : value === "six_to_ten"
                        ? 10
                        : value === "more_than_ten"
                            ? 12
                            : null;
}
function freshnessScore(value, now) {
    const timestamp = Date.parse(value);
    if (Number.isNaN(timestamp))
        return 0.5;
    const days = Math.max(0, (now.getTime() - timestamp) / 86_400_000);
    return Math.exp(-days / 30);
}
function pickWithCompanyCap(candidates, limit, counts) {
    const selected = [];
    for (const candidate of candidates) {
        if ((counts.get(candidate.companyId) ?? 0) >= 2)
            continue;
        selected.push(candidate);
        counts.set(candidate.companyId, (counts.get(candidate.companyId) ?? 0) + 1);
        if (selected.length === limit)
            break;
    }
    return selected;
}
function countsByCompany(values) {
    const counts = new Map();
    for (const value of values) {
        counts.set(value.companyId, (counts.get(value.companyId) ?? 0) + 1);
    }
    return counts;
}
function intersection(left, right) {
    const rightValues = new Set(right);
    return left.filter((value) => rightValues.has(value));
}
function overlaps(left, right) {
    return intersection(left, right).length > 0;
}
function sortedUnique(values) {
    return [
        ...new Set(values.map(clean).filter((value) => value != null)),
    ].sort();
}
function normalize(value) {
    return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}
function clean(value) {
    const result = value?.trim().replace(/\s+/g, " ") ?? "";
    return result || null;
}
function stableUnit(value) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) / 0xffffffff;
}
function clamp01(value) {
    return clamp(value, 0, 1);
}
function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}
function toBase64Url(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = "";
    for (const byte of bytes)
        binary += String.fromCharCode(byte);
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
function fromBase64Url(value) {
    const padded = value.replaceAll("-", "+").replaceAll("_", "/") +
        "=".repeat((4 - value.length % 4) % 4);
    const binary = atob(padded);
    return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}
