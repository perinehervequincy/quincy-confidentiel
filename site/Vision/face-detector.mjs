import {
    FaceDetector,
    FilesetResolver
} from "../Vendor/MediaPipe/vision_bundle.mjs";

export const FACE_DETECTOR_VERSION = "0.1.0";

const wasmPath = new URL(
    "../Vendor/MediaPipe/wasm",
    import.meta.url
).href;

const modelPath = new URL(
    "../Models/Vision/blaze_face_short_range.tflite",
    import.meta.url
).href;

export function faceRegions(
    detections,
    width,
    height,
    margin = 0.20
) {

    if (!Number.isSafeInteger(width) ||
        !Number.isSafeInteger(height) ||
        width <= 0 ||
        height <= 0 ||
        width * height > 40000000) {

        throw new RangeError("INVALID_IMAGE_SIZE");
    }

    if (!Array.isArray(detections)) {
        throw new TypeError("INVALID_FACE_DETECTIONS");
    }

    if (!Number.isFinite(margin) ||
        margin < 0 ||
        margin > 1) {

        throw new RangeError("INVALID_FACE_MARGIN");
    }

    const regions = [];

    for (const detection of detections) {

        const b = detection.boundingBox;

        if (!b ||
            ![
                b.originX,
                b.originY,
                b.width,
                b.height
            ].every(Number.isFinite) ||
            b.width <= 0 ||
            b.height <= 0) {

            throw new Error("INVALID_FACE_COORDINATES");
        }

        const mx = b.width * margin;
        const my = b.height * margin;

        const bbox = {
            x0: Math.max(
                0,
                Math.floor(b.originX - mx)
            ),

            y0: Math.max(
                0,
                Math.floor(b.originY - my)
            ),

            x1: Math.min(
                width,
                Math.ceil(
                    b.originX + b.width + mx
                )
            ),

            y1: Math.min(
                height,
                Math.ceil(
                    b.originY + b.height + my
                )
            )
        };

        if (bbox.x1 <= bbox.x0 ||
            bbox.y1 <= bbox.y0) {

            throw new Error("FACE_OUTSIDE_IMAGE");
        }

        regions.push({
            type: "FACE",
            types: ["FACE"],
            severity: "high",
            bbox
        });
    }

    return regions;
}

export async function detectFaces(canvas) {

    if (!(canvas instanceof HTMLCanvasElement)) {
        throw new TypeError("INVALID_IMAGE_SOURCE");
    }

    const width = canvas.width;
    const height = canvas.height;

    if (!width || !height ||
        width * height > 16000000) {

        throw new RangeError("INVALID_IMAGE_SIZE");
    }

    let detector = null;

    try {

        const vision =
            await FilesetResolver.forVisionTasks(
                wasmPath
            );

        detector =
            await FaceDetector.createFromOptions(
                vision,
                {
                    baseOptions: {
                        modelAssetPath: modelPath,
                        delegate: "CPU"
                    },

                    runningMode: "IMAGE",
                    minDetectionConfidence: 0.4,
                    minSuppressionThreshold: 0.3
                }
            );

        const result = detector.detect(canvas);

        if (!Array.isArray(result?.detections)) {
            throw new Error("INVALID_VISION_RESULT");
        }

        const regions = faceRegions(
            result.detections,
            width,
            height
        );

        return {
            version: FACE_DETECTOR_VERSION,
            face_count: regions.length,
            regions,
            human_review_required: true,
            safe_to_export_automatically: false
        };

    } finally {

        detector?.close();
    }
}