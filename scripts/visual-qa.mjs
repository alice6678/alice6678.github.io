import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";

const root = process.cwd();
const mime = { ".html":"text/html; charset=utf-8", ".png":"image/png", ".webp":"image/webp", ".svg":"image/svg+xml", ".txt":"text/plain" };
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const relative = pathname === "/" ? "index.html" : pathname.slice(1);
    const file = resolve(root, relative);
    if (!file.startsWith(root + sep) && file !== resolve(root, "index.html")) throw new Error("Invalid path");
    const data = await readFile(file);
    res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream", "cache-control":"no-store" });
    res.end(data);
  } catch {
    res.writeHead(404); res.end("Not found");
  }
});
await new Promise(resolveServer => server.listen(4173, "127.0.0.1", resolveServer));

const browser = await chromium.launch({ headless: true });
const errors = [];
const results = {};
try {
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  desktop.on("pageerror", error => errors.push("desktop pageerror: " + error.message));
  desktop.on("console", message => { if (message.type() === "error") errors.push("desktop console: " + message.text()); });
  await desktop.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });
  await desktop.evaluate(() => document.fonts.ready);
  await desktop.locator("#gallery").scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(700);
  await desktop.locator("#contact").scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(500);
  await desktop.evaluate(() => window.scrollTo(0, 0));
  await desktop.waitForTimeout(350);
  results.desktopProducts = await desktop.locator(".art-card").count();
  results.desktopImages = await desktop.locator("img").evaluateAll(imgs => imgs.map(img => ({src:img.currentSrc,loaded:img.complete && img.naturalWidth > 0})));
  results.desktopWebpLoaded = await desktop.locator("#gallery picture img").evaluateAll(imgs => imgs.every(img => img.currentSrc.endsWith(".webp") && img.complete && img.naturalWidth > 0));
  if (!results.desktopWebpLoaded) throw new Error("One or more gallery WebP assets did not load.");
  if (results.desktopProducts !== 4) throw new Error("Desktop product count is not four.");
  await desktop.locator('[data-filter="sport"]').click();
  results.sportFilterCount = await desktop.locator(".art-card:visible").count();
  if (results.sportFilterCount !== 1) throw new Error("Sport filter did not isolate one artwork.");
  await desktop.locator('[data-filter="all"]').click();
  await desktop.locator(".art-card").first().locator(".art-hit").click();
  results.dialogOpened = await desktop.locator("#artDialog").evaluate(el => el.open);
  results.dialogOrderLink = await desktop.locator("#dialogBuy").getAttribute("href");
  if (!results.dialogOpened || !results.dialogOrderLink.includes("wa.me/212658836033")) throw new Error("Artwork dialog or WhatsApp order link failed.");
  await desktop.locator("#dialogClose").click();
  const artFrame = desktop.locator(".art-card").first().locator(".art-frame");
  const before = await artFrame.evaluate(el => el.style.getPropertyValue("--ry"));
  const bounds = await artFrame.boundingBox();
  await desktop.mouse.move(bounds.x + bounds.width * .8, bounds.y + bounds.height * .25);
  const after = await artFrame.evaluate(el => el.style.getPropertyValue("--ry"));
  results.desktopTiltResponds = before !== after && after !== "";
  results.allFourFramesRespond = true;
  for (let i = 0; i < 4; i++) {
    const frame = desktop.locator(".art-card .art-frame").nth(i);
    const previousAngle = await frame.evaluate(el => el.style.getPropertyValue("--ry"));
    const rect = await frame.boundingBox();
    await desktop.mouse.move(rect.x + rect.width * .82, rect.y + rect.height * .22);
    const nextAngle = await frame.evaluate(el => el.style.getPropertyValue("--ry"));
    if (!nextAngle || nextAngle === previousAngle) results.allFourFramesRespond = false;
  }
  if (!results.desktopTiltResponds || !results.allFourFramesRespond) throw new Error("Desktop pointer rotation failed on one or more frames.");
  await desktop.evaluate(() => window.scrollTo(0, 0));
  await desktop.waitForTimeout(350);
  await desktop.screenshot({ path:"artifacts/preview/desktop-hero.png" });
  await desktop.locator("#gallery").scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(450);
  await desktop.screenshot({ path:"artifacts/preview/desktop-gallery.png" });

  const mobile = await browser.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
  mobile.on("pageerror", error => errors.push("mobile pageerror: " + error.message));
  mobile.on("console", message => { if (message.type() === "error") errors.push("mobile console: " + message.text()); });
  await mobile.goto("http://127.0.0.1:4173/", { waitUntil:"domcontentloaded" });
  await mobile.evaluate(() => document.fonts.ready);
  await mobile.locator("#gallery").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(650);
  results.mobileProducts = await mobile.locator(".art-card").count();
  results.mobileOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  results.mobileTouchAction = await mobile.locator(".art-hit").first().evaluate(el => getComputedStyle(el).touchAction);
  results.mobileTouchRotation = await mobile.locator(".art-card").first().locator(".art-frame").evaluate(el => {
    const r = el.getBoundingClientRect();
    const base = {bubbles:true,pointerId:77,pointerType:"touch",isPrimary:true,button:0,buttons:1};
    el.dispatchEvent(new PointerEvent("pointerdown",{...base,clientX:r.left+r.width*.35,clientY:r.top+r.height*.45}));
    el.dispatchEvent(new PointerEvent("pointermove",{...base,clientX:r.left+r.width*.58,clientY:r.top+r.height*.46}));
    el.dispatchEvent(new PointerEvent("pointerup",{...base,clientX:r.left+r.width*.58,clientY:r.top+r.height*.46,buttons:0}));
    return Math.abs(parseFloat(el.dataset.angle||"0")) > 0;
  });
  if (results.mobileProducts !== 4 || results.mobileOverflow || results.mobileTouchAction.indexOf("pan-y") < 0 || !results.mobileTouchRotation) throw new Error("Mobile QA failed: " + JSON.stringify({products:results.mobileProducts,overflow:results.mobileOverflow,touchAction:results.mobileTouchAction,rotation:results.mobileTouchRotation}));
  await mobile.evaluate(() => window.scrollTo(0,0));
  await mobile.waitForTimeout(300);
  await mobile.screenshot({ path:"artifacts/preview/mobile-hero.png" });
  await mobile.locator("#gallery").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(450);
  await mobile.screenshot({ path:"artifacts/preview/mobile-gallery.png" });
  await mobile.locator(".art-card").nth(3).locator(".art-hit").click();
  results.mobileDialogOpened = await mobile.locator("#artDialog").evaluate(el => el.open);
  if (!results.mobileDialogOpened) throw new Error("Mobile artwork dialog did not open.");
  await mobile.locator("#dialogClose").click();

  const reduced = await browser.newPage({ viewport:{width:1280,height:800}, reducedMotion:"reduce" });
  await reduced.goto("http://127.0.0.1:4173/", { waitUntil:"domcontentloaded" });
  results.reducedMotion = await reduced.locator(".reveal").first().evaluate(el => getComputedStyle(el).opacity === "1");
  if (errors.length) throw new Error(errors.join("\n"));
  results.consoleErrors = errors;
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
  server.close();
}
