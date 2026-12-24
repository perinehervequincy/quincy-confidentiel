import { scanExtended } from "../NLP/hybrid-capture-v5.mjs";

import { scanWithAliases } from "../Integrations/Secure-Capture-V6/capture-utils.mjs?v=20261224-v7";

export const OCR_MAPPER_VERSION = "0.3.0";

function validBox(box) {

    return box &&
        [box.x0, box.y0, box.x1, box.y1]
            .every(Number.isFinite) &&
        box.x0 >= 0 &&
        box.y0 >= 0 &&
        box.x1 > box.x0 &&
        box.y1 > box.y0;
}

export function extractOCRWords(data) {

    if (!data || !Array.isArray(data.blocks)) {
        throw new Error("OCR_BLOCKS_UNAVAILABLE");
    }

    const words = [];

    let lineId = 0;

    for (const block of data.blocks) {

        for (const paragraph of block.paragraphs ?? []) {

            for (const line of paragraph.lines ?? []) {

                lineId++;

                for (const word of line.words ?? []) {

                    const text = String(
                        word.text ?? ""
                    ).trim();

                    if (!text) continue;

                    if (!validBox(word.bbox)) {
                        throw new Error(
                            "INVALID_OCR_COORDINATES"
                        );
                    }

                    words.push({
                        text,
                        lineId,
                        confidence:
                            Number.isFinite(word.confidence)
                                ? word.confidence
                                : 0,
                        bbox: {
                            x0: word.bbox.x0,
                            y0: word.bbox.y0,
                            x1: word.bbox.x1,
                            y1: word.bbox.y1
                        }
                    });
                }
            }
        }
    }

    return words;
}

export function buildOCRText(words) {

    if (!Array.isArray(words)) {
        throw new TypeError("INVALID_OCR_WORDS");
    }

    let text = "";

    const mapping = [];

    let previousLine = null;

    for (const word of words) {

        if (!word ||
            typeof word.text !== "string" ||
            !word.text.trim() ||
            !validBox(word.bbox)) {

            throw new Error("INVALID_OCR_WORD");
        }

        if (text.length) {

            text += previousLine === word.lineId
                ? " "
                : "\n";
        }

        const start = text.length;

        text += word.text;

        mapping.push({
            start,
            end: text.length,
            lineId: word.lineId,
            bbox: { ...word.bbox },
            confidence:
                Number.isFinite(word.confidence)
                    ? word.confidence
                    : 0
        });

        previousLine = word.lineId;
    }

    return { text, mapping };
}

function paddedBox(box, width, height, padding) {

    return {
        x0: Math.max(
            0, Math.floor(box.x0 - padding)
        ),
        y0: Math.max(
            0, Math.floor(box.y0 - padding)
        ),
        x1: Math.min(
            width, Math.ceil(box.x1 + padding)
        ),
        y1: Math.min(
            height, Math.ceil(box.y1 + padding)
        )
    };
}

export async function mapSensitiveRegions(
    words,
    width,
    height,
    options = {}
) {

    if (!Number.isSafeInteger(width) ||
        !Number.isSafeInteger(height) ||
        width <= 0 ||
        height <= 0 ||
        width * height > 40000000) {

        throw new RangeError("INVALID_IMAGE_SIZE");
    }

    const padding = options.padding ?? 4;

    if (!Number.isFinite(padding) ||
        padding < 0 ||
        padding > 100) {

        throw new RangeError("INVALID_PADDING");
    }

    const { text, mapping } = buildOCRText(words);

    for (const word of mapping) {

        if (word.bbox.x1 > width ||
            word.bbox.y1 > height) {

            throw new Error(
                "OCR_COORDINATES_OUTSIDE_IMAGE"
            );
        }
    }

    const scan = await scanWithAliases(scanExtended, text, options.classifier);

    const regions = [];

    for (const finding of scan.findings) {

        const matching = mapping.filter(word =>
            word.start < finding.end &&
            word.end > finding.start
        );

        if (!matching.length) {
            throw new Error("UNMAPPED_SENSITIVE_DATA");
        }

        const lines = new Map();

        for (const word of matching) {

            const existing = lines.get(word.lineId);

            if (!existing) {

                lines.set(
                    word.lineId,
                    { ...word.bbox }
                );

            } else {

                existing.x0 = Math.min(
                    existing.x0, word.bbox.x0
                );

                existing.y0 = Math.min(
                    existing.y0, word.bbox.y0
                );

                existing.x1 = Math.max(
                    existing.x1, word.bbox.x1
                );

                existing.y1 = Math.max(
                    existing.y1, word.bbox.y1
                );
            }
        }

        for (const [lineId, box] of lines.entries()) {

            regions.push({
                lineId,
                type: finding.type,
                types: [...finding.types],
                severity: finding.severity,
                value: text.slice(finding.start, finding.end),
                bbox: paddedBox(
                    box, width, height, padding
                )
            });
        }
    }

    // Align all sensitive rectangles on the same OCR line.
    // Only expand vertical bounds: no existing masked pixels are lost.
    const bands = new Map();
    for (const region of regions) {
        const { y0, y1 } = region.bbox;
        const band = bands.get(region.lineId);
        bands.set(region.lineId, band
            ? { y0: Math.min(y0, band.y0), y1: Math.max(y1, band.y1) }
            : { y0, y1 });
    }
    for (const region of regions) {
        const band = bands.get(region.lineId);
        region.bbox.y0 = band.y0;
        region.bbox.y1 = band.y1;
    }

    const lowConfidence = mapping.filter(
        word => word.confidence < 70
    ).length;

    return {
        version: OCR_MAPPER_VERSION,
        detected_count: scan.count,
        nlp_complete: scan.nlp_complete,
        region_count: regions.length,
        word_count: mapping.length,
        low_confidence_words: lowConfidence,
        ocr_empty: mapping.length === 0,
        regions,
        human_review_required: true,
        safe_to_export_automatically: false
    };
}