import {
    pipeline,
    env
} from "../../Vendor/Transformers/quincy-transformers.bundle.mjs?v=20261205-184910";

const base = new URL("../../", import.meta.url);

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.useBrowserCache = false;
env.useFSCache = false;

env.localModelPath = new URL(
    "Models/NLP/", base
).href;

const wasm = env.backends.onnx.wasm;

wasm.wasmPaths = new URL(
    "Vendor/Transformers/wasm/", base
).href;

wasm.numThreads = 1;
wasm.proxy = false;

let classifier = null;
let loading = null;
let closed = false;

export async function getLocalClassifier() {

    if (closed) {
        throw new Error("ENGINE_CLOSED");
    }

    if (classifier) return classifier;

    if (!loading) {

        loading = pipeline(
            "token-classification",
            "multilang-pii-ner",
            {
                dtype: "q8",
                device: "wasm",
                local_files_only: true
            }
        );
    }

    try {

        const model = await loading;

        if (closed) {
            await model.dispose?.();
            throw new Error("ENGINE_CLOSED");
        }

        classifier = model;

        return classifier;

    } finally {
        loading = null;
    }
}

window.addEventListener("pagehide", () => {

    closed = true;

    const model = classifier;
    classifier = null;

    if (model) {
        Promise.resolve(model.dispose?.())
            .catch(() => {});
    }
});