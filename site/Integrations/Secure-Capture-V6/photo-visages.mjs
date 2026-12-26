import {validBox,normalizeDrag,renderProtected,SYMBOLS,SYMBOL_COLORS,cleanLetters} from "./photo-effects.mjs?v=20261226-v74";
const $=id=>document.getElementById(id);
const original=$("photoOriginal"),overlay=$("photoOverlay"),protectedCanvas=$("photoProtected");
const ctx=original.getContext("2d",{alpha:false});
const octx=overlay.getContext("2d");
const MAX_BYTES=30_000_000,MAX_PIXELS=16_000_000;
let generation=0,revision=0,busy=false,hasPhoto=false,manualMode=false,nextId=1;
let zones=[],effect="blur",strength=80,drag=null,approved=null,approvedRevision=-1,renderFrame=0,renderPending=false,renderError=false;
const supported=["image/jpeg","image/png","image/webp","image/avif"];
function status(t){$("photoStatus").textContent=t;}
function feedback(t){$("photoExportStatus").textContent=t;}
function controls(){
  const selected=zones.filter(z=>z.selected).length;
  $("photoInput").disabled=busy;
  $("photoDetect").disabled=busy||!hasPhoto;
  $("photoClear").disabled=busy||!hasPhoto;
  $("photoWorkspace").hidden=!hasPhoto;
  $("photoExport").hidden=!hasPhoto;
  $("photoProgress").hidden=!busy;
  $("photoManual").disabled=busy||!hasPhoto;
  $("photoManual").setAttribute("aria-pressed",String(manualMode));
  $("photoManual").textContent=manualMode?"Terminer l’ajout manuel":"Ajouter une zone manuelle";
  $("photoManualHint").hidden=!manualMode;
  overlay.classList.toggle("manual",manualMode);
  $("photoAll").disabled=busy||!zones.length;
  $("photoNone").disabled=busy||!selected;
  $("photoFaceCount").textContent=String(zones.filter(z=>z.source==="auto").length);
  $("photoSelectedCount").textContent=String(selected);
  $("photoStrengthBox").hidden=(effect==="opaque"||effect==="symbol");
  $("photoStrength").disabled=busy||(effect==="opaque"||effect==="symbol");
  for(const radio of document.querySelectorAll('input[name="effect"]'))radio.disabled=busy;
  $("photoReviewInfo").textContent=selected
    ? selected+" zone(s) protégée(s). Vérifiez aussi les visages non détectés et les données hors de ce mode."
    : "Aucune zone sélectionnée : la photo serait inchangée. Sélectionnez au moins un visage ou ajoutez une zone.";
  $("photoReview").disabled=busy||!hasPhoto||renderPending||renderError||!selected||!!drag;
  const valid=!busy&&!renderPending&&!renderError&&!drag&&approved!==null&&approvedRevision===revision&&$("photoReview").checked;
  $("photoDownload").disabled=!valid;
  $("photoCopy").disabled=!valid||!navigator.clipboard?.write||typeof ClipboardItem==="undefined";
}
function invalidate(){
  revision++;approved=null;approvedRevision=-1;$("photoReview").checked=false;
  feedback("");
}
function finishRender(){
  renderFrame=0;
  if(!hasPhoto){renderPending=false;controls();return;}
  try{renderProtected(original,protectedCanvas,zones,effect,strength);renderError=false;}
  catch{protectedCanvas.width=1;protectedCanvas.height=1;renderError=true;status("Impossible de produire l’aperçu. Réessayez ou utilisez le masque opaque.");}
  renderPending=false;controls();
}
function update({list=true}={}){
  invalidate();
  if(hasPhoto){
    renderPending=true;
    if(renderFrame)cancelAnimationFrame(renderFrame);
    renderFrame=requestAnimationFrame(finishRender);
  }
  drawOverlay();
  if(list)renderList();
  controls();
}
function drawOverlay(){
  octx.clearRect(0,0,overlay.width,overlay.height);
  if(!hasPhoto)return;
  const factor=Math.max(1,overlay.width/Math.max(1,overlay.getBoundingClientRect().width));
  const size=Math.max(14,Math.round(15*factor));
  octx.lineWidth=Math.max(2,2*factor);octx.font="bold "+size+"px Arial";
  octx.textBaseline="top";
  for(const z of zones){
    const b=z.bbox,color=z.selected?"#34d399":"#fbbf24";
    octx.strokeStyle=color;
    octx.setLineDash(z.selected?[]:[7*factor,4*factor]);
    octx.strokeRect(b.x0,b.y0,b.x1-b.x0,b.y1-b.y0);
    const label=z.source==="auto"?"Visage "+z.number:"Zone "+z.number;
    const labelWidth=octx.measureText(label).width+8*factor;
    const x=Math.max(0,Math.min(b.x0,overlay.width-labelWidth)),y=Math.max(0,b.y0-size-5*factor);
    octx.fillStyle=z.selected?"#047857":"#92400e";
    octx.fillRect(x,y,labelWidth,size+5*factor);
    octx.fillStyle="#ffffff";octx.fillText(label,x+4*factor,y+2*factor);
  }
  if(drag){
    const b=normalizeDrag(drag.start,drag.end,overlay.width,overlay.height);
    if(b){octx.setLineDash([6*factor,4*factor]);octx.strokeStyle="#38bdf8";octx.strokeRect(b.x0,b.y0,b.x1-b.x0,b.y1-b.y0);}
  }
  octx.setLineDash([]);
}
function renderList(){
  const list=$("photoZones");list.replaceChildren();
  if(!zones.length){
    const p=document.createElement("p");p.className="hint";p.textContent="Aucune zone pour le moment. Ajoutez-en une manuellement si nécessaire.";list.append(p);return;
  }
  for(const z of zones){
    const row=document.createElement("div");row.className="photo-zone";
    const label=document.createElement("label"),box=document.createElement("input");
    box.type="checkbox";box.checked=z.selected;box.disabled=busy;
    box.addEventListener("change",()=>{if(busy)return;z.selected=box.checked;update({list:false});});
    const caption=document.createElement("span");caption.textContent=(z.source==="auto"?"Visage ":"Zone manuelle ")+z.number;
    label.append(box,caption);row.append(label);
    if(z.source==="manual"){
      const remove=document.createElement("button");remove.type="button";remove.textContent="Supprimer";remove.disabled=busy;
      remove.addEventListener("click",()=>{if(busy)return;zones=zones.filter(item=>item.id!==z.id);update();});
      row.append(remove);
    }
    if(effect==="symbol"){
      row.classList.add("photo-zone-symbol");
      const editor=document.createElement("div");editor.className="symbol-editor";
      const choice=document.createElement("select");
      choice.setAttribute("aria-label","Motif pour "+caption.textContent);
      for(const [key,item] of Object.entries(SYMBOLS)){
        const option=document.createElement("option");option.value=key;option.textContent=item.label;choice.append(option);
      }
      choice.value=z.symbol||"question";choice.disabled=busy;
      const letters=document.createElement("input");letters.type="text";letters.maxLength=6;
      letters.placeholder="ABC";letters.value=z.letters||"";
      letters.setAttribute("aria-label","Lettres pour "+caption.textContent);
      letters.hidden=choice.value!=="letters";letters.disabled=busy;
      const colors=document.createElement("select");colors.setAttribute("aria-label","Couleur pour "+caption.textContent);
      const colorNames={auto:"Couleur automatique",pink:"Rose",blue:"Bleu",green:"Vert",purple:"Violet",amber:"Ocre",black:"Noir",white:"Blanc"};
      for(const key of Object.keys(SYMBOL_COLORS)){
        const option=document.createElement("option");option.value=key;option.textContent=colorNames[key];colors.append(option);
      }
      colors.value=z.symbolColor||"auto";colors.disabled=busy;
      choice.addEventListener("change",()=>{if(busy)return;z.symbol=choice.value;letters.hidden=z.symbol!=="letters";update({list:false});});
      letters.addEventListener("input",()=>{if(busy)return;z.letters=cleanLetters(letters.value);letters.value=z.letters;update({list:false});});
      colors.addEventListener("change",()=>{if(busy)return;z.symbolColor=colors.value;update({list:false});});
      editor.append(choice,letters,colors);row.append(editor);
    }
    list.append(row);
  }
}
function clearPhoto(){
  generation++;hasPhoto=false;busy=false;manualMode=false;drag=null;zones=[];nextId=1;
  if(renderFrame)cancelAnimationFrame(renderFrame);renderFrame=0;renderPending=false;renderError=false;
  original.width=1;original.height=1;overlay.width=1;overlay.height=1;protectedCanvas.width=1;protectedCanvas.height=1;
  $("photoInput").value="";invalidate();renderList();controls();
  status("Importez une photo pour commencer.");
}
async function loadPhoto(file){
  if(busy||!file)return;
  if(!supported.includes(file.type)&&!(file.type===""&&/\.(jpe?g|png|webp|avif)$/i.test(file.name||""))){
    status("Format non pris en charge. Utilisez PNG, JPG, WebP ou AVIF.");return;
  }
  if(file.size>MAX_BYTES){status("La photo dépasse 30 Mo.");return;}
  clearPhoto();const token=generation;busy=true;controls();status("Ouverture de la photo…");
  let bitmap;
  try{
    bitmap=await createImageBitmap(file);
    if(token!==generation)return;
    const scale=Math.min(1,Math.sqrt(MAX_PIXELS/(bitmap.width*bitmap.height)),8192/Math.max(bitmap.width,bitmap.height));
    const w=Math.max(1,Math.floor(bitmap.width*scale)),h=Math.max(1,Math.floor(bitmap.height*scale));
    if(!w||!h)throw Error("INVALID_IMAGE");
    original.width=w;original.height=h;
    ctx.fillStyle="#ffffff";ctx.fillRect(0,0,w,h);ctx.drawImage(bitmap,0,0,w,h);
    overlay.width=w;overlay.height=h;
    hasPhoto=true;busy=false;
    const dimensions=w+" × "+h+" pixels"+(scale<1?" (photo redimensionnée pour la mémoire du navigateur)":"");
    status("Photo importée : "+dimensions+". Détection des visages…");update();
    await detect();
  }catch{if(token===generation){clearPhoto();status("Impossible d’ouvrir cette photo.");}}
  finally{bitmap?.close();if(token===generation){busy=false;controls();}}
}
async function detect(){
  if(!hasPhoto||busy)return;
  const token=generation;busy=true;manualMode=false;drag=null;invalidate();renderList();controls();
  status("Détection locale des visages en cours… Le premier chargement peut prendre quelques secondes.");
  try{
    const engine=await import("../../Vision/face-detector.mjs");
    const result=await engine.detectFaces(original);
    if(token!==generation)return;
    const oldManual=zones.filter(z=>z.source==="manual");
    const detected=result.regions.map((r,i)=>{
      const bbox=validBox(r.bbox,original.width,original.height);
      if(!bbox)throw Error("INVALID_FACE");
      return{id:nextId++,number:i+1,source:"auto",selected:true,bbox};
    });
    zones=[...detected,...oldManual];
    status(detected.length
      ? detected.length+" visage(s) détecté(s) et sélectionné(s). Décochez ceux que vous souhaitez laisser visibles."
      : "Aucun visage détecté. Ajoutez les zones à protéger manuellement si nécessaire.");
  }catch{if(token===generation)status("Détection indisponible. Vous pouvez protéger les visages manuellement.");}
  finally{if(token===generation){busy=false;update();}}
}
function point(e){
  const r=overlay.getBoundingClientRect();
  return{x:Math.max(0,Math.min(overlay.width,(e.clientX-r.left)*overlay.width/r.width)),
    y:Math.max(0,Math.min(overlay.height,(e.clientY-r.top)*overlay.height/r.height))};
}
overlay.addEventListener("pointerdown",e=>{
  if(busy||!hasPhoto||e.button!==0)return;
  const p=point(e);
  if(manualMode){
    invalidate();drag={id:e.pointerId,start:p,end:p};overlay.setPointerCapture(e.pointerId);drawOverlay();controls();e.preventDefault();
  }else{
    const z=[...zones].reverse().find(z=>p.x>=z.bbox.x0&&p.x<=z.bbox.x1&&p.y>=z.bbox.y0&&p.y<=z.bbox.y1);
    if(z){z.selected=!z.selected;update();}
  }
});
overlay.addEventListener("pointermove",e=>{if(drag&&drag.id===e.pointerId){drag.end=point(e);drawOverlay();}});
overlay.addEventListener("pointerup",e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const b=normalizeDrag(drag.start,point(e),original.width,original.height);
  drag=null;
  if(overlay.hasPointerCapture(e.pointerId))overlay.releasePointerCapture(e.pointerId);
  if(b&&b.x1-b.x0>=5&&b.y1-b.y0>=5){
    const id=nextId++;zones.push({id,number:id,source:"manual",selected:true,bbox:b});
    status("Zone manuelle ajoutée.");
  }
  update();
});
function cancelDrag(e){if(drag&&drag.id===e.pointerId){drag=null;drawOverlay();controls();}}
overlay.addEventListener("pointercancel",cancelDrag);overlay.addEventListener("lostpointercapture",cancelDrag);
$("photoInput").addEventListener("change",e=>{const f=e.target.files?.[0];if(f)void loadPhoto(f);});
$("photoDetect").addEventListener("click",detect);
$("photoClear").addEventListener("click",()=>{if(!busy)clearPhoto();});
$("photoAll").addEventListener("click",()=>{if(!busy){zones.forEach(z=>z.selected=true);update();}});
$("photoNone").addEventListener("click",()=>{if(!busy){zones.forEach(z=>z.selected=false);update();}});
$("photoManual").addEventListener("click",()=>{if(!busy&&hasPhoto){manualMode=!manualMode;controls();}});
for(const radio of document.querySelectorAll('input[name="effect"]'))radio.addEventListener("change",()=>{
  if(!radio.checked||busy)return;
  effect=radio.value;
  $("photoEffectHint").textContent=effect==="opaque"?"Les zones sélectionnées seront entièrement recouvertes en noir.":effect==="pixel"?"Les zones sélectionnées seront pixellisées.":effect==="symbol"?"Choisissez un motif, des lettres et une couleur pour chaque visage. Le fond opaque recouvre toute la zone.":"Les zones sélectionnées seront floutées.";
  update();
});
$("photoStrength").addEventListener("input",()=>{
  if(busy)return;strength=Number($("photoStrength").value);
  $("photoStrengthValue").textContent=strength+" %";update({list:false});
});
$("photoReview").addEventListener("change",async()=>{
  approved=null;approvedRevision=-1;controls();
  if(!$("photoReview").checked||busy||renderPending||renderError||drag||!zones.some(z=>z.selected))return;
  const token=revision;
  feedback("Préparation du PNG protégé…");
  try{
    const blob=await new Promise((resolve,reject)=>protectedCanvas.toBlob(b=>b&&b.type==="image/png"?resolve(b):reject(Error("PNG_FAILED")),"image/png"));
    if(token!==revision||!$("photoReview").checked)return;
    approved=blob;approvedRevision=token;feedback("Photo prête à exporter.");
  }catch{if(token===revision){$("photoReview").checked=false;feedback("Impossible de créer le PNG. Réessayez.");}}
  finally{controls();}
});
function approvedBlob(){return !busy&&!renderPending&&!renderError&&!drag&&$("photoReview").checked&&approvedRevision===revision?approved:null;}
$("photoDownload").addEventListener("click",()=>{
  const blob=approvedBlob();if(!blob)return;
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download="Quincy-Photo-Protegee-"+Date.now()+".png";document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30_000);feedback("Téléchargement de la photo protégée lancé.");
});
$("photoCopy").addEventListener("click",async()=>{
  const blob=approvedBlob();if(!blob)return;
  try{await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);feedback("Photo protégée copiée. Collez-la dans une application compatible avec les images.");}
  catch{feedback("Copie impossible. Utilisez l’export PNG.");}
});
document.addEventListener("paste",e=>{
  if(busy)return;
  const item=Array.from(e.clipboardData?.items||[]).find(i=>i.kind==="file"&&i.type.startsWith("image/"));
  if(item){e.preventDefault();const f=item.getAsFile();if(f)void loadPhoto(f);}
});
document.addEventListener("dragover",e=>{if(Array.from(e.dataTransfer?.types||[]).includes("Files")){e.preventDefault();$("photoDrop").classList.add("is-dragging");}});
document.addEventListener("dragleave",e=>{if(!e.relatedTarget)$("photoDrop").classList.remove("is-dragging");});
document.addEventListener("drop",e=>{
  if(!e.dataTransfer?.files?.length)return;
  e.preventDefault();$("photoDrop").classList.remove("is-dragging");
  if(busy)return;
  if(e.dataTransfer.files.length!==1){status("Importez une seule photo à la fois.");return;}
  void loadPhoto(e.dataTransfer.files[0]);
});
window.addEventListener("pagehide",clearPhoto);
clearPhoto();
