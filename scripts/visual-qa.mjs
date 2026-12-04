import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";

const root = process.cwd();
await mkdir("artifacts/preview", { recursive: true });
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

async function loadGalleryImages(page, prefix) {
  const images = page.locator("#gallery .art-card img");
  const count = await images.count();
  const lazyCount = await images.evaluateAll(nodes => nodes.filter(img => img.loading === "lazy").length);
  results[prefix + "GalleryImageCount"] = count;
  results[prefix + "LazyImageCount"] = lazyCount;
  if (count !== 14 || lazyCount !== 14) {
    throw new Error(prefix + " gallery should contain 14 lazy-loaded product images; found " + count + " images and " + lazyCount + " lazy attributes.");
  }
  for (let i = 0; i < count; i++) {
    const image = images.nth(i);
    await image.scrollIntoViewIfNeeded();
    await page.waitForFunction(img => img.complete && img.naturalWidth > 0, await image.elementHandle(), { timeout: 15000 });
  }
  const states = await images.evaluateAll(nodes => nodes.map(img => ({
    loaded: img.complete && img.naturalWidth > 0,
    currentSrc: img.currentSrc
  })));
  results[prefix + "GalleryImagesLoaded"] = states.every(item => item.loaded);
  results[prefix + "ResponsiveWebpImagesUsed"] = states.filter(item => item.currentSrc.includes("/Ta3liii9a_Posters/optimized/")).length;
  if (!results[prefix + "GalleryImagesLoaded"]) throw new Error(prefix + " gallery contains an image that did not load after being scrolled into view.");
  if (results[prefix + "ResponsiveWebpImagesUsed"] !== 10) {
    throw new Error(prefix + " browser did not select responsive WebP sources for all ten optimized products: " + results[prefix + "ResponsiveWebpImagesUsed"]);
  }
}

