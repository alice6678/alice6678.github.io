import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";
const root=process.cwd(), mime={".html":"text/html; charset=utf-8",".png":"image/png",".webp":"image/webp",".svg":"image/svg+xml",".jpg":"image/jpeg"};
const server=createServer(async(req,res)=>{try{const p=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);const f=resolve(root,p==="/"?"index.html":p.slice(1));if(!f.startsWith(root+sep)&&f!==resolve(root,"index.html"))throw Error("bad path");res.writeHead(200,{"content-type":mime[extname(f)]||"application/octet-stream","cache-control":"no-store"});res.end(await readFile(f));}catch{res.writeHead(404);res.end("Not found");}});
await new Promise(r=>server.listen(4174,"127.0.0.1",r));
const browser=await chromium.launch({headless:true}), results=[];
try{
 const cases=[
  {name:"small-desktop",w:900,h:1200,type:"image/jpeg",quality:.94,alpha:false,slow:false,vp:{width:1365,height:900}},
  {name:"large-slow-desktop",w:2400,h:3200,type:"image/jpeg",quality:.98,alpha:false,slow:true,vp:{width:1365,height:900}},
  {name:"transparent-mobile",w:1400,h:1800,type:"image/png",quality:1,alpha:true,slow:false,vp:{width:390,height:844}}
 ];
 for(const t of cases){
  const ctx=await browser.newContext({viewport:t.vp}),page=await ctx.newPage(),events=[];let cloudStatus=null,waUrl=null;
  await page.exposeFunction("__qaEvent",e=>events.push(e));await page.addInitScript(()=>window.addEventListener("ta3liii9a:analytics",e=>window.__qaEvent?.(e.detail)));
  await page.route("https://wa.me/**",async route=>{waUrl=route.request().url();await route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><title>QA handoff</title>"});});
  page.on("response",r=>{if(r.url().includes("api.cloudinary.com/v1_1/lnp5bkml/image/upload"))cloudStatus=r.status();});
  await page.goto("http://127.0.0.1:4174/",{waitUntil:"domcontentloaded"});
  if(t.slow){const cdp=await ctx.newCDPSession(page);await cdp.send("Network.enable");await cdp.send("Network.emulateNetworkConditions",{offline:false,latency:350,downloadThroughput:1572864,uploadThroughput:131072,connectionType:"cellular3g"});}
  const data=await page.evaluate(async({w,h,type,quality,alpha})=>{const c=document.createElement("canvas");c.width=w;c.height=h;const x=c.getContext("2d",{alpha:true});if(alpha){for(let i=0;i<42;i++){x.fillStyle="rgba(140,100,35,"+(.15+(i%7)*.1)+")";x.beginPath();x.arc(i*173%w,i*251%h,45+i%11*16,0,Math.PI*2);x.fill();}}else{const im=x.createImageData(w,h);let s=123456789;for(let i=0;i<im.data.length;i+=4){s=(1664525*s+1013904223)>>>0;let n=s>>>24;im.data[i]=n;im.data[i+1]=n*3%256;im.data[i+2]=n*7%256;im.data[i+3]=255;}x.putImageData(im,0,0);}const b=await new Promise(r=>c.toBlob(r,type,quality));const a=new Uint8Array(await b.arrayBuffer());let bin="";for(let i=0;i<a.length;i+=32768)bin+=String.fromCharCode(...a.subarray(i,i+32768));return "data:"+b.type+";base64,"+btoa(bin);},t);
  const buffer=Buffer.from(data.split(",")[1],"base64"),originalBytes=buffer.length;
  await page.locator("#customImage").setInputFiles({name:"ta3liii9a-live-qa-"+t.name+(t.alpha?".png":".jpg"),mimeType:t.type,buffer});
  await page.locator("#customName").fill("Ta3liii9a QA");await page.locator("#customCity").fill("Fes");await page.locator("#customPhone").fill("+212600000000");await page.locator("#customSize").selectOption({label:"A3 — 29.7 × 42 cm"});await page.locator("#customSubmit").click();
  let progress=false;if(t.slow){await page.waitForFunction(()=>{const v=Number(document.getElementById("customUploadTrack")?.getAttribute("aria-valuenow")||0);return v>0&&v<100;},{timeout:60000});progress=true;}
  await page.waitForURL(u=>u.hostname==="wa.me",{timeout:150000});await page.waitForTimeout(250);
  const prep=events.find(e=>e.event==="custom_image_prepared"),done=events.find(e=>e.event==="custom_upload_success");
  if(!prep||!done)throw Error(t.name+": missing compression/upload event");
  if(cloudStatus!==200)throw Error(t.name+": real Cloudinary HTTP "+cloudStatus);
  if(!waUrl||!new URL(waUrl).searchParams.get("text")?.includes("https://res.cloudinary.com/lnp5bkml/image/upload/"))throw Error(t.name+": missing valid uploaded URL in WhatsApp message");
  if(prep.print_width!==t.w||prep.print_height!==t.h)throw Error(t.name+": dimensions changed");
  if(t.alpha&&!prep.transparency_preserved)throw Error(t.name+": alpha channel not preserved");
  results.push({case:t.name,device:t.vp.width<500?"mobile":"desktop",original_bytes:originalBytes,uploaded_bytes:prep.prepared_bytes,reduction_percent:prep.reduction_percent,mime_type:prep.mime_type,dimensions:t.w+"x"+t.h,transparency_preserved:prep.transparency_preserved,cloudinary_http:cloudStatus,upload_duration_ms:done.upload_duration_ms,real_intermediate_progress:progress,whatsapp_handoff:true});
  await ctx.close();
 }
 await mkdir("artifacts",{recursive:true});\n await writeFile("artifacts/custom-upload-live-qa.json",JSON.stringify({live_cloudinary_tests:"PASS",mocking:false,results},null,2));\n console.log(JSON.stringify({live_cloudinary_tests:"PASS",mocking:false,results},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));}
