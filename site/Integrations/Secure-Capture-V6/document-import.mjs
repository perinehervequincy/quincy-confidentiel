const MAX_BYTES=20_000_000, MAX_TEXT=1_000_000;
const utf8=new TextDecoder("utf-8",{fatal:true});
function limit(text) {
  if(text.length>MAX_TEXT)throw Error("Le texte dépasse 1 million de caractères. Découpez le document.");
  if(!text.trim())throw Error("Aucun texte lisible dans ce document.");
  return text;
}
async function plain(file) {
  const a=new Uint8Array(await file.arrayBuffer());let text;
  if(a[0]===255&&a[1]===254)text=new TextDecoder("utf-16le",{fatal:true}).decode(a);
  else if(a[0]===254&&a[1]===255)text=new TextDecoder("utf-16be",{fatal:true}).decode(a);
  else {try{text=utf8.decode(a);}catch{ text=new TextDecoder("windows-1252").decode(a); }}
  if(text.includes("\u0000"))throw Error("Le fichier ne semble pas être du texte lisible.");
  return limit(text);
}
async function pdf(file,progress) {
  const base=new URL("./pdf-local/",import.meta.url);
  const pdfjs=await import(new URL("pdf.min.mjs",base).href);
  pdfjs.GlobalWorkerOptions.workerSrc=new URL("pdf.worker.min.mjs",base).href;
  const task=pdfjs.getDocument({
    data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false,
    cMapUrl:new URL("cmaps/",base).href,cMapPacked:true,
    standardFontDataUrl:new URL("standard_fonts/",base).href,
    wasmUrl:new URL("wasm/",base).href,
    iccUrl:new URL("iccs/",base).href,
    stopAtErrors:true
  });
  const result=[];
  let length=0;
  try {
    const doc=await task.promise;
    if(doc.numPages>500)throw Error("Maximum 500 pages PDF. Divisez le document.");
    for(let i=1;i<=doc.numPages;i++){
      progress("Lecture PDF : page "+i+" / "+doc.numPages);
      const page=await doc.getPage(i);
      const content=await page.getTextContent();
      const text=content.items.map(item => typeof item.str==="string" ? item.str+(item.hasEOL?"\n":" ") : "").join("").trim();
      page.cleanup();
      if(!text)throw Error("Page "+i+" sans texte sélectionnable : PDF scanné, page vide ou image. Importez cette page comme capture ou utilisez un PDF textuel.");
      length+=text.length+2;
      if(length>MAX_TEXT)throw Error("Le texte dépasse 1 million de caractères.");
      result.push(text);
    }
    return limit(result.join("\n\n"));
  }finally{await task.destroy().catch(()=>{});}
}
// DOCX is a ZIP of XML parts. Read only selected text XML entries; bounded
// decompression via the platform's DecompressionStream. No external service.
async function docx(file,progress) {
  const a=new Uint8Array(await file.arrayBuffer()),d=new DataView(a.buffer);
  const u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true);
  let e=-1;
  for(let i=a.length-22;i>=Math.max(0,a.length-65557);i--) {
    if(u32(i)===0x06054b50 && i+22+u16(i+20)===a.length){e=i;break;}
  }
  if(e<0 || u16(e+4)!==0 || u16(e+6)!==0 || u16(e+8)!==u16(e+10))throw Error("Fichier DOCX non valide ou archive non prise en charge.");
  const number=u16(e+10), end=u32(e+12)+u32(e+16);
  if(number>10000 || end>e)throw Error("Archive DOCX trop complexe.");
  let p=u32(e+16),total=0;
  const parts=[];
  for(let i=0;i<number;i++){
    if(p+46>end || u32(p)!==0x02014b50)throw Error("Archive DOCX endommagée.");
    const flags=u16(p+8),method=u16(p+10),size=u32(p+20),raw=u32(p+24),nameLen=u16(p+28),extra=u16(p+30),comment=u16(p+32),offset=u32(p+42);
    if(p+46+nameLen+extra+comment>end)throw Error("Archive DOCX endommagée.");
    const name=new TextDecoder().decode(a.slice(p+46,p+46+nameLen));
    p+=46+nameLen+extra+comment;
    if(!/^word\/(?:document|header\d+|footer\d+|footnotes|endnotes|comments)\.xml$/i.test(name))continue;
    if(flags&1 || ![0,8].includes(method) || raw>25_000_000 || total+raw>25_000_000 || offset+30>a.length || u32(offset)!==0x04034b50)throw Error("Document protégé ou trop volumineux.");
    total+=raw;
    const start=offset+30+u16(offset+26)+u16(offset+28);
    if(start+size>a.length)throw Error("Archive DOCX endommagée.");
    let bytes;
    if(method===0){bytes=a.slice(start,start+size);}
    else {
      const reader=new Blob([a.slice(start,start+size)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const chunks=[];let n=0;
      try{while(true){const {value,done}=await reader.read();if(done)break;n+=value.length;if(n>raw||n>25_000_000)throw Error("Décompression DOCX excessive.");chunks.push(value);}}
      finally{await reader.cancel().catch(()=>{});}
      bytes=new Uint8Array(n);let pos=0;for(const c of chunks){bytes.set(c,pos);pos+=c.length;}
    }
    if(bytes.length!==raw)throw Error("Archive DOCX endommagée.");
    const xml=new TextDecoder().decode(bytes);
    if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error("XML DOCX non pris en charge.");
    const doc=new DOMParser().parseFromString(xml,"application/xml");
    if(doc.getElementsByTagName("parsererror").length)throw Error("XML DOCX invalide.");
    const paragraphs=[];
    for(const paragraph of doc.getElementsByTagNameNS("*","p")){
      if(paragraph.namespaceURI!=="http://schemas.openxmlformats.org/wordprocessingml/2006/main" && paragraph.namespaceURI!=="http://purl.oclc.org/ooxml/wordprocessingml/main")continue;
      let s="";
      const walk=node=>{
        if(node.nodeType!==1)return;
        // Nested text-box paragraphs are handled separately.
        if(node!==paragraph && node.localName==="p")return;
        if(["t","delText","instrText"].includes(node.localName)){s+=node.textContent;return;}
        if(node.localName==="tab"){s+="\t";return;}
        if(["br","cr"].includes(node.localName)){s+="\n";return;}
        for(const child of node.children)walk(child);
      };
      walk(paragraph);
      if(s)paragraphs.push(s);
    }
    parts.push({name,text:paragraphs.join("\n")});
    progress("Lecture des parties du document Word…");
  }
  if(!parts.some(part=>part.name.toLowerCase()==="word/document.xml"))throw Error("Document Word principal introuvable.");
  parts.sort((x,y)=>Number(y.name==="word/document.xml")-Number(x.name==="word/document.xml"));
  return limit(parts.map(part=>part.text).filter(Boolean).join("\n\n"));
}
export async function importDocument(file, progress=()=>{}) {
  if(!file || file.size>MAX_BYTES)throw Error("Fichier trop volumineux : maximum 20 Mo.");
  const ext=file.name.split(".").pop().toLowerCase();
  if(ext==="pdf")return pdf(file,progress);
  if(ext==="docx")return docx(file,progress);
  if(["txt","csv","tsv","log","json","xml","md","ini","cfg","yaml","yml"].includes(ext))return plain(file);
  throw Error("Format non pris en charge. Utilisez TXT, CSV, LOG, PDF textuel ou DOCX.");
}
