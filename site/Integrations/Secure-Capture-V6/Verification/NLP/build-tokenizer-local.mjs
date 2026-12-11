import * as esbuild from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";

const localTokenizerPlugin = {
    name: "quincy-local-tokenizer",

    setup(build) {
        build.onLoad(
            { filter: /get_tokenizer_files\.js$/ },
            async (args) => {

                const original = await fs.readFile(
                    args.path,
                    "utf8"
                );

                const marker =
                    "export async function get_tokenizer_files(modelId) {";

                if (!original.includes(marker)) {
                    throw new Error(
                        "Signature du chargeur introuvable."
                    );
                }

                const replacement = marker + `
    if (modelId === "multilang-pii-ner") {
        return [
            "tokenizer.json",
            "tokenizer_config.json"
        ];
    }
`;

                const contents = original.replace(
                    marker,
                    replacement
                );

                console.log(
                    "OK - Chargeur local adapte."
                );

                return {
                    contents,
                    loader: "js",
                    resolveDir: path.dirname(args.path)
                };
            }
        );
    }
};

await esbuild.build({
    entryPoints: [
        "NLP/tokenizer-test-entry.mjs"
    ],
    bundle: true,
    platform: "browser",
    format: "esm",
    target: "es2022",
    outfile:
        "Vendor/Transformers/quincy-tokenizer-test.bundle.mjs",
    plugins: [localTokenizerPlugin],
    logLevel: "info"
});

console.log("OK - COMPILATION TERMINEE.");