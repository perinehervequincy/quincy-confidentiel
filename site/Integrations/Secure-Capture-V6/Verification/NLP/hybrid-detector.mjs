import { scanUnified } from "../Core/privacy-unified.mjs";
import { scanContext } from "../Core/Detectors/context-guard.mjs";

export const HYBRID_VERSION = "0.1.0";

const severityRank = {
    low: 0,
    medium: 1,
    high: 2,
    critical: 3
};

export function mergeFindings(findings) {

    const sorted = findings.map(f => ({
        type: f.type,
        types: [...new Set(f.types ?? [f.type])],
        severity: f.severity,
        sources: [...new Set(f.sources ?? [f.source ?? "rules"])],
        start: f.start,
        end: f.end
    })).sort((a, b) =>
        a.start - b.start || b.end - a.end
    );

    const merged = [];

    for (const f of sorted) {

        const previous = merged.at(-1);

        if (previous && f.start < previous.end) {

            previous.end = Math.max(
                previous.end, f.end
            );

            previous.types = [...new Set([
                ...previous.types,
                ...f.types
            ])];

            previous.sources = [...new Set([
                ...previous.sources,
                ...f.sources
            ])];

            if (
                (severityRank[f.severity] ?? 0) >
                (severityRank[previous.severity] ?? 0)
            ) {
                previous.severity = f.severity;
                previous.type = f.type;
            }

        } else {

            merged.push(f);
        }
    }

    return merged.map(f => ({
        ...f,
        length: f.end - f.start
    }));
}

export async function scanHybrid(
    text,
    classifier,
    options = {}
) {

    if (
        typeof text !== "string" ||
        text.length > 1000000
    ) {
        throw new Error("INVALID_TEXT");
    }

    const rules = scanUnified(text);

    let context = {
        ok: false,
        findings: []
    };

    let nlpStatus = "unavailable";

    if (!text.trim()) {

        nlpStatus = "empty";

    } else if (text.length > 1000) {

        nlpStatus = "chunking_required";

    } else if (typeof classifier === "function") {

        try {

            const tokens = await classifier(text, {
                aggregation_strategy: "none",
                ignore_labels: []
            });

            context = scanContext(
                text,
                tokens,
                options
            );

            nlpStatus = context.ok
                ? "completed"
                : "alignment_failed";

        } catch {

            nlpStatus = "analysis_failed";
        }
    }

    const findings = mergeFindings([
        ...rules.findings.map(f => ({
            ...f,
            source: "rules"
        })),
        ...context.findings
    ]);

    return {
        version: HYBRID_VERSION,
        count: findings.length,
        findings,
        nlp_status: nlpStatus,
        nlp_complete: [
            "completed", "empty"
        ].includes(nlpStatus),
        human_review_required: true,
        safe_to_export_automatically: false
    };
}

export function redactHybrid(text, result) {

    if (typeof text !== "string" ||
        !Array.isArray(result?.findings)) {
        throw new Error("INVALID_RESULT");
    }

    let output = text;
    let boundary = text.length;

    const findings = [...result.findings]
        .sort((a, b) => b.start - a.start);

    for (const f of findings) {

        if (
            !Number.isSafeInteger(f.start) ||
            !Number.isSafeInteger(f.end) ||
            f.start < 0 ||
            f.end <= f.start ||
            f.end > boundary
        ) {
            throw new Error("INVALID_RANGE");
        }

        output =
            output.slice(0, f.start) +
            "[MASQUE]" +
            output.slice(f.end);

        boundary = f.start;
    }

    return {
        text: output,
        count: result.count,
        nlp_status: result.nlp_status,
        human_review_required: true,
        safe_to_export_automatically: false
    };
}