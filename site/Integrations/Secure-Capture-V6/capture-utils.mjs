const labels = {
  PASSWORD:"Mot de passe", EMAIL:"Adresse e-mail", USERNAME:"Identifiant", IPV4:"Adresse IP", MAC_ADDRESS:"Adresse MAC",
  PHONE:"Téléphone", INTERNATIONAL_PHONE:"Téléphone", IBAN:"IBAN", BANK_CARD:"Carte bancaire", FRENCH_NIR:"Numéro de sécurité sociale",
  API_SECRET:"Clé API ou jeton", BEARER_TOKEN:"Jeton d’accès", JWT:"Jeton JWT", PRIVATE_KEY:"Clé privée", PERSON_NAME:"Nom",
  HOSTNAME:"Nom de machine", PERSONAL_PATH:"Chemin personnel", PRODUCT_KEY:"Clé de licence", MFA_CODE:"Code MFA", PIN_CODE:"Code PIN",
  RECOVERY_CODE:"Code de récupération", WIFI_PASSWORD:"Mot de passe Wi-Fi", VPN_PASSWORD:"Mot de passe VPN", AD_CREDENTIAL:"Identifiant AD",
  REMOTE_ACCESS_SECRET:"Accès distant", GITHUB_TOKEN:"Jeton GitHub", GITLAB_TOKEN:"Jeton GitLab", OPENAI_KEY:"Clé API OpenAI",
  AWS_ACCESS_KEY:"Clé AWS", AWS_SECRET_KEY:"Secret AWS", DATABASE_CREDENTIAL:"Accès à une base de données", CONTEXTUAL_PASSWORD:"Mot de passe",
  CONTEXTUAL_ACCESS:"Identifiants", FACE:"Visage", MANUEL:"Masque manuel", GIVENNAME:"Prénom", FIRSTNAME:"Prénom", SURNAME:"Nom",
  LASTNAME:"Nom", NAME_CANDIDATE:"Nom à vérifier", ADDRESS:"Adresse postale", STREET:"Rue", CITY:"Ville", ZIPCODE:"Code postal",
  IPADDRESS:"Adresse IP", IP_ADDRESS:"Adresse IP", IP:"Adresse IP", PHONE_NUMBER:"Téléphone", DATE:"Date", DATEOFBIRTH:"Date de naissance",
  BIRTHDATE:"Date de naissance", AGE:"Âge", SSN:"Numéro d’identification", ID:"Identifiant", CREDITCARDNUMBER:"Carte bancaire",
  CREDITCARDCVV:"Code de carte bancaire", CREDITCARDEXPIRY:"Date d’expiration", ACCOUNTNUMBER:"Numéro de compte", IDENTITY:"Identité",
  ORGANIZATION:"Organisation", URL:"Adresse web", TECHNICAL_CODE:"Code technique"
};
export function labelFor(type) {
  const key = String(type || "").toUpperCase().replace(/^NER_/, "");
  return labels[key] || "Information sensible à vérifier";
}
const rank = {low:0,medium:1,high:2,critical:3};
export async function scanWithAliases(scanner, text, classifier) {
  const scan = await scanner(text, classifier);
  const all = scan.findings.map(f => ({...f,types:[...(f.types || [f.type])]}));
  // "mdp hglglg", "mdp: hglglg", without crossing a line.
  for (const match of text.matchAll(/\bmdp(?:[ \t]*[:=][ \t]*|[ \t]+)([^\r\n\u2028\u2029]{1,512})/giu)) {
    const value = match[1]; if (!value.trim()) continue;
    const start = match.index + match[0].length - value.length;
    all.push({type:"PASSWORD",types:["PASSWORD"],severity:"critical",start,end:start+value.length,source:"rules"});
  }
  all.sort((a,b)=>a.start-b.start || b.end-a.end);
  const findings = [];
  for (const f of all) {
    if (!Number.isSafeInteger(f.start) || !Number.isSafeInteger(f.end) || f.start<0 || f.end<=f.start || f.end>text.length) throw Error("INVALID_RANGE");
    const prev = findings.at(-1);
    if (prev && f.start < prev.end) {
      prev.end = Math.max(prev.end,f.end);
      prev.types = [...new Set([...prev.types,...f.types])];
      if ((rank[f.severity]??0)>(rank[prev.severity]??0)) {prev.severity=f.severity;prev.type=f.type;}
    } else findings.push({...f});
  }
  return {...scan,findings:findings.map(f=>({...f,length:f.end-f.start})),count:findings.length};
}
export function renderFindings(container, findings, show) {
  container.replaceChildren();
  if (!findings.length) {container.textContent="Aucune information détectée.";return;}
  for (const f of findings) {
    const row=document.createElement("div");row.className="finding-row";
    const type=document.createElement("strong");type.textContent=labelFor(f.type);row.append(type);
    if (typeof f.value==="string" && f.value.length) {
      const value=document.createElement("span");value.textContent=show ? " : "+f.value : " : ••••••";row.append(value);
    }
    container.append(row);
  }
}
export const MARKER = "[MASQUÉ]";
export function redactText(text, findings) {
  let out=text;
  for (let i=findings.length-1;i>=0;i--) {
    const f=findings[i];out=out.slice(0,f.start)+MARKER+out.slice(f.end);
  }
  return out;
}
// Only ignore a finding whose entire extracted content is a fixed redaction marker,
// never one containing a real value, identifier or any other content.
export function isOnlyMarker(value) {
  return value.includes(MARKER) && !value.split(MARKER).join("").trim();
}

/* A deliberately narrow export exception: only an explicitly removed original
   contact mask, with the same recognized value and location. */
export function contactFamily(region) {
    if (!region || region.severity === "critical") return null;
    const types = [...new Set([region.type, ...(region.types || [])])];
    const families = types.map(type => {
        const key = String(type || "").toUpperCase().replace(/^NER_/, "");
        if (["GIVENNAME", "FIRSTNAME", "SURNAME", "LASTNAME", "PERSON_NAME", "NAME_CANDIDATE", "NAME"].includes(key)) return "name";
        if (["EMAIL", "EMAIL_ADDRESS", "EMAILADDRESS"].includes(key)) return "email";
        return null;
    });
    return families[0] && families.every(family => family === families[0]) ? families[0] : null;
}
export function explicitlyAllowed(region, exceptions) {
    const family = contactFamily(region);
    const normalize = value => typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/gu, " ") : "";
    const value = normalize(region.value), b = region.bbox;
    if (!family || !value || !b || ![b.x0,b.y0,b.x1,b.y1].every(Number.isFinite) || b.x1 <= b.x0 || b.y1 <= b.y0) return false;
    return exceptions.some(exception => {
        if (contactFamily(exception) !== family || normalize(exception.value) !== value) return false;
        const a = exception.bbox;
        if (!a || ![a.x0,a.y0,a.x1,a.y1].every(Number.isFinite)) return false;
        const intersection = Math.max(0, Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0))*Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0));
        const coverage = intersection/((b.x1-b.x0)*(b.y1-b.y0));
        return coverage >= 0.8 && b.x0>=a.x0-8 && b.y0>=a.y0-8 && b.x1<=a.x1+8 && b.y1<=a.y1+8;
    });
}
