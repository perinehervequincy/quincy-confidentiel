export const IMAGE_REDACTOR_VERSION = "0.1.0";

export function redactPixels(
    pixels,
    width,
    height,
    regions
) {

    if (!Number.isSafeInteger(width) ||
        !Number.isSafeInteger(height) ||
        width <= 0 ||
        height <= 0 ||
        width * height > 40000000) {

        throw new RangeError("INVALID_IMAGE_SIZE");
    }

    if (!(pixels instanceof Uint8ClampedArray) ||
        pixels.length !== width * height * 4) {

        throw new TypeError("INVALID_PIXEL_BUFFER");
    }

    if (!Array.isArray(regions) ||
        regions.length > 10000) {

        throw new TypeError("INVALID_REGIONS");
    }

    const boxes = regions.map(region => {

        const box = region?.bbox;

        if (!box ||
            ![box.x0, box.y0, box.x1, box.y1]
                .every(Number.isFinite) ||
            box.x0 < 0 ||
            box.y0 < 0 ||
            box.x1 > width ||
            box.y1 > height ||
            box.x1 <= box.x0 ||
            box.y1 <= box.y0) {

            throw new RangeError("INVALID_MASK_REGION");
        }

        return {
            x0: Math.floor(box.x0),
            y0: Math.floor(box.y0),
            x1: Math.ceil(box.x1),
            y1: Math.ceil(box.y1)
        };
    });

    const work = boxes.reduce((sum, box) =>
        sum + (box.x1 - box.x0) *
              (box.y1 - box.y0), 0
    );

    if (work > width * height * 10) {
        throw new RangeError("MASK_WORK_LIMIT");
    }

    const output = new Uint8ClampedArray(pixels);

    for (const box of boxes) {

        for (let y = box.y0; y < box.y1; y++) {

            for (let x = box.x0; x < box.x1; x++) {

                const offset = (y * width + x) * 4;

                output[offset] = 0;
                output[offset + 1] = 0;
                output[offset + 2] = 0;
                output[offset + 3] = 255;
            }
        }
    }

    return output;
}