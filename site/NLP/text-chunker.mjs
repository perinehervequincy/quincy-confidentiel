export const CHUNKER_VERSION = "0.1.0";

function safeBoundary(text, position) {

    if (position <= 0 ||
        position >= text.length) {
        return position;
    }

    const before = text.charCodeAt(position - 1);
    const after = text.charCodeAt(position);

    if (
        before >= 0xD800 &&
        before <= 0xDBFF &&
        after >= 0xDC00 &&
        after <= 0xDFFF
    ) {
        return position - 1;
    }

    return position;
}

export function chunkText(text, options = {}) {

    if (
        typeof text !== "string" ||
        text.length > 1000000
    ) {
        throw new Error("INVALID_TEXT");
    }

    const maxLength = options.maxLength ?? 400;
    const overlap = options.overlap ?? 100;

    if (
        !Number.isSafeInteger(maxLength) ||
        maxLength < 64 ||
        maxLength > 1000 ||
        !Number.isSafeInteger(overlap) ||
        overlap < 16 ||
        overlap >= maxLength / 2
    ) {
        throw new Error("INVALID_CHUNK_OPTIONS");
    }

    const chunks = [];
    let start = 0;

    while (start < text.length) {

        let end = Math.min(
            start + maxLength,
            text.length
        );

        end = safeBoundary(text, end);

        if (end < text.length) {

            const minimum = Math.max(
                start + Math.floor(maxLength * 0.75),
                start + overlap + 2
            );

            for (let p = end; p >= minimum; p--) {

                if (/\s/u.test(text[p - 1])) {
                    end = p;
                    break;
                }
            }
        }

        chunks.push({
            index: chunks.length,
            start,
            end,
            text: text.slice(start, end)
        });

        if (end === text.length) break;

        let next = safeBoundary(
            text,
            end - overlap
        );

        const minimum = Math.max(
            start + 1,
            next - 32
        );

        for (let p = next; p >= minimum; p--) {

            if (/\s/u.test(text[p - 1])) {
                next = p;
                break;
            }
        }

        next = safeBoundary(text, next);

        if (next <= start) {
            throw new Error("CHUNK_PROGRESS_FAILED");
        }

        start = next;
    }

    return chunks;
}

export function restoreFindingOffsets(
    findings,
    chunk
) {

    if (!Array.isArray(findings)) {
        throw new Error("INVALID_FINDINGS");
    }

    if (
        !Number.isSafeInteger(chunk.start) ||
        !Number.isSafeInteger(chunk.end) ||
        chunk.start < 0 ||
        chunk.end < chunk.start ||
        typeof chunk.text !== "string" ||
        chunk.text.length !== chunk.end - chunk.start
    ) {
        throw new Error("INVALID_CHUNK");
    }

    return findings.map(f => {

        if (
            !Number.isSafeInteger(f.start) ||
            !Number.isSafeInteger(f.end) ||
            f.start < 0 ||
            f.end <= f.start ||
            f.end > chunk.text.length
        ) {
            throw new Error("INVALID_FINDING_RANGE");
        }

        return {
            ...f,
            start: chunk.start + f.start,
            end: chunk.start + f.end
        };
    });
}