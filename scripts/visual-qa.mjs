import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";

const root = process.cwd();
await mkdir("artifacts/preview", { recursive: true });
const mime = { ".html":"text/html; charset=utf-8", ".png":"image/png", ".webp":"image/webp", ".svg":"image/svg+xml", ".jpg":"image/jpeg", ".txt":"text/plain", ".xml":"application/xml" };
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
    const mockResult = {
      secure_url: "https://res.cloudinary.com/lnp5bkml/image/upload/v1/qa/custom-poster.jpg",
      asset_folder: "ta3liii9a/custom-posters",
      public_id: "qa/custom-poster"
    };
    results[resultKey + "Response"] = mockResult;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(mockResult)
    });
  });
}

async function runSeoChecks(page, prefix) {
  const data = await page.evaluate(() => {
    const canonical = document.querySelector('link[rel="canonical"]')?.href || "";
    const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')].map(node => {
      try { return JSON.parse(node.textContent); } catch { return null; }
    }).filter(Boolean);
    const graph = jsonLd.flatMap(item => item["@graph"] || [item]);
    const itemList = graph.find(item => item["@type"] === "ItemList");
    const productCount = itemList?.itemListElement?.filter(entry => entry.item?.["@type"] === "Product").length || 0;
    const productCards = [...document.querySelectorAll("#artGrid .art-card")];
    return {
      title: document.title,
      description: document.querySelector('meta[name="description"]')?.content || "",
      canonical,
      ogUrl: document.querySelector('meta[property="og:url"]')?.content || "",
      ogImage: document.querySelector('meta[property="og:image"]')?.content || "",
      twitterCard: document.querySelector('meta[name="twitter:card"]')?.content || "",
      h1Count: document.querySelectorAll("h1").length,
      h2Count: document.querySelectorAll("h2").length,
      h3Count: document.querySelectorAll("h3").length,
      productCount: productCards.length,
      productAltCount: productCards.filter(card => {
        const img = card.querySelector("img");
        return !!img && !!img.getAttribute("alt")?.trim();
      }).length,
      uniqueDescriptions: new Set(productCards.map(card => card.querySelector(".art-seo-description")?.textContent.trim()).filter(Boolean)).size,
      internalLinks: [...document.querySelectorAll('a[href^="#"]')].length,
      schemaProductCount: productCount,
      buttonsWithoutAccessibleName: [...document.querySelectorAll("button")].filter(button => !button.getAttribute("aria-label") && !button.getAttribute("aria-labelledby") && !(button.innerText || "").trim()).length,
      formControlsWithoutLabels: [...document.querySelectorAll("#story input:not([type=hidden]), #story select, #story textarea")].filter(control => !control.labels?.length && !control.getAttribute("aria-label") && !control.getAttribute("aria-labelledby")).length
    };
  });
  const timing = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource");
    return {
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
      resourceTransferBytes: resources.reduce((sum, item) => sum + (item.transferSize || 0), 0),
      imageResourceCount: resources.filter(item => /\.(webp|png|jpe?g)(\?|$)/i.test(item.name)).length
    };
  });
  results[prefix + "Performance"] = timing;
  results[prefix + "Accessibility"] = {
    buttonsWithoutAccessibleName: data.buttonsWithoutAccessibleName,
    formControlsWithoutLabels: data.formControlsWithoutLabels,
    productImagesWithAlt: data.productAltCount
  };
  results[prefix + "SeoAudit"] = data;
  if (data.buttonsWithoutAccessibleName !== 0 || data.formControlsWithoutLabels !== 0) {
    throw new Error(prefix + " accessibility name/label check failed: " + JSON.stringify(results[prefix + "Accessibility"]));
  }
  if (!data.title || data.title.length > 65 || !data.description || data.description.length > 170 ||
      data.canonical !== "https://ta3liii9a.netlify.app/" || data.ogUrl !== data.canonical ||
      !data.ogImage.startsWith(data.canonical) || data.twitterCard !== "summary_large_image" ||
      data.h1Count !== 1 || data.h2Count < 2 || data.h3Count < 14 ||
      data.productCount !== 14 || data.productAltCount !== 14 ||
      data.uniqueDescriptions !== 14 || data.schemaProductCount !== 14 || data.internalLinks < 2) {
    throw new Error(prefix + " SEO metadata, heading, product copy, alt text or structured data check failed: " + JSON.stringify(data));
  }
  const robots = await page.request.get("http://127.0.0.1:4173/robots.txt");
  const sitemap = await page.request.get("http://127.0.0.1:4173/sitemap.xml");
  const robotsText = await robots.text();
  const sitemapText = await sitemap.text();
  results[prefix + "RobotsSitemap"] = {
    robotsStatus: robots.status(),
    sitemapStatus: sitemap.status(),
    sitemapDirectiveCorrect: robotsText.includes("https://ta3liii9a.netlify.app/sitemap.xml"),
    sitemapCanonicalCorrect: sitemapText.includes("https://ta3liii9a.netlify.app/")
  };
  if (!robots.ok() || !sitemap.ok() || !results[prefix + "RobotsSitemap"].sitemapDirectiveCorrect || !results[prefix + "RobotsSitemap"].sitemapCanonicalCorrect) {
    throw new Error(prefix + " robots.txt or sitemap.xml does not resolve to the canonical Netlify origin.");
  }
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
  results.desktopOverflow = await desktop.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth
  }));
  if (results.desktopOverflow.documentWidth > results.desktopOverflow.viewportWidth + 1 ||
      results.desktopOverflow.bodyWidth > results.desktopOverflow.viewportWidth + 1) {
    throw new Error("Desktop horizontal overflow detected: " + JSON.stringify(results.desktopOverflow));
  }
  await desktop.exposeFunction("captureTa3Event", event => {
    results.analyticsEvents = results.analyticsEvents || [];
    results.analyticsEvents.push(event.event);
  });
  await desktop.evaluate(() => window.addEventListener("ta3liii9a:analytics", event => window.captureTa3Event(event.detail)));
  await desktop.evaluate(() => document.fonts.ready);
  await runSeoChecks(desktop, "desktop");
  await desktop.locator("#gallery").scrollIntoViewIfNeeded();
  await loadGalleryImages(desktop, "desktop");
  results.heroFrameImage = await desktop.evaluate(() => {
    const image = document.querySelector(".hero-frame .frame-mat img");
    const mat = image?.closest(".frame-mat");
    const style = image ? getComputedStyle(image) : null;
    const left = document.querySelector(".side-frame:not(.right) img")?.getAttribute("src") || "";
    const right = document.querySelector(".side-frame.right img")?.getAttribute("src") || "";
    const matStyle = mat ? getComputedStyle(mat) : null;
    const shell = image?.closest(".frame-shell");
    const shellStyle = shell ? getComputedStyle(shell) : null;
    const frame = image?.closest(".hero-frame");
    const frameRect = frame?.getBoundingClientRect();
    const imageRect = image?.getBoundingClientRect();
    return {
      src: image?.getAttribute("src") || "",
      alt: image?.getAttribute("alt") || "",
      naturalWidth: image?.naturalWidth || 0,
      naturalHeight: image?.naturalHeight || 0,
      imageToMatWidthRatio: image && mat ? Number((image.offsetWidth / mat.clientWidth).toFixed(3)) : 0,
      imageToMatHeightRatio: image && mat ? Number((image.offsetHeight / mat.clientHeight).toFixed(3)) : 0,
      imageAspectRatio: image?.naturalHeight ? Number((image.naturalWidth / image.naturalHeight).toFixed(4)) : 0,
      matAspectRatio: mat?.clientHeight ? Number((mat.clientWidth / mat.clientHeight).toFixed(4)) : 0,
      frameAspectRatio: frameRect?.height ? Number((frameRect.width / frameRect.height).toFixed(4)) : 0,
      objectFit: style?.objectFit || "",
      transform: style?.transform || "",
      matPadding: matStyle?.padding || "",
      matBackground: matStyle?.backgroundColor || "",
      matBoxShadow: matStyle?.boxShadow || "",
      shellPadding: shellStyle?.padding || "",
      leftPosterSrc: left,
      rightPosterSrc: right
    };
  });
  if (!results.heroFrameImage.src.includes("07_Blooming_Mind_Surreal_Portrait.jpg") ||
      !results.heroFrameImage.alt.includes("Blooming Mind") ||
      results.heroFrameImage.naturalWidth < 1 ||
      results.heroFrameImage.imageToMatWidthRatio < 0.995 ||
      results.heroFrameImage.imageToMatWidthRatio > 1.005 ||
      results.heroFrameImage.imageToMatHeightRatio < 0.995 ||
      results.heroFrameImage.imageToMatHeightRatio > 1.005 ||
      results.heroFrameImage.objectFit !== "contain" ||
      results.heroFrameImage.transform !== "none" ||
      results.heroFrameImage.matPadding !== "0px" ||
      results.heroFrameImage.matBackground !== "rgba(0, 0, 0, 0)" ||
      results.heroFrameImage.matBoxShadow !== "none" ||
      Math.abs(results.heroFrameImage.imageAspectRatio - results.heroFrameImage.matAspectRatio) > 0.0015 ||
      !results.heroFrameImage.leftPosterSrc.includes("anime_toji") ||
      !results.heroFrameImage.rightPosterSrc.includes("maldini")) {
    throw new Error("Hero poster sizing/source isolation check failed: " + JSON.stringify(results.heroFrameImage));
  }
  results.duckworthFrame = await desktop.locator('.art-card[data-id="8"] .art-frame').evaluate(frame => {
    const image = frame.querySelector("img");
    const style = getComputedStyle(image);
    return {
      source: image?.getAttribute("src") || "",
      naturalWidth: image?.naturalWidth || 0,
      naturalHeight: image?.naturalHeight || 0,
      objectFit: style.objectFit,
      transform: style.transform,
      aspectRatio: getComputedStyle(frame).aspectRatio
    };
  });
  if (!results.duckworthFrame.source.includes("03_Kendrick_Lamar_Duckworth_Crown.jpg") ||
      results.duckworthFrame.naturalWidth < 1 ||
      results.duckworthFrame.objectFit !== "contain" ||
      results.duckworthFrame.transform !== "none") {
    throw new Error("DUCKWORTH complete-artwork framing check failed: " + JSON.stringify(results.duckworthFrame));
  }
  results.weekndAfterHoursFrame = await desktop.locator('.art-card[data-id="7"] .art-frame').evaluate(frame => {
    const mat = frame.querySelector(".art-mat");
    const image = mat?.querySelector("img");
    const style = getComputedStyle(image);
    const matStyle = getComputedStyle(mat);
    const frameRect = frame.getBoundingClientRect();
    const matRect = mat.getBoundingClientRect();
    const imageRect = image.getBoundingClientRect();
    return {
      source: image?.getAttribute("src") || "",
      currentSrc: image?.currentSrc || "",
      naturalWidth: image?.naturalWidth || 0,
      naturalHeight: image?.naturalHeight || 0,
      imageRatio: image?.naturalWidth && image?.naturalHeight ? image.naturalWidth / image.naturalHeight : 0,
      frameRatio: frameRect.width / frameRect.height,
      imageFit: style.objectFit,
      imageTransform: style.transform,
      matPadding: matStyle.padding,
      matBackground: matStyle.backgroundColor,
      matBoxShadow: matStyle.boxShadow,
      imageCoverage: { width: imageRect.width / matRect.width, height: imageRect.height / matRect.height }
    };
  });
  if (!results.weekndAfterHoursFrame.source.includes("02_The_Weeknd_After_Hours_Profile.jpg") ||
      results.weekndAfterHoursFrame.naturalWidth < 1 ||
      Math.abs(results.weekndAfterHoursFrame.imageRatio - 2/3) > 0.002 ||
      Math.abs(results.weekndAfterHoursFrame.frameRatio - 2/3) > 0.003 ||
      results.weekndAfterHoursFrame.imageFit !== "contain" ||
      results.weekndAfterHoursFrame.imageTransform !== "none" ||
      results.weekndAfterHoursFrame.matPadding !== "0px" ||
      results.weekndAfterHoursFrame.matBackground !== "rgba(0, 0, 0, 0)" ||
      results.weekndAfterHoursFrame.matBoxShadow !== "none" ||
      results.weekndAfterHoursFrame.imageCoverage.width < 0.995 ||
      results.weekndAfterHoursFrame.imageCoverage.height < 0.995) {
    throw new Error("The Weeknd complete-artwork desktop framing failed: " + JSON.stringify(results.weekndAfterHoursFrame));
  }
  const weekndDesktopFrame = await desktop.locator('.art-card[data-id="7"] .art-frame').boundingBox();
  if (weekndDesktopFrame) await desktop.screenshot({ path:"artifacts/preview/weeknd-after-hours-desktop.png", clip:weekndDesktopFrame });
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
  results.productViewEventTracked = (results.analyticsEvents || []).includes("view_item");
  if (!results.productViewEventTracked) throw new Error("Product view analytics event was not dispatched.");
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
  results.desktopKeyboardTiltResponds = true;
  for (let i = 0; i < 14; i++) {
    const card = desktop.locator(".art-card").nth(i);
    const hit = card.locator(".art-hit");
    const frame = card.locator(".art-frame");
    await hit.scrollIntoViewIfNeeded();
    await hit.focus();
    await hit.press("ArrowRight");
    const angle = Number(await frame.getAttribute("data-angle") || "0");
    if (angle !== 3) results.desktopKeyboardTiltResponds = false;
    await hit.press("Home");
  }
  if (!results.desktopKeyboardTiltResponds) {
    throw new Error("Desktop keyboard tilt interaction failed on one or more gallery frames.");
  }
  results.desktopKeyboardTiltResetPassed = true;
  await desktop.evaluate(() => window.scrollTo(0, 0));
  await desktop.waitForTimeout(350);
  await desktop.screenshot({ path:"artifacts/preview/desktop-hero.png" });
  const desktopHeroRect = await desktop.locator("#heroStage").boundingBox();
  if (desktopHeroRect) await desktop.screenshot({ path:"artifacts/preview/desktop-hero-detail.png", clip:desktopHeroRect });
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
  const cloudinaryResult = results.cloudinaryMockRequestResponse;
  results.mockCloudinaryUploadPassed = cloudinaryResponse.ok() && !!cloudinaryResult.secure_url && cloudinaryResult.secure_url.startsWith("https://res.cloudinary.com/lnp5bkml/");
  results.cloudinaryAssetFolder = cloudinaryResult.asset_folder || null;
  if (!results.mockCloudinaryUploadPassed || !results.cloudinaryMockRequest?.hasFile || !results.cloudinaryMockRequest?.hasUploadPreset || !results.cloudinaryMockRequest?.hasAssetFolder) throw new Error("Mocked Cloudinary upload request/response validation failed: " + JSON.stringify({request:results.cloudinaryMockRequest,response:cloudinaryResult}));
  await desktop.waitForURL(url => url.hostname === "wa.me", { timeout:10000 });
  results.customWhatsAppDataPassed = ["QA Customer","Fes","+212 600 123 456","A3","Matte finish please","https://res.cloudinary.com/lnp5bkml/","press Send"].every(part => results.customWhatsAppMessage.includes(part));
  await new Promise(resolve => setTimeout(resolve, 150));
  results.customUploadAnalyticsTracked = (results.analyticsEvents || []).includes("custom_upload_success") &&
    (results.analyticsEvents || []).includes("whatsapp_handoff") &&
    (results.analyticsEvents || []).includes("custom_form_submit_attempt");
  if (!results.customUploadAnalyticsTracked) throw new Error("Custom upload / WhatsApp handoff analytics events were not dispatched: " + JSON.stringify(results.analyticsEvents));
  if (!results.mockCloudinaryUploadPassed || !results.customWhatsAppDataPassed) throw new Error("Custom poster upload/WhatsApp hand-off QA failed.");


  // Verify a failed upload can be retried without re-entering fields or reprocessing the image.
  const retryPage = await browser.newPage({ viewport:{width:1280,height:800} });
  retryPage.on("pageerror", error => errors.push("retry pageerror: " + error.message));
  const retryEvents = [];
  let retryAttempts = 0;
  let retryWhatsAppMessage = "";
  await retryPage.exposeFunction("__retryEvent", event => retryEvents.push(event));
  await retryPage.addInitScript(() => window.addEventListener("ta3liii9a:analytics", event => window.__retryEvent?.(event.detail)));
  await retryPage.route("https://api.cloudinary.com/v1_1/lnp5bkml/image/upload", async route => {
    retryAttempts++;
    if (retryAttempts === 1) {
      await route.fulfill({ status:503, contentType:"application/json", body:JSON.stringify({error:{message:"Temporary QA failure"}}) });
    } else {
      await route.fulfill({ status:200, contentType:"application/json", body:JSON.stringify({secure_url:"https://res.cloudinary.com/lnp5bkml/image/upload/v1/qa/retry-poster.jpg"}) });
    }
  });
  await retryPage.route("https://wa.me/**", async route => {
    retryWhatsAppMessage = new URL(route.request().url()).searchParams.get("text") || "";
    await route.fulfill({status:200,contentType:"text/html",body:"<title>Retry QA WhatsApp hand-off</title>"});
  });
  await retryPage.goto("http://127.0.0.1:4173/", { waitUntil:"domcontentloaded" });
  await retryPage.locator("#customImage").setInputFiles("Ta3liii9a_Posters/01_Crimson_Porsche_911_Studio.jpg");
  await retryPage.locator("#customName").fill("Retry QA Customer");
  await retryPage.locator("#customCity").fill("Fes");
  await retryPage.locator("#customPhone").fill("+212 600 123 456");
  await retryPage.locator("#customSize").selectOption({label:"A3 — 29.7 × 42 cm"});
  await retryPage.locator("#customNotes").fill("Keep these details on retry");
  const firstRetryResponse = retryPage.waitForResponse(response => response.url().includes("api.cloudinary.com/v1_1/lnp5bkml/image/upload") && response.status()===503);
  await retryPage.locator("#customSubmit").click();
  await firstRetryResponse;
  await retryPage.waitForFunction(() => document.getElementById("customOrderStatus")?.dataset.state === "error");
  results.retryKeepsImage = await retryPage.locator("#customImage").evaluate(el => !!el.files?.length);
  results.retryKeepsFormData = await retryPage.locator("#customName").inputValue() === "Retry QA Customer" &&
    await retryPage.locator("#customCity").inputValue() === "Fes" &&
    await retryPage.locator("#customPhone").inputValue() === "+212 600 123 456" &&
    await retryPage.locator("#customNotes").inputValue() === "Keep these details on retry";
  results.retryButtonEnabled = await retryPage.locator("#customSubmit").isEnabled();
  results.retryPreparedImageCached = retryEvents.filter(event => event.event === "custom_image_prepared").length === 1;
  const secondRetryResponse = retryPage.waitForResponse(response => response.url().includes("api.cloudinary.com/v1_1/lnp5bkml/image/upload") && response.status()===200);
  await retryPage.locator("#customSubmit").click();
  await secondRetryResponse;
  await retryPage.waitForURL(url => url.hostname === "wa.me", {timeout:10000});
  results.retryAttemptCount = retryAttempts;
  results.retryWhatsAppDataPassed = ["Retry QA Customer","Fes","+212 600 123 456","Keep these details on retry","https://res.cloudinary.com/lnp5bkml/image/upload/"].every(part => retryWhatsAppMessage.includes(part));
  if (!results.retryKeepsImage || !results.retryKeepsFormData || !results.retryButtonEnabled ||
      !results.retryPreparedImageCached || retryAttempts !== 2 || !results.retryWhatsAppDataPassed) {
    throw new Error("Custom upload retry flow failed: " + JSON.stringify({
      image:results.retryKeepsImage,form:results.retryKeepsFormData,button:results.retryButtonEnabled,
      cached:results.retryPreparedImageCached,attempts:retryAttempts,whatsapp:results.retryWhatsAppDataPassed
    }));
  }
  await retryPage.close();

  const mobile = await browser.newPage({ viewport:{width:390,height:844}, deviceScaleFactor:2, isMobile:true, hasTouch:true });
  mobile.on("pageerror", error => errors.push("mobile pageerror: " + error.message));
  mobile.on("console", message => { if (message.type() === "error") errors.push("mobile console: " + message.text()); });
  await mobile.goto("http://127.0.0.1:4173/", { waitUntil:"domcontentloaded" });
  await mobile.evaluate(() => document.fonts.ready);
  await runSeoChecks(mobile, "mobile");
  await mobile.locator("#gallery").scrollIntoViewIfNeeded();
  await loadGalleryImages(mobile, "mobile");
  results.weekndAfterHoursMobile = await mobile.locator('.art-card[data-id="7"] .art-frame').evaluate(frame => {
    const mat = frame.querySelector(".art-mat");
    const image = mat?.querySelector("img");
    const frameRect = frame.getBoundingClientRect();
    const matRect = mat.getBoundingClientRect();
    const imageRect = image.getBoundingClientRect();
    const style = getComputedStyle(image);
    return {
      source: image?.getAttribute("src") || "",
      naturalWidth: image?.naturalWidth || 0,
      naturalHeight: image?.naturalHeight || 0,
      imageRatio: image?.naturalWidth && image?.naturalHeight ? image.naturalWidth / image.naturalHeight : 0,
      frameRatio: frameRect.width / frameRect.height,
      objectFit: style.objectFit,
      imageCoverage: { width: imageRect.width / matRect.width, height: imageRect.height / matRect.height }
    };
  });
  if (!results.weekndAfterHoursMobile.source.includes("02_The_Weeknd_After_Hours_Profile.jpg") ||
      results.weekndAfterHoursMobile.naturalWidth < 1 ||
      Math.abs(results.weekndAfterHoursMobile.imageRatio - 2/3) > 0.002 ||
      Math.abs(results.weekndAfterHoursMobile.frameRatio - 2/3) > 0.003 ||
      results.weekndAfterHoursMobile.objectFit !== "contain" ||
      results.weekndAfterHoursMobile.imageCoverage.width < 0.995 ||
      results.weekndAfterHoursMobile.imageCoverage.height < 0.995) {
    throw new Error("The Weeknd complete-artwork mobile framing failed: " + JSON.stringify(results.weekndAfterHoursMobile));
  }
  results.mobileProducts = await mobile.locator(".art-card").count();
  results.mobileOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  results.responsiveOverflowSweep = [];
  for (const width of [320, 360, 375, 390, 430, 768, 1024, 1280, 1440]) {
    await mobile.setViewportSize({ width, height: 844 });
    const metrics = await mobile.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth
    }));
    results.responsiveOverflowSweep.push(metrics);
  }
  await mobile.setViewportSize({ width: 390, height: 844 });
  const overflowWidth = results.responsiveOverflowSweep.find(item =>
    item.documentWidth > item.viewportWidth + 1 || item.bodyWidth > item.viewportWidth + 1
  );
  if (overflowWidth) throw new Error("Horizontal overflow in responsive viewport sweep: " + JSON.stringify(overflowWidth));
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
  const mobileHeroRect = await mobile.locator("#heroStage").boundingBox();
  if (mobileHeroRect) await mobile.screenshot({ path:"artifacts/preview/mobile-hero-detail.png", clip:mobileHeroRect });
  await mobile.locator("#gallery").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(450);
  await mobile.screenshot({ path:"artifacts/preview/mobile-gallery.png" });
  const weekndMobileFrame = await mobile.locator('.art-card[data-id="7"] .art-frame').boundingBox();
  if (weekndMobileFrame) await mobile.screenshot({ path:"artifacts/preview/weeknd-after-hours-mobile.png", clip:weekndMobileFrame });

  await mobile.locator("#story").scrollIntoViewIfNeeded();
  await mobile.waitForTimeout(350);
  results.mobileCustomFormVisible = await mobile.locator("#customPosterForm").isVisible();
  results.mobileCustomFormWidth = await mobile.locator("#customPosterForm").evaluate(el => Math.round(el.getBoundingClientRect().width));
  if (!results.mobileCustomFormVisible || results.mobileCustomFormWidth > 390) throw new Error("Custom poster form layout failed on mobile.");
  await mobile.locator("#customImage").setInputFiles("Ta3liii9a_Posters/01_Crimson_Porsche_911_Studio.jpg");
  results.mobileCustomPreviewVisible = await mobile.locator("#customPreview").isVisible();
  if (!results.mobileCustomPreviewVisible) throw new Error("Mobile custom image preview did not appear.");
  await mobile.locator(".art-card").nth(3).locator(".art-hit").click();
  results.mobileDialogOpened = await mobile.locator("#artDialog").evaluate(el => el.open);
  if (!results.mobileDialogOpened) throw new Error("Mobile artwork dialog did not open.");
  await mobile.locator("#dialogClose").click();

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
  const mobileCloudinaryResult = results.mobileCloudinaryMockRequestResponse;
  results.mobileMockCloudinaryUploadPassed = mobileCloudinaryResponse.ok() && !!mobileCloudinaryResult.secure_url && mobileCloudinaryResult.secure_url.startsWith("https://res.cloudinary.com/lnp5bkml/");
  if (!results.mobileMockCloudinaryUploadPassed || !results.mobileCloudinaryMockRequest?.hasFile || !results.mobileCloudinaryMockRequest?.hasUploadPreset || !results.mobileCloudinaryMockRequest?.hasAssetFolder) throw new Error("Mobile mocked Cloudinary upload request/response validation failed: " + JSON.stringify({request:results.mobileCloudinaryMockRequest,response:mobileCloudinaryResult}));
  await mobile.waitForURL(url => url.hostname === "wa.me", { timeout:10000 });
  results.mobileWhatsAppDataPassed = ["Mobile QA Customer","Fes","+212 600 123 456","A4","Mobile upload test","https://res.cloudinary.com/lnp5bkml/","press Send"].every(part => results.mobileCustomWhatsAppMessage.includes(part));
  if (!results.mobileWhatsAppDataPassed) throw new Error("Mobile WhatsApp data hand-off failed.");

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
