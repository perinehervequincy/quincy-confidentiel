export const CONTEXT_GUARD_VERSION = "0.1.0";

const NAME_TYPES = new Set([
    "GIVENNAME",
    "SURNAME"
]);

function validateText(text) {

    if (typeof text !== "string" ||
        text.length > 1000000) {

        throw new Error("INVALID_TEXT");
    }
}

export function alignTokens(text, tokens) {

    validateText(text);

    if (!Array.isArray(tokens)) {
        throw new Error("INVALID_TOKENS");
    }

    let cursor = 0;
    const aligned = [];

    for (const token of tokens) {

        const fragment = String(
            token.word ?? ""
        ).trim();

        if (!fragment) continue;

        while (
            cursor < text.length &&
            /\s/u.test(text[cursor])
        ) {
            cursor++;
        }

        if (!text.startsWith(fragment, cursor)) {

            return {
                ok: false,
                reason: "TOKEN_ALIGNMENT_FAILED",
                tokens: [],
                human_review_required: true
            };
        }

        aligned.push({
            index: token.index,
            entity: token.entity ?? "O",
            score: Number(token.score ?? 0),
            start: cursor,
            end: cursor + fragment.length
        });

        cursor += fragment.length;
    }

    if (text.slice(cursor).trim() !== "") {

        return {
            ok: false,
            reason: "INCOMPLETE_ALIGNMENT",
            tokens: [],
            human_review_required: true
        };
    }

    return {
        ok: true,
        tokens: aligned,
        human_review_required: true
    };
}

export function technicalRanges(text) {

    validateText(text);

    const patterns = [
        /\b(?:erreur|error|HRESULT|code erreur)(?:[ \t]+(?:DNS|DHCP|Windows|Linux|SMB|VPN|TCP|IP|LDAP|Kerberos|NTFS|RPC|Active Directory|r[eé]seau|network|Outlook|Exchange|Teams|Microsoft 365)){0,2}[ \t]*[:=]?[ \t]*(0x[a-f0-9]{8})\b/giu,
        /\bHTTP\s+(400|401|403|404|408|429|500|502|503|504)\b/giu
    ];

    const ranges = [];

    for (const pattern of patterns) {

        for (const match of text.matchAll(pattern)) {

            const value = match[1];

            const start =
                match.index +
                match[0].lastIndexOf(value);

            ranges.push({
                type: "TECHNICAL_CODE",
                start,
                end: start + value.length
            });
        }
    }

    return ranges;
}

function expandWord(text, start, end) {

    const pattern = /[\p{L}\p{M}\p{N}]+/gu;

    for (const match of text.matchAll(pattern)) {

        const a = match.index;
        const b = a + match[0].length;

        if (a < end && b > start) {

            start = Math.min(start, a);
            end = Math.max(end, b);
        }
    }

    return { start, end };
}

export function reconstructEntities(
    text,
    alignedTokens,
    options = {}
) {

    validateText(text);

    if (!Array.isArray(alignedTokens)) {
        throw new Error("INVALID_ALIGNED_TOKENS");
    }

    const threshold = options.threshold ?? 0.60;

    if (!Number.isFinite(threshold) ||
        threshold < 0 ||
        threshold > 1) {

        throw new Error("INVALID_THRESHOLD");
    }

    const technical = technicalRanges(text);
    const findings = [];

    for (const token of alignedTokens) {

        if (!Number.isSafeInteger(token.start) ||
            !Number.isSafeInteger(token.end) ||
            token.start < 0 ||
            token.end > text.length ||
            token.end <= token.start) {

            throw new Error("INVALID_TOKEN_RANGE");
        }

        if (token.entity === "O" ||
            !Number.isFinite(token.score) ||
            token.score < threshold) {

            continue;
        }

        const type = String(token.entity)
            .replace(/^[BI]-/, "");

        let { start, end } = token;

        if (
            NAME_TYPES.has(type) ||
            type === "ZIPCODE" ||
            type === "CITY" ||
            type === "STREET"
        ) {

            ({ start, end } = expandWord(
                text, start, end
            ));
        }

        const isTechnical = technical.some(
            range =>
                start >= range.start &&
                end <= range.end
        );

        if (isTechnical) continue;

        findings.push({
            type: "NER_" + type,
            severity: "high",
            source: "ner",
            score: token.score,
            start,
            end
        });
    }

    findings.sort(
        (a, b) => a.start - b.start ||
                  a.end - b.end
    );

    const merged = [];

    for (const finding of findings) {

        const previous = merged.at(-1);

        const sameType =
            previous?.type === finding.type;

        const overlap =
            previous &&
            finding.start <= previous.end;

        const whitespace =
            previous &&
            finding.start > previous.end &&
            /^[ \t]+$/.test(
                text.slice(
                    previous.end,
                    finding.start
                )
            );

        if (sameType && (overlap || whitespace)) {

            previous.end = Math.max(
                previous.end,
                finding.end
            );

            previous.score = Math.max(
                previous.score,
                finding.score
            );

        } else {

            merged.push({ ...finding });
        }
    }

    return merged;
}

export function completeNameCandidates(
    text,
    findings
) {

    validateText(text);

    const candidates = [];

    for (const finding of findings) {

        if (finding.type !== "NER_GIVENNAME") {
            continue;
        }

        const remaining = text.slice(
            finding.end,
            finding.end + 100
        );

        const match = remaining.match(
            /^[ \t]+(\p{Lu}[\p{Ll}\p{M}]{1,39}(?:[-']\p{Lu}?[\p{Ll}\p{M}]+)?)(?![\p{L}\p{M}\p{N}])/u
        );

        if (!match) continue;

        const start =
            finding.end +
            match[0].lastIndexOf(match[1]);

        const end = start + match[1].length;

        const alreadyDetected = findings.some(
            f => f.start < end && f.end > start
        );

        if (alreadyDetected) continue;

        candidates.push({
            type: "NER_NAME_CANDIDATE",
            severity: "high",
            source: "context",
            confidence: "candidate",
            start,
            end
        });
    }

    return candidates;
}

export function scanContext(text, tokens, options = {}) {

    const alignment = alignTokens(text, tokens);

    if (!alignment.ok) {

        return {
            version: CONTEXT_GUARD_VERSION,
            ok: false,
            reason: alignment.reason,
            findings: [],
            human_review_required: true,
            safe_to_export_automatically: false
        };
    }

    const entities = reconstructEntities(
        text,
        alignment.tokens,
        options
    );

    const candidates = completeNameCandidates(
        text,
        entities
    );

    const findings = [
        ...entities,
        ...candidates
    ].sort((a, b) => a.start - b.start);

    return {
        version: CONTEXT_GUARD_VERSION,
        ok: true,
        count: findings.length,
        findings,
        human_review_required: true,
        safe_to_export_automatically: false
    };
}