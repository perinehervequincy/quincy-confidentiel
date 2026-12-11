import { scanText } from "./privacy-engine.mjs";
import { scanSecrets } from "./Detectors/secret-guard.mjs";

export const UNIFIED_VERSION = "0.1.0";

const severityRank = {
    medium: 1,
    high: 2,
    critical: 3
};

export function scanUnified(text) {

    const privacy = scanText(text);
    const secrets = scanSecrets(text);

    const findings = [
        ...privacy.findings,
        ...secrets.findings
    ].map(f => ({
        type: f.type,
        types: [...(f.types ?? [f.type])],
        severity: f.severity,
        start: f.start,
        end: f.end,
        length: f.end - f.start
    }));

    findings.sort((a, b) =>
        a.start - b.start ||
        b.end - a.end ||
        severityRank[b.severity] -
        severityRank[a.severity]
    );

    const merged = [];

    for (const finding of findings) {

        const previous = merged.at(-1);

        if (previous && finding.start < previous.end) {

            previous.end = Math.max(
                previous.end, finding.end
            );

            previous.length =
                previous.end - previous.start;

            previous.types = [
                ...new Set([
                    ...previous.types,
                    ...finding.types
                ])
            ];

            if (
                severityRank[finding.severity] >
                severityRank[previous.severity]
            ) {
                previous.type = finding.type;
                previous.severity = finding.severity;
            }

        } else {

            merged.push(finding);
        }
    }

    return {
        version: UNIFIED_VERSION,
        count: merged.length,
        findings: merged,
        human_review_required: true,
        safe_to_export_automatically: false
    };
}

export function redactUnified(text) {

    const scan = scanUnified(text);

    let result = text;

    for (const item of [...scan.findings].reverse()) {

        result =
            result.slice(0, item.start) +
            "[MASQUE_" + item.type + "]" +
            result.slice(item.end);
    }

    return {
        text: result,
        count: scan.count,
        findings: scan.findings,
        human_review_required: true
    };
}