/**
 * Extract only career evidence from the user's base resume. In particular, the
 * job snapshot and tailoring notes are excluded so opening a job in the resume
 * editor cannot make that same job look like a stronger organic match.
 */
export function resumeSignals(body, taxonomy) {
    const document = parseDocument(body);
    if (!document || document.demo === true)
        return null;
    const resume = record(document.base) ?? record(document.resume);
    if (!resume)
        return null;
    const evidence = [];
    addText(evidence, resume.summary);
    addText(evidence, resume.skills);
    if (Array.isArray(resume.entries)) {
        for (const value of resume.entries.slice(0, 100)) {
            const entry = record(value);
            if (!entry || entry.included === false)
                continue;
            addText(evidence, entry.title);
            addText(evidence, entry.organization);
            if (!Array.isArray(entry.bullets))
                continue;
            for (const value of entry.bullets.slice(0, 100)) {
                addText(evidence, record(value)?.text);
            }
        }
    }
    const text = normalize(evidence.join("\n")).slice(0, 60_000);
    if (!text)
        return null;
    return {
        roleIds: matchingIds(text, taxonomy, "role"),
        skillIds: matchingIds(text, taxonomy, "skill"),
    };
}
/** A bounded, positive-only rerank. Existing recommendation axes remain intact. */
export function resumeMatchBoost(signals, feature) {
    if (!signals)
        return 0;
    const roleMatch = intersects(signals.roleIds, feature.role_ids) ? 0.04 : 0;
    const required = new Set(feature.skill_ids);
    const matchedSkills = signals.skillIds.filter((id) => required.has(id)).length;
    const skillMatch = required.size
        ? Math.min(matchedSkills / Math.min(required.size, 4), 1) * 0.06
        : 0;
    return Math.min(roleMatch + skillMatch, 0.1);
}
function parseDocument(value) {
    if (typeof value === "string") {
        try {
            return record(JSON.parse(value));
        }
        catch {
            return null;
        }
    }
    return record(value);
}
function matchingIds(text, taxonomy, kind) {
    const padded = ` ${text} `;
    return taxonomy.filter((term) => term.kind === kind).filter((term) => [term.label_zh, term.label_en, ...term.aliases].some((alias) => {
        const needle = normalize(alias);
        if (needle.length < 2)
            return false;
        return /[^\x00-\x7F]/.test(needle)
            ? text.includes(needle)
            : padded.includes(` ${needle} `);
    })).map((term) => term.id).sort();
}
function normalize(value) {
    return value.normalize("NFKC").toLocaleLowerCase("en-US")
        .replace(/[^\p{L}\p{N}+#.]+/gu, " ").trim();
}
function record(value) {
    return value != null && typeof value === "object" && !Array.isArray(value)
        ? value
        : null;
}
function addText(values, value) {
    if (typeof value === "string" && value.trim())
        values.push(value);
}
function intersects(left, right) {
    const values = new Set(left);
    return right.some((value) => values.has(value));
}
