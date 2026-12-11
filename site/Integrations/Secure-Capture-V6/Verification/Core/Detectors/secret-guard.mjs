export const SECRET_GUARD_VERSION = "0.1.0";

const RULES = [
    {
        type: "MFA_CODE",
        pattern: /(?:code\s+(?:MFA|2FA|OTP|TOTP|de v.rification|de s.curit.)|verification code|one.time password|OTP|TOTP)[^\S\r\n\u2028\u2029]*[:=]?[^\S\r\n\u2028\u2029]*(\d{4,8})\b/giu
    },
    {
        type: "PIN_CODE",
        pattern: /\b(?:code\s+PIN|PIN)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*(\d{4,12})\b/giu
    },
    {
        type: "RECOVERY_CODE",
        pattern: /(?:code(?:s)? de (?:r.cup.ration|secours)|recovery code|backup code)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([^\r\n]{1,512})/giu
    },
    {
        type: "WIFI_PASSWORD",
        pattern: /(?:cl. Wi-Fi|cl. WPA2?|cl. WPA3|Wi-Fi password|mot de passe Wi-Fi|wireless password|network security key)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([^\r\n]{1,512})/giu
    },
    {
        type: "VPN_PASSWORD",
        pattern: /(?:mot de passe VPN|VPN password|VPN secret|pre.shared key|PSK)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([^\r\n]{1,512})/giu
    },
    {
        type: "AD_CREDENTIAL",
        pattern: /(?:identifiant AD|compte AD|AD username|domain user|domain password|mot de passe AD)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([^\r\n]{1,512})/giu
    },
    {
        type: "REMOTE_ACCESS_SECRET",
        pattern: /(?:RustDesk|AnyDesk|TeamViewer)\s+(?:ID|identifiant|code|password|mot de passe)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([^\r\n]{1,200})/giu
    },
    {
        type: "GITHUB_TOKEN",
        pattern: /\b((?:gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255}))\b/g
    },
    {
        type: "GITLAB_TOKEN",
        pattern: /\b(glpat-[A-Za-z0-9_-]{20,255})\b/g
    },
    {
        type: "OPENAI_KEY",
        pattern: /\b(sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,255})\b/g
    },
    {
        type: "AWS_ACCESS_KEY",
        pattern: /\b((?:AKIA|ASIA)[A-Z0-9]{16})\b/g
    },
    {
        type: "AWS_SECRET_KEY",
        pattern: /(?:aws_secret_access_key|AWS secret key)[^\S\r\n\u2028\u2029]*[:=][^\S\r\n\u2028\u2029]*([A-Za-z0-9/+]{40})(?![A-Za-z0-9/+])/gi
    },
    {
        type: "DATABASE_CREDENTIAL",
        pattern: /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|mssql):\/\/([^/\s@]+)@/gi
    },
    {
        type: "CONTEXTUAL_PASSWORD",
        pattern: /(?:mon mot de passe est|le mot de passe est|my password is|the password is|voici mon mot de passe|voici le mot de passe)[^\S\r\n\u2028\u2029]*[:=]?[^\S\r\n\u2028\u2029]*([^\r\n]{1,512})/giu
    },
    {
        type: "CONTEXTUAL_ACCESS",
        pattern: /(?:voici mes acc.s|voici les acc.s|voici mes identifiants|here are my credentials)[^\S\r\n\u2028\u2029]*[:=]?[^\S\r\n\u2028\u2029]*([^\r\n]{1,512})/giu
    }
];

export function scanSecrets(text) {

    if (typeof text !== "string") {
        throw new TypeError("INVALID_TEXT");
    }

    if (text.length > 1000000) {
        throw new RangeError("TEXT_TOO_LARGE");
    }

    const findings = [];

    for (const rule of RULES) {

        const regex = new RegExp(
            rule.pattern.source,
            rule.pattern.flags + "d"
        );

        for (const match of text.matchAll(regex)) {

            if (!match[1]?.trim()) continue;

            const [start, end] = match.indices[1];

            findings.push({
                type: rule.type,
                severity: "critical",
                start,
                end,
                length: end - start,
                confidence: rule.type.startsWith("CONTEXTUAL")
                    ? "candidate"
                    : "pattern_match"
            });
        }
    }

    findings.sort((a, b) =>
        a.start - b.start || b.end - a.end
    );

    return {
        version: SECRET_GUARD_VERSION,
        count: findings.length,
        findings,
        human_review_required: true
    };
}

export function supportedSecretTypes() {

    return RULES.map(rule => rule.type);
}