async function mockCloudinaryUpload(page, resultKey) {
  await page.route("https://api.cloudinary.com/v1_1/lnp5bkml/image/upload", async route => {
    const body = (route.request().postDataBuffer() || Buffer.from("")).toString("utf8");
    results[resultKey] = {
      requestIntercepted: true,
      hasFile: body.includes("filename="),
      hasUploadPreset: body.includes("upload_preset") && body.includes("it7anihc"),
      hasAssetFolder: body.includes("ta3liii9a/custom-posters")
    };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        secure_url: "https://res.cloudinary.com/lnp5bkml/image/upload/v1/qa/custom-poster.jpg",
        asset_folder: "ta3liii9a/custom-posters",
        public_id: "qa/custom-poster"
      })
    });
  });
}
try {
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  desktop.on("pageerror", error => errors.push("desktop pageerror: " + error.message));
  desktop.on("console", message => { if (message.type() === "error") errors.push("desktop console: " + message.text()); });
  await desktop.route("https://wa.me/**", async route => {
    const url = new URL(route.request().url());
    results.customWhatsAppMessage = url.searchParams.get("text") || "";
    await route.fulfill({ status:200, contentType:"text/html", body:"<title>Mock WhatsApp hand-off</title>" });
  });
  await desktop.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });
  await desktop.evaluate(() => document.fonts.ready);
  await desktop.locator("#gallery").scrollIntoViewIfNeeded();
  await loadGalleryImages(desktop, "desktop");
  await desktop.locator("#story").scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(500);
  await desktop.evaluate(() => window.scrollTo(0, 0));
  await desktop.waitForTimeout(350);
  results.desktopProducts = await desktop.locator(".art-card").count();
  results.desktopImages = await desktop.locator("img").evaluateAll(imgs => imgs.map(img => ({src:img.currentSrc,loaded:img.complete && img.naturalWidth > 0})));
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
    if (!angle) results.allGalleryFramesRespond = false;
    if (i === 0) results.desktopTiltResponds = !!angle;
  }
  if (!results.desktopTiltResponds || !results.allGalleryFramesRespond) {
    throw new Error("Desktop drag rotation failed: " + JSON.stringify({
      firstFrameResponded: results.desktopTiltResponds,
      allGalleryFramesRespond: results.allGalleryFramesRespond
    }));
  }
  results.desktopDragFailureCount = 0;
  await desktop.evaluate(() => window.scrollTo(0, 0));
  await desktop.waitForTimeout(350);
  await desktop.screenshot({ path:"artifacts/preview/desktop-hero.png" });
  await desktop.locator("#gallery").scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(450);
  await desktop.screenshot({ path:"artifacts/preview/desktop-gallery.png" });
  await desktop.locator("#story").scrollIntoViewIfNeeded();
  await desktop.waitForTimeout(350);
  await desktop.screenshot({ path:"artifacts/preview/desktop-custom-order.png" });
  results.customSectionHeading = await desktop.locator("#custom-order-title").innerText();
  results.customPosterSizeOptions = await desktop.locator("#customSize option").count();
  if (!results.customSectionHeading.includes("بوسترك.") || results.customPosterSizeOptions !== 7) throw new Error("Custom poster section heading or size options are missing.");
  await desktop.locator("#customImage").setInputFiles("Ta3liii9a_Posters/01_Crimson_Porsche_911_Studio.jpg");
  results.customImagePreviewVisible = await desktop.locator("#customPreview").isVisible();
  if (!results.customImagePreviewVisible) throw new Error("Custom image preview did not appear after selecting a file.");
  await desktop.locator("#customName").fill("QA Customer");
  await desktop.locator("#customCity").fill("Fes");
  await desktop.locator("#customPhone").fill("+212 600 123 456");
  await desktop.locator("#customSize").selectOption({ label:"A3 — 29.7 × 42 cm" });
  await desktop.locator("#customNotes").fill("Matte finish please");
  await mockCloudinaryUpload(desktop, "cloudinaryMockRequest");
  const cloudinaryResponsePromise = desktop.waitForResponse(response => response.url().includes("api.cloudinary.com/v1_1/lnp5bkml/image/upload"), { timeout:15000 });
  await desktop.locator("#customSubmit").click();
  const cloudinaryResponse = await cloudinaryResponsePromise;
  const cloudinaryResult = await cloudinaryResponse.json();
  results.mockCloudinaryUploadPassed = cloudinaryResponse.ok() && !!cloudinaryResult.secure_url && cloudinaryResult.secure_url.startsWith("https://res.cloudinary.com/lnp5bkml/");
  results.cloudinaryAssetFolder = cloudinaryResult.asset_folder || null;
  if (!results.mockCloudinaryUploadPassed || !results.cloudinaryMockRequest?.hasFile || !results.cloudinaryMockRequest?.hasUploadPreset || !results.cloudinaryMockRequest?.hasAssetFolder) throw new Error("Mocked Cloudinary upload request/response validation failed: " + JSON.stringify({request:results.cloudinaryMockRequest,response:cloudinaryResult}));
  await desktop.waitForURL(url => url.hostname === "wa.me", { timeout:10000 });
  results.customWhatsAppDataPassed = ["QA Customer","Fes","+212 600 123 456","A3","Matte finish please","https://res.cloudinary.com/lnp5bkml/","press Send"].every(part => results.customWhatsAppMessage.includes(part));
  if (!results.mockCloudinaryUploadPassed || !results.customWhatsAppDataPassed) throw new Error("Custom poster upload/WhatsApp hand-off QA failed.");


  const mobile = await browser.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
  mobile.on("pageerror", error => errors.push("mobile pageerror: " + error.message));
  mobile.on("console", message => { if (message.type() === "error") errors.push("mobile console: " + message.text()); });
  await mobile.goto("http://127.0.0.1:4173/", { waitUntil:"domcontentloaded" });
  await mobile.evaluate(() => document.fonts.ready);
  await mobile.locator("#gallery").scrollIntoViewIfNeeded();
  await loadGalleryImages(mobile, "mobile");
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
  if (results.mobileProducts !== 14 || results.mobileOverflow || results.mobileTouchAction.indexOf("pan-y") < 0 || !results.mobileTouchRotation) throw new Error("Mobile QA failed: " + JSON.stringify({products:results.mobileProducts,overflow:results.mobileOverflow,touchAction:results.mobileTouchAction,rotation:results.mobileTouchRotation}));
  await mobile.evaluate(() => window.scrollTo(0,0));
  await mobile.waitForTimeout(300);
  await mobile.screenshot({ path:"artifacts/preview/mobile-hero.png" });
  await mobile.locator("#gallery").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(450);
  await mobile.screenshot({ path:"artifacts/preview/mobile-gallery.png" });
  await mobile.locator("#story").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(350);
  results.mobileCustomFormVisible = await mobile.locator("#customPosterForm").isVisible();
  results.mobileCustomFormWidth = await mobile.locator("#customPosterForm").evaluate(el => Math.round(el.getBoundingClientRect().width));
  if (!results.mobileCustomFormVisible || results.mobileCustomFormWidth > 390) throw new Error("Custom poster form layout failed on mobile.");
  await mobile.locator("#customImage").setInputFiles("Ta3liii9a_Posters/01_Crimson_Porsche_911_Studio.jpg");
  results.mobileCustomPreviewVisible = await mobile.locator("#customPreview").isVisible();
  if (!results.mobileCustomPreviewVisible) throw new Error("Mobile custom image preview did not appear.");
  await mobile.screenshot({ path:"artifacts/preview/mobile-custom-order.png" });
  await mobile.locator("#customName").fill("Mobile QA Customer");
  await mobile.locator("#customCity").fill("Fes");
  await mobile.locator("#customPhone").fill("+212 600 123 456");
  await mobile.locator("#customSize").selectOption({ label:"A4 — 21 × 29.7 cm" });
  await mobile.locator("#customNotes").fill("Mobile upload test");
  await mobile.route("https://wa.me/**", async route => {
    const url = new URL(route.request().url());
    results.mobileCustomWhatsAppMessage = url.searchParams.get("text") || "";
    await route.fulfill({ status:200, contentType:"text/html", body:"<title>Mobile QA WhatsApp hand-off</title>" });
  });
  await mockCloudinaryUpload(mobile, "mobileCloudinaryMockRequest");
  const mobileCloudinaryPromise = mobile.waitForResponse(response => response.url().includes("api.cloudinary.com/v1_1/lnp5bkml/image/upload"), { timeout:15000 });
  await mobile.locator("#customSubmit").click();
  const mobileCloudinaryResponse = await mobileCloudinaryPromise;
  const mobileCloudinaryResult = await mobileCloudinaryResponse.json();
  results.mobileMockCloudinaryUploadPassed = mobileCloudinaryResponse.ok() && !!mobileCloudinaryResult.secure_url && mobileCloudinaryResult.secure_url.startsWith("https://res.cloudinary.com/lnp5bkml/");
  if (!results.mobileMockCloudinaryUploadPassed || !results.mobileCloudinaryMockRequest?.hasFile || !results.mobileCloudinaryMockRequest?.hasUploadPreset || !results.mobileCloudinaryMockRequest?.hasAssetFolder) throw new Error("Mobile mocked Cloudinary upload request/response validation failed: " + JSON.stringify({request:results.mobileCloudinaryMockRequest,response:mobileCloudinaryResult}));
  await mobile.waitForURL(url => url.hostname === "wa.me", { timeout:10000 });
  results.mobileWhatsAppDataPassed = ["Mobile QA Customer","Fes","+212 600 123 456","A4","Mobile upload test","https://res.cloudinary.com/lnp5bkml/","press Send"].every(part => results.mobileCustomWhatsAppMessage.includes(part));
  if (!results.mobileWhatsAppDataPassed) throw new Error("Mobile WhatsApp data hand-off failed.");

  await mobile.locator(".art-card").nth(3).locator(".art-hit").click();
  results.mobileDialogOpened = await mobile.locator("#artDialog").evaluate(el => el.open);
  if (!results.mobileDialogOpened) throw new Error("Mobile artwork dialog did not open.");
  await mobile.locator("#dialogClose").click();

  const reduced = await browser.newPage({ viewport:{width:1280,height:800}, reducedMotion:"reduce" });
  await reduced.goto("http://127.0.0.1:4173/", { waitUntil:"domcontentloaded" });
  results.reducedMotion = await reduced.locator(".reveal").first().evaluate(el => getComputedStyle(el).opacity === "1");
  results.consoleErrors = errors;
  if (errors.length) throw new Error(errors.join("\n"));
  await writeFile("artifacts/preview/results.json", JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} catch (error) {
  results.failure = error.message;
  results.consoleErrors = errors;
  await writeFile("artifacts/preview/results.json", JSON.stringify(results, null, 2));
  console.error(JSON.stringify(results, null, 2));
  throw error;
} finally {
  await browser.close();
  server.close();
}
