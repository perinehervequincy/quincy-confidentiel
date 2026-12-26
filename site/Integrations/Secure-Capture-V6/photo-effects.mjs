// The output is a newly rendered raster. Effects use only local canvas pixels.
export function validBox(box,width,height) {
  if(!box||![box.x0,box.y0,box.x1,box.y1].every(Number.isFinite))return null;
  const b={x0:Math.max(0,Math.floor(box.x0)),y0:Math.max(0,Math.floor(box.y0)),
    x1:Math.min(width,Math.ceil(box.x1)),y1:Math.min(height,Math.ceil(box.y1))};
  return b.x1>b.x0&&b.y1>b.y0?b:null;
}
export function normalizeDrag(a,b,width,height){
  return validBox({x0:Math.min(a.x,b.x),y0:Math.min(a.y,b.y),x1:Math.max(a.x,b.x),y1:Math.max(a.y,b.y)},width,height);
}
function smooth(data,w,h,passes=2) {
  let src=new Uint8ClampedArray(data);
  for(let n=0;n<passes;n++){
    const result=new Uint8ClampedArray(src.length);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      for(let c=0;c<3;c++){
        let sum=0;
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          const xx=Math.max(0,Math.min(w-1,x+dx)),yy=Math.max(0,Math.min(h-1,y+dy));
          const weight=(dx===0?2:1)*(dy===0?2:1);
          sum+=weight*src[(yy*w+xx)*4+c];
        }
        result[i+c]=sum/16;
      }
      result[i+3]=255;
    }
    src.fill(0);src=result;
  }
  data.set(src);src.fill(0);
}
export const SYMBOLS=Object.freeze({
  question:{glyph:"?",color:"#334155",label:"? — Question"},
  heart:{glyph:"♥",color:"#be185d",label:"♥ — Cœur"},
  star:{glyph:"★",color:"#92400e",label:"★ — Étoile"},
  exclamation:{glyph:"!",color:"#1d4ed8",label:"! — Exclamation"},
  hash:{glyph:"#",color:"#5b21b6",label:"# — Dièse"},
  cross:{glyph:"×",color:"#991b1b",label:"× — Croix"},
  smile:{glyph:"☺",color:"#047857",label:"☺ — Sourire"},
  letters:{glyph:"A",color:"#0f766e",label:"ABC — Lettres personnalisées"}
});
export const SYMBOL_COLORS=Object.freeze({
  auto:null, pink:"#be185d", blue:"#1d4ed8", green:"#047857",
  purple:"#5b21b6", amber:"#92400e", black:"#111827", white:"#ffffff"
});
export function cleanLetters(text){
  return Array.from(String(text??"").normalize("NFC").replace(/[^\p{L}\p{N}]/gu,"")).slice(0,3).join("");
}
function drawSymbol(ctx,b,z){
  const symbol=Object.hasOwn(SYMBOLS,z.symbol)?SYMBOLS[z.symbol]:SYMBOLS.question;
  const glyph=z.symbol==="letters"?(cleanLetters(z.letters)||"A"):symbol.glyph;
  const fill=Object.hasOwn(SYMBOL_COLORS,z.symbolColor)?SYMBOL_COLORS[z.symbolColor]||symbol.color:symbol.color;
  const w=b.x1-b.x0,h=b.y1-b.y0;
  ctx.save();
  ctx.beginPath();ctx.rect(b.x0,b.y0,w,h);ctx.clip();
  // Opaque rectangular coverage is mandatory, including the corners.
  ctx.fillStyle=fill;ctx.fillRect(b.x0,b.y0,w,h);
  ctx.fillStyle=fill==="#ffffff"?"#111827":"#ffffff";
  const ink=ctx.fillStyle;
  if(["heart","star","smile","cross"].includes(z.symbol)){
    const size=Math.max(1,Math.min(w,h)*0.74);
    ctx.translate(b.x0+w/2,b.y0+h/2);ctx.scale(size,size);
    ctx.beginPath();
    if(z.symbol==="heart"){
      ctx.moveTo(0,0.43);ctx.bezierCurveTo(-0.15,0.27,-0.52,0.04,-0.5,-0.19);
      ctx.bezierCurveTo(-0.49,-0.48,-0.17,-0.54,0,-0.28);
      ctx.bezierCurveTo(0.17,-0.54,0.49,-0.48,0.5,-0.19);
      ctx.bezierCurveTo(0.52,0.04,0.15,0.27,0,0.43);ctx.closePath();ctx.fill();
    }else if(z.symbol==="star"){
      for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?0.21:0.49;const x=Math.cos(a)*r,y=Math.sin(a)*r;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}
      ctx.closePath();ctx.fill();
    }else if(z.symbol==="cross"){
      ctx.strokeStyle=ink;ctx.lineWidth=0.15;ctx.lineCap="round";
      ctx.moveTo(-0.32,-0.32);ctx.lineTo(0.32,0.32);ctx.moveTo(0.32,-0.32);ctx.lineTo(-0.32,0.32);ctx.stroke();
    }else{
      ctx.arc(0,0,0.46,0,Math.PI*2);ctx.fill();
      ctx.fillStyle=fill;ctx.beginPath();ctx.arc(-0.15,-0.14,0.055,0,Math.PI*2);ctx.arc(0.15,-0.14,0.055,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle=fill;ctx.lineWidth=0.055;ctx.lineCap="round";ctx.beginPath();ctx.arc(0,0.02,0.25,0.12*Math.PI,0.88*Math.PI);ctx.stroke();
    }
    ctx.restore();return;
  }
  ctx.textAlign="center";ctx.textBaseline="middle";
  const family='Arial, "Segoe UI Symbol", sans-serif';
  let size=Math.max(1,Math.floor(h*0.68));
  ctx.font="bold "+size+"px "+family;
  const measured=ctx.measureText(glyph).width;
  if(measured>w*0.80){size=Math.max(1,Math.floor(size*w*0.80/measured));ctx.font="bold "+size+"px "+family;}
  ctx.fillText(glyph,b.x0+w/2,b.y0+h/2,w*0.80);
  ctx.restore();
}
export function renderProtected(source,target,zones,effect,strength,makeCanvas=()=>document.createElement("canvas")){
  if(!source.width||!source.height||source.width*source.height>16_000_000)throw Error("INVALID_IMAGE");
  if(!["blur","pixel","opaque","symbol"].includes(effect))throw Error("INVALID_EFFECT");
  const w=source.width,h=source.height;
  target.width=w;target.height=h;
  const ctx=target.getContext("2d",{alpha:false});
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,w,h);ctx.drawImage(source,0,0);
  const intensity=Math.max(25,Math.min(100,Number(strength)||80));
  const shortSamples=Math.max(2,Math.round(20-(intensity-25)/75*18));
  for(const z of zones){
    if(!z.selected)continue;
    const b=validBox(z.bbox,w,h);if(!b)throw Error("INVALID_ZONE");
    const bw=b.x1-b.x0,bh=b.y1-b.y0;
    ctx.fillStyle="#000000";ctx.fillRect(b.x0,b.y0,bw,bh);
    if(effect==="opaque")continue;
    if(effect==="symbol"){drawSymbol(ctx,b,z);continue;}
    const scale=Math.min(1,shortSamples/Math.min(bw,bh),64/Math.max(bw,bh));
    const sw=Math.max(1,Math.round(bw*scale)),sh=Math.max(1,Math.round(bh*scale));
    const crop=makeCanvas();crop.width=sw;crop.height=sh;
    const sc=crop.getContext("2d",{alpha:false,willReadFrequently:true});
    sc.fillStyle="#ffffff";sc.fillRect(0,0,sw,sh);
    sc.imageSmoothingEnabled=true;sc.imageSmoothingQuality="high";
    sc.drawImage(source,b.x0,b.y0,bw,bh,0,0,sw,sh);
    if(effect==="blur"){
      const image=sc.getImageData(0,0,sw,sh);
      smooth(image.data,sw,sh,2);sc.putImageData(image,0,0);image.data.fill(0);
    }
    ctx.imageSmoothingEnabled=effect==="blur";ctx.imageSmoothingQuality="high";
    ctx.drawImage(crop,0,0,sw,sh,b.x0,b.y0,bw,bh);
    crop.width=1;crop.height=1;
  }
}
