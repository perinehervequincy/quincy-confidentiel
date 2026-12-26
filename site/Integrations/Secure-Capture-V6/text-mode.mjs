import {scanExtended as initialScan} from "../../NLP/hybrid-capture-v5.mjs";
import {scanExtended as checkScan} from "./Verification/NLP/hybrid-capture-v5.mjs";
import {scanWithAliases,renderFindings,redactText,isOnlyMarker} from "./capture-utils.mjs?v=20261224-v72";
import {importDocument} from "./document-import.mjs?v=20261224-v72";
export function setupTextMode({getClassifier,imageBusy}) {
  const $=id=>document.getElementById(id);
  const input=$("textOriginal"),out=$("textProtected"),status=$("textStatus");
  const human=$("textHuman"),findingsList=$("textFindings"),residualList=$("textResidual");
  const reveal=$("textReveal");
  const MAX=1_000_000;
  let busy=false,analysed=false,verified=null,findings=[],show=false;
  const message=t=>{status.textContent=t;};
  function controls(){
    const valid=!busy && analysed && verified!==null && verified===out.value;
    $("modeImage").disabled=busy;
    input.disabled=busy;
    $("documentInput").disabled=busy;
    $("textClear").disabled=busy;
    $("textAnalyse").disabled=busy||!input.value.trim()||input.value.length>MAX;
    out.disabled=busy||!analysed;
    $("textVerify").disabled=busy||!analysed;
    reveal.disabled=busy||!findings.length;
    human.disabled=!valid;
    $("textCopy").disabled=!valid||!human.checked||!navigator.clipboard?.writeText;
    $("textExport").disabled=!valid||!human.checked;
  }
  function invalidate(){
    verified=null;human.checked=false;residualList.replaceChildren();controls();
  }
  function resetResult(){
    analysed=false;out.value="";findings=[];show=false;
    reveal.textContent="Afficher les valeurs originales";reveal.setAttribute("aria-pressed","false");
    findingsList.replaceChildren();invalidate();
  }
  function clear(){input.value="";resetResult();message("En attente d’un texte ou d’un document.");controls();}
  async function importFile(file){
    if(busy||imageBusy())return;
    busy=true;controls();message("Importation locale en cours…");
    try{const text=await importDocument(file,message);input.value=text;resetResult();message("Document importé. "+text.length+" caractères. Vérifiez le texte extrait puis lancez l’analyse.");}
    catch(e){message("Import non effectué : "+(e.message||"document illisible"));}
    finally{busy=false;$("documentInput").value="";controls();}
  }
  input.addEventListener("input",()=>{resetResult();message(input.value.length>MAX?"Texte trop long : maximum 1 million de caractères.":"Texte modifié. Lancez une nouvelle analyse.");});
  out.addEventListener("input",()=>{invalidate();message("Résultat modifié : nouvelle vérification obligatoire.");});
  $("textClear").addEventListener("click",clear);
  $("documentInput").addEventListener("change",e=>{const f=e.target.files?.[0];if(f)importFile(f);});
  reveal.addEventListener("click",()=>{
    show=!show;reveal.setAttribute("aria-pressed",String(show));reveal.textContent=show?"Masquer les valeurs originales":"Afficher les valeurs originales";
    renderFindings(findingsList,findings,show);
  });
  $("textAnalyse").addEventListener("click",async()=>{
    if(busy||imageBusy()||!input.value.trim()||input.value.length>MAX)return;
    const original=input.value;busy=true;resetResult();controls();
    try{
      message("Initialisation de l’IA locale. La première utilisation peut prendre environ 2 minutes ou plus…");
      const classifier=await getClassifier();
      message("Analyse du texte complet en cours…");
      const scan=await scanWithAliases(initialScan,original,classifier);
      findings=scan.findings.map(f=>({...f,value:original.slice(f.start,f.end)}));
      renderFindings(findingsList,findings,false);
      out.value=redactText(original,findings);
      analysed=scan.nlp_complete===true;
      message(analysed?findings.length+" information(s) détectée(s). Relisez le résultat, complétez les masques puis vérifiez.":"Analyse IA incomplète. Aucun export autorisé ; relancez l’analyse.");
    }catch{message("Analyse interrompue. Réessayez.");resetResult();}
    finally{busy=false;controls();}
  });
  $("textVerify").addEventListener("click",async()=>{
    if(busy||imageBusy()||!analysed)return;
    const text=out.value;if(text.length>MAX){invalidate();message("Résultat trop long.");return;}
    busy=true;invalidate();controls();
    try{
      message("Deuxième analyse du texte protégé…");
      const classifier=await getClassifier();
      const scan=await scanWithAliases(checkScan,text,classifier);
      const residual=scan.findings.map(f=>({...f,value:text.slice(f.start,f.end)})).filter(f=>!isOnlyMarker(f.value));
      renderFindings(residualList,residual,false);
      if(residual.length){
        const button=document.createElement("button");button.type="button";button.textContent="Afficher les valeurs résiduelles";button.setAttribute("aria-pressed","false");
        const list=document.createElement("div");
        renderFindings(list,residual,false);residualList.replaceChildren(button,list);
        button.addEventListener("click",()=>{const show=button.getAttribute("aria-pressed")!=="true";button.setAttribute("aria-pressed",String(show));button.textContent=show?"Masquer les valeurs résiduelles":"Afficher les valeurs résiduelles";renderFindings(list,residual,show);});
      }
      if(!scan.nlp_complete)message("Analyse IA incomplète : export bloqué. Relancez la vérification.");
      else if(residual.length)message(residual.length+" donnée(s) encore détectée(s). Modifiez le texte et vérifiez de nouveau.");
      else {verified=text;message("Aucune donnée résiduelle détectée. Confirmez votre relecture pour exporter.");}
    }catch{message("Vérification interrompue. Cliquez de nouveau sur Vérifier.");}
    finally{busy=false;controls();}
  });
  human.addEventListener("change",controls);
  const approved=()=>!busy&&analysed&&verified!==null&&verified===out.value&&human.checked;
  $("textExport").addEventListener("click",()=>{
    if(!approved())return;
    const url=URL.createObjectURL(new Blob([verified],{type:"text/plain;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="Quincy-Texte-Protege.txt";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  $("textCopy").addEventListener("click",async()=>{
    if(!approved())return;
    try{await navigator.clipboard.writeText(verified);message("Texte protégé copié.");}catch{message("Copie impossible. Utilisez l’export TXT.");}
  });
  window.addEventListener("pagehide",clear);
  controls();
  return {isBusy:()=>busy,importDocument:importFile,focus:()=>input.focus(),append(text){
    if(busy||imageBusy())return;
    if(input.value.length+text.length+1>MAX){message("Texte trop long.");return;}
    input.value+=(input.value?"\n":"")+text;input.dispatchEvent(new Event("input"));input.focus();
  }};
}
