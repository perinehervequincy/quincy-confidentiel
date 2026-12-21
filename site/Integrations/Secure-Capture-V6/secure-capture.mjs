import { mapSensitiveRegions as verifyOCRRegions } from "./Verification/OCR/ocr-hybrid-v5.mjs";
import { getLocalClassifier } from "./local-ai.mjs";
import {
    detectFaces
} from "../../Vision/face-detector.mjs";

import {
    createManualRedaction
} from "./manual-redaction.mjs?v=20261221-flexible2";

import {
    extractOCRWords,
    mapSensitiveRegions
} from "../../OCR/ocr-hybrid-v5.mjs";

import {
    redactPixels
} from "../../Core/Redaction/image-redactor.mjs";

const $ = id => document.getElementById(id);

const original = $("original");
const protectedCanvas = $("protected");

const originalCtx = original.getContext(
    "2d", { willReadFrequently: true }
);

const protectedCtx = protectedCanvas.getContext("2d");

let worker = null;
let busy = false;
let hasImage = false;
let generation = 0;

const MAX_PIXELS = 16000000;
const MAX_FILE_SIZE = 20000000;

function status(message) {
    $("status").textContent = message;
}

let analysisTimer = null;
let analysisStarted = 0;

function showPhase(step, title, value, hint = "") {
    $("analysisStage").textContent = step ? "Étape " + step + "/6 — " + title : title;
    $("analysisHint").textContent = hint;
    $("analysisHint").hidden = !hint;
    if (value === null) $("progress").removeAttribute("value");
    else $("progress").value = value;
}

function stopAnalysisClock() {
    if (analysisTimer !== null) clearInterval(analysisTimer);
    analysisTimer = null;
}

function startAnalysisClock() {
    stopAnalysisClock();
    analysisStarted = performance.now();
    const update = () => {
        const elapsed = Math.floor((performance.now() - analysisStarted) / 1000);
        $("analysisTime").textContent = "Temps écoulé : " +
            Math.floor(elapsed / 60) + " min " + String(elapsed % 60).padStart(2, "0") + " s";
    };
    update();
    analysisTimer = setInterval(update, 1000);
}

$("imageZoom").addEventListener("change", () => {
    $("imageComparison").dataset.zoom = $("imageZoom").value;
});

function controls() {
    $("analyseButton").disabled = busy || !hasImage;
    $("fileInput").disabled = busy;
    $("demoButton").disabled = busy;
    $("clearButton").disabled = busy;
    exportControls();
}


// QUINCY_EXPORT_V6

let reviewRevision = 0;
let reviewedBlob = null;
let reviewedRevision = -1;
let verificationRunning = false;
let initialAnalysisValid = false;

function securityMessage(message, state = "") {
    $("securityStatus").textContent = message;
    $("securityStatus").dataset.state = state;
}

function exportControls() {

    const valid =
        !busy &&
        !verificationRunning &&
        initialAnalysisValid &&
        reviewedBlob !== null &&
        reviewedRevision === reviewRevision;

    $("verifyButton").disabled =
        busy ||
        verificationRunning ||
        !initialAnalysisValid;

    $("humanValidation").disabled = !valid;

    $("exportButton").disabled =
        !valid || !$("humanValidation").checked;

    $("copyButton").disabled =
        !valid ||
        !$("humanValidation").checked ||
        !navigator.clipboard?.write ||
        typeof ClipboardItem === "undefined";
}

function invalidateReview() {

    reviewRevision++;
    document.getElementById(
        "residualDiagnostic"
    )?.remove();
    reviewedBlob = null;
    reviewedRevision = -1;

    $("humanValidation").checked = false;
    $("residualCount").textContent = "-";

    securityMessage(
        "Nouvelle verification obligatoire."
    );

    exportControls();
}

