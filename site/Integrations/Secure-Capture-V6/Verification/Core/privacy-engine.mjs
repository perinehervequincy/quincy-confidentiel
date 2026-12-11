const MAX_TEXT_LENGTH = 1000000;

export const ENGINE_VERSION = "0.1.0";

function validIPv4(value) {
    const parts = value.split(".");
    return parts.length === 4 &&
        parts.every(p =>
            /^\d{1,3}$/.test(p) &&
            Number(p) >= 0 &&
            Number(p) <= 255
        );
}

function validLuhn(value) {
    const digits = value.replace(/\D/g, "");

    if (digits.length < 13 ||
        digits.length > 19 ||
        /^(\d)\1+$/.test(digits)) {
        return false;
    }

    let sum = 0;
    let double = false;

    for (let i = digits.length - 1; i >= 0; i--) {
        let n = Number(digits[i]);

        if (double) {
            n *= 2;
            if (n > 9) n -= 9;
        }

        sum += n;
        double = !double;
    }

    return sum % 10 === 0;
}

function validIBAN(value) {
    const iban = value.replace(/\s/g, "").toUpperCase();

    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
        return false;
    }

    const rearranged = iban.slice(4) + iban.slice(0, 4);

    let remainder = 0;

    for (const char of rearranged) {
        const digits = /[A-Z]/.test(char)
            ? String(char.charCodeAt(0) - 55)
            : char;

        for (const digit of digits) {
            remainder = (remainder * 10 + Number(digit)) % 97;
        }
    }

    return remainder === 1;
}

function validNIR(value) {
    const nir = value.replace(/\s/g, "").toUpperCase();

    if (!/^[12]\d{4}(?:\d{2}|2A|2B)\d{8}$/.test(nir)) {
        return false;
    }

    let base = nir.slice(0, 13);

    base = base.replace("2A", "19")
               .replace("2B", "18");

    const key = Number(nir.slice(13));

    return 97 - Number(BigInt(base) % 97n) === key;
}

const RULES = [
    {
        type: "EMAIL",
        severity: "high",
        pattern: /[\w.%+-]+@[\w.-]+\.[A-Z]{2,63}\b/giu
    },
    {
        type: "IPV4",
        severity: "medium",
        pattern: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
        validate: validIPv4
    },
    {
        type: "MAC_ADDRESS",
        severity: "medium",
        pattern: /\b(?:[0-9A-F]{2}[:-]){5}[0-9A-F]{2}\b/gi
    },
    {
        type: "PHONE",
        severity: "high",
        pattern: /(?<!\d)(?:\+33[\s.-]?[1-9](?:[\s.-]?\d{2}){4}|0[1-9](?:[\s.-]?\d{2}){4})(?!\d)/g
    },
    {
        type: "INTERNATIONAL_PHONE",
        severity: "high",
        pattern: /(?<!\w)\+[1-9](?:[\s.-]?\d){7,14}(?!\d)/g
    },
    {
        type: "IBAN",
        severity: "critical",
        pattern: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/gi,
        validate: validIBAN
    },
    {
        type: "BANK_CARD",
        severity: "critical",
        pattern: /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g,
        validate: validLuhn
    },
    {
        type: "FRENCH_NIR",
        severity: "critical",
        pattern: /\b[12][ ]?\d{2}[ ]?\d{2}[ ]?(?:\d{2}|2A|2B)[ ]?\d{3}[ ]?\d{3}[ ]?\d{2}\b/gi,
        validate: validNIR
    },
    {
        type: "PASSWORD",
        severity: "critical",
        pattern: /(?:mot de passe|password|passwd|pwd)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([^\r\n]{1,512})/giu,
        group: 1
    },
    {
        type: "API_SECRET",
        severity: "critical",
        pattern: /(?:api[_ -]?key|client[_ -]?secret|access[_ -]?token|refresh[_ -]?token|secret[_ -]?key)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([^\r\n]{1,512})/giu,
        group: 1
    },
    {
        type: "BEARER_TOKEN",
        severity: "critical",
        pattern: /\bBearer\s+([A-Za-z0-9._~+\/=-]{8,4096})/gi,
        group: 1
    },
    {
        type: "JWT",
        severity: "critical",
        pattern: /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g
    },
    {
        type: "PRIVATE_KEY",
        severity: "critical",
        pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----/g
    },
    {
        type: "USERNAME",
        severity: "high",
        pattern: /(?:utilisateur|username|login|identifiant)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([^\r\n]{1,200})/giu,
        group: 1
    },
    {
        type: "PERSON_NAME",
        severity: "high",
        pattern: /(?:nom complet|nom et pr.nom|full name|nom|pr.nom)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([^\r\n]{1,150})/giu,
        group: 1
    },
    {
        type: "HOSTNAME",
        severity: "medium",
        pattern: /(?:hostname|computer name|nom du pc|nom de machine|nom de l.ordinateur)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([A-Z0-9_.-]{1,253})/giu,
        group: 1
    },
    {
        type: "PERSONAL_PATH",
        severity: "high",
        pattern: /(?:[A-Z]:\\Users\\|\/home\/|\/Users\/)[^\\\/\r\n<>:"|?*]+/gi
    },
    {
        type: "PRODUCT_KEY",
        severity: "critical",
        pattern: /(?:product key|cl. de produit|cl. windows|cl. de licence)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([A-Z0-9]{5}(?:-[A-Z0-9]{5}){4})/giu,
        group: 1
    }
];

const SEVERITY = {
    medium: 1,
    high: 2,
    critical: 3
};

export function scanText(text) {
    if (typeof text !== "string") {
        throw new TypeError("INVALID_TEXT");
    }

    if (text.length > MAX_TEXT_LENGTH) {
        throw new RangeError("TEXT_TOO_LARGE");
    }

    const findings = [];

    for (const rule of RULES) {
        const regex = new RegExp(
            rule.pattern.source,
            rule.pattern.flags + "d"
        );

        for (const match of text.matchAll(regex)) {
            const group = rule.group ?? 0;
            const value = match[group];

            if (!value?.trim()) continue;

            if (rule.validate && !rule.validate(value)) {
                continue;
            }

            const [start, end] = match.indices[group];

            findings.push({
                type: rule.type,
                severity: rule.severity,
                start,
                end,
                length: end - start
            });
        }
    }

    findings.sort((a, b) =>
        a.start - b.start ||
        b.end - a.end ||
        SEVERITY[b.severity] - SEVERITY[a.severity]
    );

    const merged = [];

    for (const finding of findings) {
        const previous = merged.at(-1);

        if (previous && finding.start < previous.end) {
            previous.end = Math.max(
                previous.end,
                finding.end
            );

            previous.length =
                previous.end - previous.start;

            if (
                SEVERITY[finding.severity] >
                SEVERITY[previous.severity]
            ) {
                previous.severity = finding.severity;
                previous.type = finding.type;
            }

            previous.types = [
                ...new Set([
                    ...previous.types,
                    finding.type
                ])
            ];
        } else {
            merged.push({
                ...finding,
                types: [finding.type]
            });
        }
    }

    return {
        version: ENGINE_VERSION,
        count: merged.length,
        findings: merged,
        human_review_required: true
    };
}

export function redactText(text) {
    const scan = scanText(text);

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

export function supportedTypes() {
    return RULES.map(rule => ({
        type: rule.type,
        severity: rule.severity
    }));
}