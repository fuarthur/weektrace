const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const {chromium} = require("playwright");

async function verify(browser, directory, width) {
  const page = await browser.newPage({offline: true, viewport: {width, height: 900}});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (/^https?:/.test(request.url())) errors.push(request.url());
  });
  await page.goto(pathToFileURL(path.resolve(directory, "report.html")).href);
  assert.equal(await page.locator("#runs button").count(), 22);
  assert.match(await page.locator("#finding").textContent(), /16 of 22/);
  assert.equal(await page.locator("#course").textContent(), "FFF 2013B");
  assert.equal(await page.locator("#values tbody tr").count(), 42);
  assert.equal(await page.locator("#plot svg polyline").count(), 3);
  assert.match(await page.locator("#readout").textContent(), /44,161/);
  const slider = page.getByRole("slider");
  await slider.press("Home");
  assert.match(await slider.getAttribute("aria-valuetext"), /^Day 196,/);
  await slider.press("ArrowRight");
  assert.match(await slider.getAttribute("aria-valuetext"), /^Day 197,/);
  await page.locator("#period").selectOption("5");
  assert.equal(await page.locator("#values tbody tr").count(), 7);
  assert.match(await page.locator("#verdict").textContent(), /231 to 237/);
  await page.getByRole("button", {name: /FFF 2014J/}).click();
  assert.equal(await page.locator("#course").textContent(), "FFF 2014J");
  await page.locator("#baseline").selectOption("mean");
  assert.equal(await page.locator("#baseline-label").textContent(), "Mean");
  await page.locator("#run").selectOption("0");
  assert.equal(await page.locator("#course").textContent(), "AAA 2013J");
  await page.locator("summary").click();
  assert.ok(await page.locator("#values").isVisible());
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false, "Page overflows horizontally at " + width);
  await page.addScriptTag({path: require.resolve("axe-core/axe.min.js")});
  const violations = await page.evaluate(async () => {
    const result = await axe.run(document, {preload: false});
    return result.violations.map(v => [v.id, v.nodes.map(n => n.target)]);
  });
  assert.deepEqual(violations, []);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", {name: "Export CSV"}).click(),
  ]);
  assert.equal(download.suggestedFilename(), "weektrace-final.csv");
  assert.deepEqual(await fs.readFile(await download.path()), await fs.readFile(path.join(directory, "predictions.csv")));
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Verified offline report at " + width + "px.");
}

async function main() {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
  try {
    for (const width of [1280, 390, 320]) {
      await verify(browser, process.argv[2] || "build", width);
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
