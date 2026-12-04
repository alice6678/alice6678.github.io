import { createServer } from "node:http";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { chromium, request as playwrightRequest } from "playwright";

const root = process.cwd();
const mime = { ".html":"text/html; charset=utf-8", ".png":"image/png", ".webp":"image/webp", ".svg":"image/svg+xml", ".jpg":"image/jpeg", ".jpeg":"image/jpeg", ".css":"text/css", ".js":"text/javascript" };
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const relative = pathname === "/" ? "index.html" : pathname.slice(1);
    const file = resolve(root, relative);
    if (!file.startsWith(root + sep)) throw new Error("Invalid path");
    const data = await readFile(file);
    res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream", "cache-control":"no-store" });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
});

const fixture = resolve(tmpdir(), "ta3liii9a-custom-poster-qa.png");
// A generated, synthetic 1×1 PNG. No customer or production artwork is uploaded.
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/WioAAAAASUVORK5CYII=";
await writeFile(fixture, Buffer.from(png, "base64"));

let browser;
let api;
const results = {
  fixture: "synthetic 1x1 PNG",
  whatsappMessageSent: false,
  whatsappNavigationIntercepted: false
};

try {
  await new Promise(resolveListen => server.listen(4173, "127.0.0.1", resolveListen));
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  page.on("pageerror", error => { throw error; });

  await page.goto("http://127.0.0.1:4173/", { waitUntil:"domcontentloaded" });
  await page.locator("#customPosterForm").waitFor({ state:"attached" });

  const fileInput = page.locator("#customImage");
  await fileInput.setInputFiles(fixture);
  await page.waitForFunction(() => {
    const preview = document.querySelector("#customPreview");
    const image = document.querySelector("#customPreviewImage");
    return preview && !preview.hidden && image && image.complete && image.naturalWidth > 0;
  }, null, { timeout:10000 });
  results.imageSelectionAndPreview = true;
  results.previewImageWidth = await page.locator("#customPreviewImage").evaluate(img => img.naturalWidth);

  await page.locator("#customName").fill("Standalone QA Tester");
  await page.locator("#customCity").fill("Fes");
  await page.locator("#customPhone").fill("+212 600 000 000");
  await page.locator("#customSize").selectOption({ label:"A4 — 21 × 29.7 cm" });
  await page.locator("#customNotes").fill("Automated test only — do not contact");

  const cloudinaryPromise = page.waitForResponse(response =>
    response.url().includes("api.cloudinary.com/v1_1/lnp5bkml/image/upload"),
    { timeout:65000 }
  );
  const whatsappRequestPromise = page.waitForRequest(request => {
    try { return new URL(request.url()).hostname === "wa.me"; } catch { return false; }
  }, { timeout:15000 });

  await page.route("https://wa.me/**", async route => {
    results.whatsappNavigationIntercepted = true;
    results.whatsappUrl = route.request().url();
    await route.fulfill({ status:200, contentType:"text/html", body:"<title>WhatsApp navigation intercepted — no message sent</title>" });
  });

  await page.locator("#customSubmit").click();
  const uploadResponse = await cloudinaryPromise;
  let upload;
  try { upload = await uploadResponse.json(); }
  catch { throw new Error("Cloudinary response was not valid JSON."); }

  results.cloudinaryHttpStatus = uploadResponse.status();
  results.cloudinaryUploadPassed = uploadResponse.ok();
  results.secureUrl = upload.secure_url || null;
  results.secureUrlValid = !!upload.secure_url &&
    /^https:\/\/res\.cloudinary\.com\/lnp5bkml\/image\/upload\//.test(upload.secure_url);

  if (!results.cloudinaryUploadPassed || !results.secureUrlValid) {
    throw new Error("Cloudinary upload failed or secure_url was invalid: " + JSON.stringify(upload.error || upload));
  }

  const whatsappRequest = await whatsappRequestPromise;
  const whatsappUrl = new URL(whatsappRequest.url());
  const message = whatsappUrl.searchParams.get("text") || "";
  results.whatsappNavigationIntercepted = true;
  results.whatsappMessageFieldsPassed = [
    "Standalone QA Tester",
    "Fes",
    "+212 600 000 000",
    "A4",
    "Automated test only — do not contact",
    upload.secure_url
  ].every(value => message.includes(value));
  results.whatsappContainsAllRequiredFields = results.whatsappMessageFieldsPassed;
  results.whatsappMessageSent = false;

  if (!results.whatsappMessageFieldsPassed) {
    throw new Error("WhatsApp URL did not contain all expected dummy fields.");
  }

  api = await playwrightRequest.newContext();
  const imageResponse = await api.get(upload.secure_url, { timeout:30000 });
  const contentType = imageResponse.headers()["content-type"] || "";
  results.secureUrlImageHttpStatus = imageResponse.status();
  results.secureUrlImageContentType = contentType;
  results.secureUrlOpensImage = imageResponse.ok() && contentType.toLowerCase().startsWith("image/");
  if (!results.secureUrlOpensImage) throw new Error("secure_url did not return an image successfully.");

  results.status = "PASS";
  console.log(JSON.stringify(results, null, 2));
} catch (error) {
  results.status = "FAIL";
  results.error = error && error.stack ? error.stack : String(error);
  console.error(JSON.stringify(results, null, 2));
  process.exitCode = 1;
} finally {
  if (api) await api.dispose();
  if (browser) await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
  await unlink(fixture).catch(() => {});
}
