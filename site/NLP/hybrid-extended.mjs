import { scanUnified } from "../Core/privacy-unified.mjs";
import { scanContext } from "../Core/Detectors/context-guard.mjs";
import { mergeFindings } from "./hybrid-detector.mjs";

import {
    chunkText,
    restoreFindingOffsets
} from "./text-chunker.mjs";

export const EXTENDED_VERSION = "0.1.0";

export async function scanExtended(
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

    const findings = rules.findings.map(f => ({
        ...f,
        source: "rules"
    }));

    const chunks = chunkText(text, {
        maxLength: 400,
        overlap: 100
    });

    let completed = 0;
    let failed = 0;
    let skipped = 0;

    const errors = [];

    for (const chunk of chunks) {

        if (!chunk.text.trim()) {
            completed++;
            continue;
        }

        if (
            typeof classifier !== "function" ||
            (
                typeof classifier.tokenizer !== "function" &&
                typeof classifier.tokenizer?._call !== "function"
            )
        ) {
            skipped++;
            continue;
        }

        try {

            const tokenize =
                typeof classifier.tokenizer === "function"
                    ? ((...args) => classifier.tokenizer(...args))
                    : classifier.tokenizer._call.bind(
                        classifier.tokenizer
                    );

            const encoded = await tokenize(
                [chunk.text],
                {
                    padding: false,
                    truncation: false
                }
            );

            const ids = encoded.input_ids[0].tolist();

            if (ids.length > 512) {
                throw new Error("TOKEN_LIMIT");
            }

            const tokens = await classifier(
                chunk.text,
                {
                    aggregation_strategy: "none",
                    ignore_labels: []
                }
            );

            const result = scanContext(
                chunk.text,
                tokens,
                options
            );

            if (!result.ok) {
                throw new Error("ALIGNMENT_FAILED");
            }

            findings.push(
                ...restoreFindingOffsets(
                    result.findings,
                    chunk
                )
            );

            completed++;

        } catch (error) {

            console.error(
                "[QUINCY NLP DEBUG]",
                "Segment:", chunk.index,
                "Type:", error.name,
                "Erreur:", error.message,
                error.stack
            );

            failed++;

            const allowed = [
                "TOKEN_LIMIT",
                "ALIGNMENT_FAILED"
            ];

            errors.push({
                chunk_index: chunk.index,
                reason: allowed.includes(error.message)
                    ? error.message
                    : "ANALYSIS_FAILED"
            });
        }
    }

    const merged = mergeFindings(findings);

    const complete =
        failed === 0 &&
        skipped === 0 &&
        completed === chunks.length;

    return {
        version: EXTENDED_VERSION,
        count: merged.length,
        findings: merged,
        nlp_status: complete
            ? "completed"
            : "incomplete",
        nlp_complete: complete,
        chunks_total: chunks.length,
        chunks_completed: completed,
        chunks_failed: failed,
        chunks_skipped: skipped,
        errors,
        human_review_required: true,
        safe_to_export_automatically: false
    };
}