function encodePNG(canvas) {

    return new Promise((resolve, reject) => {

        canvas.toBlob(blob => {

            if (!blob || blob.type !== "image/png") {
                reject(new Error("PNG_ENCODING_FAILED"));
                return;
            }

            resolve(blob);

        }, "image/png");
    });
}

async function verifyProtectedCapture() {

    if (
        busy ||
        verificationRunning ||
        !initialAnalysisValid
    ) return;

    invalidateReview();

    verificationRunning = true;
    busy = true;
    controls();

    const revision = reviewRevision;

    const snapshot = document.createElement("canvas");

    let verificationWorker = null;
    let ocrCanvas = null;

    try {

        snapshot.width = protectedCanvas.width;
        snapshot.height = protectedCanvas.height;

        const ctx = snapshot.getContext("2d");

        ctx.fillStyle = "#ffffff";

        ctx.fillRect(
            0, 0,
            snapshot.width,
            snapshot.height
        );

        ctx.drawImage(protectedCanvas, 0, 0);

        // QUINCY_OCR_NORMALIZATION

        ocrCanvas = document.createElement("canvas");
        ocrCanvas.width = snapshot.width;
        ocrCanvas.height = snapshot.height;

        const ocrCtx = ocrCanvas.getContext("2d");

        ocrCtx.drawImage(snapshot, 0, 0);

        for (const b of manual.getActiveRegions()) {

            const x = b.x0;
            const y = b.y0;
            const w = b.x1 - b.x0;
            const h = b.y1 - b.y0;

            if (
                ![x, y, w, h].every(Number.isInteger) ||
                x < 0 || y < 0 ||
                w <= 0 || h <= 0 ||
                x + w > snapshot.width ||
                y + h > snapshot.height
            ) {
                throw new Error("INVALID_MASK");
            }

            const pixels = ctx.getImageData(
                x, y, w, h
            ).data;

            // Verifier que la zone est reellement
            // noire et totalement opaque.

            for (let i = 0; i < pixels.length; i += 4) {

                if (
                    pixels[i] !== 0 ||
                    pixels[i + 1] !== 0 ||
                    pixels[i + 2] !== 0 ||
                    pixels[i + 3] !== 255
                ) {
                    throw new Error("MASK_NOT_OPAQUE");
                }
            }

            pixels.fill(0);

            // Remplacement uniquement dans la copie OCR.

            ocrCtx.fillStyle = "#ffffff";
            ocrCtx.fillRect(x, y, w, h);
        }

        securityMessage(
            "Seconde analyse OCR et IA en cours..."
        );

        verificationWorker = await createWorker();

        const result = await verificationWorker.recognize(
            ocrCanvas,
            {},
            { text: true, blocks: true }
        );

        const words = extractOCRWords(result.data);

        const classifier = await getLocalClassifier();

        const scan = await verifyOCRRegions(
            words,
            snapshot.width,
            snapshot.height,
            { padding: 6, classifier }
        );

        const vision = await detectFaces(snapshot);

        if (revision !== reviewRevision) {
            throw new Error("CAPTURE_MODIFIED");
        }

        
// QUINCY_RESIDUAL_DIAGNOSTIC

        const diagnostic = {
            ocr_normalized: true,
            nlp_complete: scan.nlp_complete,
            ocr_empty: scan.ocr_empty,
            ocr_words: scan.word_count,
            low_confidence_words: scan.low_confidence_words,
            text_detections: scan.detected_count,
            face_detections: vision.face_count,
            regions: [
                ...scan.regions,
                ...vision.regions
            ].map(region => ({
                type: region.type,
                severity: region.severity,
                bbox: region.bbox
            }))
        };

        console.info(
            "[QUINCY V6 DIAGNOSTIC]",
            JSON.stringify(diagnostic, null, 2)
        );

        let panel = document.getElementById(
            "residualDiagnostic"
        );

        if (!panel) {
            panel = document.createElement("pre");
            panel.id = "residualDiagnostic";
            $("exportPanel").appendChild(panel);
        }

        panel.textContent = JSON.stringify(
            diagnostic, null, 2
        );

        const residual =
            scan.detected_count + vision.face_count;

        $("residualCount").textContent =
            String(residual);

        if (
            !scan.nlp_complete ||
            scan.ocr_empty ||
            scan.low_confidence_words > 0
        ) {

            securityMessage(
                "Controle incertain ou incomplet. Export bloque.",
                "blocked"
            );

            return;
        }

        if (residual > 0) {

            securityMessage(
                residual +
                " information(s) residuelle(s). Export bloque.",
                "blocked"
            );

            return;
        }

        const blob = await encodePNG(snapshot);

        if (revision !== reviewRevision) {
            throw new Error("CAPTURE_MODIFIED");
        }

        reviewedBlob = blob;
        reviewedRevision = revision;

        securityMessage(
            "Aucune donnee residuelle detectee. " +
            "Verification humaine obligatoire.",
            "verified"
        );

    } catch (error) {

        reviewedBlob = null;
        reviewedRevision = -1;

        const knownCodes = [
            "INVALID_MASK",
            "MASK_NOT_OPAQUE",
            "MASK_EDIT_IN_PROGRESS",
            "CAPTURE_MODIFIED",
            "PNG_ENCODING_FAILED",
            "ENGINE_CLOSED"
        ];

        const errorCode = knownCodes.includes(error?.message)
            ? error.message
            : error instanceof TypeError
                ? "TYPE_ERROR"
                : error instanceof RangeError
                    ? "RANGE_ERROR"
                    : "UNKNOWN_ERROR";

        securityMessage(
            "Export bloque - Code : " + errorCode,
            "blocked"
        );

    } finally {

        if (verificationWorker) {
            try {
                await verificationWorker.terminate();
            } catch {}
        }

        if (ocrCanvas) {
            ocrCanvas.width = 1;
            ocrCanvas.height = 1;
        }

        snapshot.width = 1;
        snapshot.height = 1;

        verificationRunning = false;
        busy = false;

        controls();
    }
}

