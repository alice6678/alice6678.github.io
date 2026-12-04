import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";

const root = process.cwd();
const mime = { ".html":"text/html; charset=utf-8", ".png":"image/png", ".webp":"image/webp", ".svg":"image/svg+xml", ".jpg":"image/jpeg", ".txt":"text/plain" };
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
  await desktop.addInitScript(() => { window.TA3LII9A_CLOUDINARY = { cloudName:"qa-cloud", uploadPreset:"qa-preset" }; });
  await desktop.route("https://api.cloudinary.com/v1_1/qa-cloud/image/upload", async route => {
    const body = route.request().postData() || "";
    results.mockCloudinaryRequest = body.includes("qa-preset") && body.includes("custom-art.png");
    await route.fulfill({ status:200, contentType:"application/json", body:JSON.stringify({ secure_url:"https://res.cloudinary.com/qa-cloud/image/upload/v1/custom-poster.png" }) });
  });
  await desktop.route("https://wa.me/212658836033?**", async route => {
    const url = new URL(route.request().url());
    results.customWhatsAppMessage = url.searchParams.get("text") || "";
    await route.fulfill({ status:200, contentType:"text/html", body:"<title>Mock WhatsApp hand-off</title>" });
  });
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
  results.desktopGalleryImagesLoaded = await desktop.locator("#gallery .art-card img").evaluateAll(imgs => imgs.length === 14 && imgs.every(img => img.complete && img.naturalWidth > 0));
  if (!results.desktopGalleryImagesLoaded) throw new Error("One or more of the 14 gallery images did not load.");
  if (results.desktopProducts !== 14) throw new Error("Desktop product count is not fourteen.");
  await desktop.locator('[data-filter="sport"]').click();
  results.sportFilterCount = await desktop.locator(".art-card:visible").count();
  if (results.sportFilterCount !== 1) throw new Error("Sport filter did not isolate one artwork.");
  await desktop.locator('[data-filter="cars"]').click();
  results.carsFilterCount = await desktop.locator(".art-card:visible").count();
  if (results.carsFilterCount !== 2) throw new Error("Cars filter did not isolate two artworks.");
  await desktop.locator('[data-filter="art"]').click();
  results.artFilterCount = await desktop.locator(".art-card:visible").count();
  if (results.artFilterCount !== 5) throw new Error("Art filter did not isolate five artworks.");
  await desktop.locator('[data-filter="all"]').click();
  await desktop.locator(".art-card").first().locator(".art-hit").click();
  results.dialogOpened = await desktop.locator("#artDialog").evaluate(el => el.open);
  results.dialogOrderLink = await desktop.locator("#dialogBuy").getAttribute("href");
  if (!results.dialogOpened || !results.dialogOrderLink.includes("wa.me/212658836033")) throw new Error("Artwork dialog or WhatsApp order link failed.");
  await desktop.locator("#dialogClose").click();
  results.productOrderChecks = [];
  for (let i = 0; i < 14; i++) {
    const card = desktop.locator(".art-card").nth(i);
    const name = (await card.locator(".art-name").innerText()).trim();
    await card.locator(".art-open").click();
    const href = await desktop.locator("#dialogBuy").getAttribute("href");
    const decoded = decodeURIComponent(new URL(href).searchParams.get("text") || "");
    const ok = href.includes("wa.me/212658836033") && decoded.includes(name) && decoded.includes("70");
    results.productOrderChecks.push({name,ok});
    if (!ok) throw new Error("WhatsApp order link mismatch for " + name);
    await desktop.locator("#dialogClose").click();
  }
  const artFrame = desktop.locator(".art-card").first().locator(".art-frame");
  results.desktopTiltResponds = false;
  results.allGalleryFramesRespond = true;
  for (let i = 0; i < 14; i++) {
    const frame = desktop.locator(".art-card .art-frame").nth(i);
    await frame.scrollIntoViewIfNeeded();
    await desktop.waitForTimeout(80);
    const rect = await frame.boundingBox();
    await desktop.mouse.move(rect.x + rect.width * .34, rect.y + rect.height * .5);
    await desktop.mouse.down();
    await desktop.mouse.move(rect.x + rect.width * .68, rect.y + rect.height * .5, { steps: 5 });
    await desktop.mouse.up();
    const angle = await frame.evaluate(el => Number(el.dataset.angle || "0"));
    if (!angle) results.allFourFramesRespond = false;
    if (i === 0) results.desktopTiltResponds = !!angle;
  }
  if (!results.desktopTiltResponds || !results.allFourFramesRespond) throw new Error("Desktop drag rotation failed on one or more frames.");
  await desktop.evaluate(() => window.scrollTo(0, 0));
  await desktop.waitForTimeout(350);
  await desktop.screenshot({ path:"artifacts/preview/desktop-hero.png" });
  await desktop.locator("#gallery").scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(450);
  await desktop.screenshot({ path:"artifacts/preview/desktop-gallery.png" });
  await desktop.locator("#contact").scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(350);
  await desktop.screenshot({ path:"artifacts/preview/desktop-custom-order.png" });
  await desktop.locator("#contact").scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(350);
  results.customSectionHeading = await desktop.locator("#custom-order-title").innerText();
  results.customPosterSizeOptions = await desktop.locator("#customSize option").count();
  if (!results.customSectionHeading.includes("MAKE IT") || results.customPosterSizeOptions !== 7) throw new Error("Custom poster section heading or size options are missing.");
  await desktop.locator("#customImage").setInputFiles({ name:"custom-art.png", mimeType:"image/png", buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p5sAAAAASUVORK5CYII=","base64") });
  results.customImagePreviewVisible = await desktop.locator("#customPreview").isVisible();
  if (!results.customImagePreviewVisible) throw new Error("Custom image preview did not appear after selecting a file.");
  await desktop.locator("#customName").fill("QA Customer");
  await desktop.locator("#customCity").fill("Fes");
  await desktop.locator("#customPhone").fill("+212 600 123 456");
  await desktop.locator("#customSize").selectOption({ label:"A3 — 29.7 × 42 cm" });
  await desktop.locator("#customNotes").fill("Matte finish please");
  await desktop.locator("#customSubmit").click();
  await desktop.waitForURL(url => url.hostname === "wa.me", { timeout:10000 });
  results.customCloudinaryMockPassed = !!results.mockCloudinaryRequest;
  results.customWhatsAppDataPassed = ["QA Customer","Fes","+212 600 123 456","A3","Matte finish please","https://res.cloudinary.com/qa-cloud/image/upload/v1/custom-poster.png","press Send"].every(part => results.customWhatsAppMessage.includes(part));
  if (!results.customCloudinaryMockPassed || !results.customWhatsAppDataPassed) throw new Error("Custom poster upload/WhatsApp hand-off QA failed.");


  const mobile = await browser.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
  mobile.on("pageerror", error => errors.push("mobile pageerror: " + error.message));
  mobile.on("console", message => { if (message.type() === "error") errors.push("mobile console: " + message.text()); });
  await mobile.addInitScript(() => { window.TA3LII9A_CLOUDINARY = { cloudName:"qa-cloud", uploadPreset:"qa-preset" }; });
  await mobile.goto("http://127.0.0.1:4173/", { waitUntil:"domcontentloaded" });
  await mobile.evaluate(() => document.fonts.ready);
  await mobile.locator("#gallery").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(650);
  await mobile.locator("#contact").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(400);
  await mobile.locator("#gallery").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(300);
  results.mobileProducts = await mobile.locator(".art-card").count();
  results.mobileGalleryImagesLoaded = await mobile.locator("#gallery .art-card img").evaluateAll(imgs => imgs.length === 14 && imgs.every(img => img.complete && img.naturalWidth > 0));
  if (!results.mobileGalleryImagesLoaded) throw new Error("One or more mobile gallery images did not load.");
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
  if (results.mobileProducts !== 14 || results.mobileOverflow || results.mobileTouchAction.indexOf("pan-y") < 0 || !results.mobileTouchRotation) throw new Error("Mobile QA failed: " + JSON.stringify({products:results.mobileProducts,overflow:results.mobileOverflow,touchAction:results.mobileTouchAction,rotation:results.mobileTouchRotation}));
  await mobile.evaluate(() => window.scrollTo(0,0));
  await mobile.waitForTimeout(300);
  await mobile.screenshot({ path:"artifacts/preview/mobile-hero.png" });
  await mobile.locator("#gallery").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(450);
  await mobile.screenshot({ path:"artifacts/preview/mobile-gallery.png" });
  await mobile.locator("#contact").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(350);
  await mobile.locator("#contact").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(350);
  results.mobileCustomFormVisible = await mobile.locator("#customPosterForm").isVisible();
  results.mobileCustomFormWidth = await mobile.locator("#customPosterForm").evaluate(el => Math.round(el.getBoundingClientRect().width));
  if (!results.mobileCustomFormVisible || results.mobileCustomFormWidth > 390) throw new Error("Custom poster form layout failed on mobile.");
  await mobile.locator("#customImage").setInputFiles({ name:"mobile-art.png", mimeType:"image/png", buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p5sAAAAASUVORK5CYII=","base64") });
  results.mobileCustomPreviewVisible = await mobile.locator("#customPreview").isVisible();
  if (!results.mobileCustomPreviewVisible) throw new Error("Mobile custom image preview did not appear.");
  await mobile.screenshot({ path:"artifacts/preview/mobile-custom-order.png" });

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