function approvedBlob() {

    if (
        busy ||
        verificationRunning ||
        !initialAnalysisValid ||
        !$("humanValidation").checked ||
        reviewedRevision !== reviewRevision
    ) return null;

    return reviewedBlob;
}

function exportProtectedPNG() {

    const blob = approvedBlob();

    if (!blob) return;

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download =
        "Quincy-Capture-Protegee-" +
        Date.now() + ".png";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function copyProtectedPNG() {

    const blob = approvedBlob();

    if (!blob) return;

    try {

        await navigator.clipboard.write([
            new ClipboardItem({
                "image/png": blob
            })
        ]);

        status("Capture protegee copiee.");

    } catch {

        status(
            "Copie impossible. Utilisez l export PNG."
        );
    }
}

$("verifyButton").addEventListener(
    "click", verifyProtectedCapture
);

$("humanValidation").addEventListener(
    "change", exportControls
);

$("exportButton").addEventListener(
    "click", exportProtectedPNG
);

$("copyButton").addEventListener(
    "click", copyProtectedPNG
);

window.addEventListener("pagehide", () => {
    initialAnalysisValid = false;
    invalidateReview();
});

const manual = createManualRedaction(
    protectedCanvas,
    count => {
        invalidateReview();
        status(
            count + " masque(s) manuel(s). " +
            "Verification visuelle obligatoire."
        );
    }
);

function resetResults() {
    initialAnalysisValid = false;
    invalidateReview();

    $("faceCount").textContent = "0";

    $("visionStatus").textContent =
        "Analyse visuelle en attente.";

    manual.reset();

    protectedCanvas.width = 1;
    protectedCanvas.height = 1;

    $("detected").textContent = "0";
    $("regions").textContent = "0";
    $("confidence").textContent = "0";
    showPhase(0, "En attente d'une analyse", 0);
    $("analysisTime").textContent = "";
}

function clearAll() {

    generation++;
    hasImage = false;

    original.width = 1;
    original.height = 1;

    $("fileInput").value = "";

    resetResults();
    controls();

    status("Vous pouvez maintenant importer et protéger vos images et vos photos.");
}

async function loadImage(file) {

    if (busy) return;

    clearAll();

    if (!file ||
        !["image/png", "image/jpeg", "image/webp"]
            .includes(file.type) ||
        file.size > MAX_FILE_SIZE) {

        status("Image invalide ou trop volumineuse.");
        return;
    }

    busy = true;
    controls();

    let bitmap;

    try {

        bitmap = await createImageBitmap(file);

        if (!bitmap.width ||
            !bitmap.height ||
            bitmap.width * bitmap.height > MAX_PIXELS) {

            throw new Error("IMAGE_TOO_LARGE");
        }

        original.width = bitmap.width;
        original.height = bitmap.height;

        originalCtx.fillStyle = "#ffffff";

        originalCtx.fillRect(
            0, 0, original.width, original.height
        );

        originalCtx.drawImage(bitmap, 0, 0);

        hasImage = true;

        status("Image chargee. Analyse disponible.");

    } catch {

        clearAll();

        status("Impossible de charger cette image.");

    } finally {

        bitmap?.close();

        busy = false;
        controls();
    }
}

function createDemo() {

    if (busy) return;

    clearAll();

    original.width = 1100;
    original.height = 680;

    originalCtx.fillStyle = "#ffffff";
    originalCtx.fillRect(0, 0, 1100, 680);

    originalCtx.fillStyle = "#111827";
    originalCtx.font = "bold 34px Arial";

    originalCtx.fillText(
        "DIAGNOSTIC RESEAU - TEST FICTIF", 35, 55
    );

    originalCtx.font = "28px Arial";

    const lines = [
        "Bonjour, je suis Camille Dupont.",
        "Contact : Sophie Martin",
        "Utilisateur : test-admin",
        "Password : FakeSecret123!",
        "Code MFA : 123456",
        "Email : test@example.invalid",
        "Adresse IP : 192.0.2.25",
        "Erreur DNS 0x80070035",
        "Chemin reseau introuvable."
    ];

    lines.forEach((line, index) => {

        originalCtx.fillText(
            line, 35, 115 + index * 55
        );
    });

    hasImage = true;

    controls();

    status("Capture fictive prete pour analyse.");
}

async function createWorker(trackProgress = false) {

    const base = new URL("../../", import.meta.url);

    return await window.Tesseract.createWorker(
        ["fra", "eng"],
        1,
        {
            workerPath: new URL(
                "Vendor/Tesseract/worker.min.js", base
            ).href,

            corePath: new URL(
                "Vendor/Tesseract", base
            ).href,

            langPath: new URL(
                "Models/OCR", base
            ).href,

            workerBlobURL: false,
            cacheMethod: "none",
            gzip: true,

            logger: message => {

                if (trackProgress && busy &&
                    message.status === "recognizing text" &&
                    Number.isFinite(message.progress)) {

                    $("progress").value =
                        10 + Math.round(Math.max(0, Math.min(1, message.progress)) * 30);
                }
            },

            errorHandler: () => {
                status("Erreur du moteur OCR local.");
            }
        }
    );
}

async function analyse() {

    if (busy || !hasImage) return;

    busy = true;

    const currentGeneration = ++generation;

    controls();
    resetResults();
    startAnalysisClock();

    try {

        showPhase(1, "Initialisation OCR local", null);
        status("Initialisation du moteur de reconnaissance de texte…");

        worker = await createWorker(true);

        showPhase(2, "Reconnaissance du texte", 10);
        status("Reconnaissance du texte…");

        const result = await worker.recognize(
            original,
            {},
            {
                text: true,
                blocks: true
            }
        );

        if (currentGeneration !== generation) return;

        const words = extractOCRWords(result.data);

        showPhase(3, "Chargement de l’intelligence artificielle locale", null,
            "Durée indicative : environ 2 minutes, parfois davantage selon votre ordinateur. Merci de patienter.");
        status("Chargement de l’intelligence artificielle locale…");

        const classifier = await getLocalClassifier();

        if (currentGeneration !== generation) return;

        showPhase(4, "Détection des informations sensibles", 60);
        status("Intelligence artificielle prête ! Détection des informations sensibles…");

        const scan = await mapSensitiveRegions(
            words,
            original.width,
            original.height,
            { padding: 6, classifier }
        );

        $("visionStatus").textContent =
            "Initialisation du detecteur local...";

        showPhase(5, "Détection des visages", 80);
        status("Détection locale des visages…");

        const vision = await detectFaces(original);

        if (currentGeneration !== generation) return;

        showPhase(6, "Application des protections", 95);
        const allRegions = [
            ...scan.regions,
            ...vision.regions
        ];

        $("faceCount").textContent =
            String(vision.face_count);

        $("visionStatus").textContent =
            "Analyse visuelle terminee. " +
            "Verification humaine obligatoire.";

        const image = originalCtx.getImageData(
            0, 0, original.width, original.height
        );

        const output = redactPixels(
            image.data,
            original.width,
            original.height,
            allRegions
        );

        protectedCanvas.width = original.width;
        protectedCanvas.height = original.height;

        protectedCtx.putImageData(
            new ImageData(
                output,
                original.width,
                original.height
            ),
            0, 0
        );

        manual.prepare(original, allRegions);

        initialAnalysisValid =
            scan.nlp_complete === true &&
            !scan.ocr_empty;

        exportControls();

        $("detected").textContent =
            String(scan.detected_count);

        $("regions").textContent =
            String(allRegions.length);

        $("confidence").textContent =
            String(scan.low_confidence_words);

        showPhase(0, "Traitement terminé — vérification visuelle obligatoire", 100);

        if (!scan.nlp_complete) {

            status(
                "ATTENTION : analyse IA incomplete. " +
                "Ne pas transmettre cette capture."
            );

        } else if (scan.ocr_empty) {

            status(
                "Aucun texte reconnu. " +
                "La capture ne peut pas etre consideree sure."
            );

        } else {

            status(
                "Analyse terminee : " +
                (scan.detected_count + vision.face_count) +
                " information(s) detectee(s). " +
                "Verification visuelle obligatoire."
            );
        }

        image.data.fill(0);
        output.fill(0);

    } catch {

        resetResults();

        showPhase(0, "Analyse interrompue", 0);
        status(
            "Analyse interrompue. " +
            "Aucune image protegee valide."
        );

    } finally {

        stopAnalysisClock();
        if (worker) {

            try {
                await worker.terminate();
            } catch {
                // Aucun contenu confidentiel journalise.
            }

            worker = null;
        }

        busy = false;
        controls();
    }
}

$("fileInput").addEventListener("change", event => {

    const file = event.target.files?.[0];

    if (file) loadImage(file);
});

document.addEventListener("paste", event => {

    if (busy) return;

    const item = Array.from(
        event.clipboardData?.items ?? []
    ).find(item =>
        item.kind === "file" &&
        item.type.startsWith("image/")
    );

    if (item) {

        event.preventDefault();

        loadImage(item.getAsFile());
    }
});

$("demoButton").addEventListener("click", createDemo);
$("analyseButton").addEventListener("click", analyse);
$("clearButton").addEventListener("click", clearAll);

window.addEventListener("pagehide", () => {

    stopAnalysisClock();
    manual.reset();

    generation++;

    original.width = 1;
    original.height = 1;

    protectedCanvas.width = 1;
    protectedCanvas.height = 1;

    worker?.terminate().catch(() => {});
});

clearAll();