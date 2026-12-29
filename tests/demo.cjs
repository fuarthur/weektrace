const assert = require("node:assert/strict");
const {readFile} = require("node:fs/promises");
const {createServer} = require("node:http");
const {chromium} = require("playwright");

async function exportScenario(page, mode) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", {name: "Export CSV"}).click(),
  ]);
  assert.equal(file.suggestedFilename(), "weektrace-" + mode + ".csv");
  const [header, ...rows] = (await readFile(await file.path(), "utf8")).trimEnd().split("\n");
  assert.equal(header, "module,presentation,week,origin,day,actual,repeat,ridge,policy,ridge_percent,forecast,absolute_error,repeat_error");
  assert.equal(rows.length, 924);
  const raw = (await readFile("dist/predictions.csv", "utf8")).trimEnd().split("\n").slice(1);
  let total = 0;
  let last = 0;
  for (const [index, row] of rows.entries()) {
    const [module, run, week, origin, day, actual, repeat, ridge, policy, weight, y, miss, baseline] = row.split(",");
    const original = raw[index].split(",");
    assert.deepEqual([module, run, origin, day, actual, ridge, repeat], original.slice(0, 7));
    assert.equal(+week, 1 + Math.floor((index % 42) / 7));
    assert.equal(policy, mode === "rolling" ? "rolling" : "fixed");
    assert.ok(+weight >= 0 && +weight <= 100 && +weight % 5 === 0);
    if (policy === "fixed") assert.equal(+weight, Number(mode.split("-")[1]));
    assert.equal(+y, Math.floor((weight * ridge + (100 - weight) * repeat + 50) / 100));
    assert.equal(+miss, Math.abs(actual - y));
    assert.equal(+baseline, Math.abs(actual - repeat));
    total += Number(miss);
    if (week === "6") last += Number(miss);
  }
  const format = n => n.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
  assert.equal(await page.locator("#total").innerText(), format(total / 924));
  assert.equal(await page.locator("#last").innerText(), format(last / 154));
  if (mode === "rolling") {
    assert.equal(total, 3333530);
    assert.equal(last, 514872);
    const weights = rows.filter(row => row.startsWith("FFF,2013B,")).map(row => row.split(",")[9]);
    assert.deepEqual(weights, ["100", "75", "90", "60", "0", "100"].flatMap(w => Array(7).fill(w)));
  }
}

async function checkAccess(page) {
  const violations = await page.evaluate(async () => {
    const {violations} = await axe.run(document, {preload: false});
    return violations.map(v => [v.id, v.nodes.map(n => n.target)]);
  });
  assert.deepEqual(violations, []);
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.scrollWidth;
    if (width <= innerWidth) return null;
    const outside = [...document.querySelectorAll("body *")]
      .filter(node => node.getBoundingClientRect().right > innerWidth)
      .slice(0, 8)
      .map(node => [node.tagName, node.id || node.textContent.trim().slice(0, 36), node.getBoundingClientRect().right]);
    return {viewport: innerWidth, width, outside};
  });
  assert.equal(overflow, null);
}

async function verify(browser, url, width) {
  const context = await browser.newContext({
    viewport: {width, height: 850}, hasTouch: width < 600, reducedMotion: "reduce",
  });
  const errors = [];
  context.on("request", request => {
    if (![url, url + "report.html"].includes(request.url())) errors.push(request.url());
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(url);
  await page.addScriptTag({path: require.resolve("axe-core/axe.min.js")});
  const text = id => page.locator("#" + id).innerText();
  const button = name => page.getByRole("button", {name, exact: true});
  const share = page.getByRole("slider", {name: "Ridge share"});
  const cursor = page.getByRole("slider", {name: "Inspect a course day"});
  const run = page.getByRole("combobox", {name: "Course run"});
  const period = page.getByRole("combobox", {name: "Period"});
  assert.equal(await page.getByRole("link", {name: "GitHub"}).getAttribute("href"), "https://github.com/fuarthur/weektrace");
  assert.equal(await run.inputValue(), "FFF 2013B");
  assert.equal(await text("day"), "233");
  assert.equal(await text("actual"), "821");
  assert.equal(await text("forecast"), "44,161");
  assert.equal(await text("total"), "3,357.03");
  assert.equal(await text("last"), "3,263.90");
  assert.equal(await text("total-base"), "3,688.72");
  assert.equal(await text("last-base"), "2,166.69");
  assert.match(await text("wins"), /16 of 22/);
  assert.match(await text("sensitivity"), /2,779.52.+3,343.96/);
  assert.equal(await page.locator("#grid button").count(), 22);
  await checkAccess(page);
  if (width === 320) {
    const largerType = await page.addStyleTag({content: "header { font-size-adjust: .7 }"});
    await checkAccess(page);
    await largerType.evaluate(node => node.remove());
  }

  await share.press("Home");
  assert.equal(await text("forecast"), "1,261");
  assert.equal(await text("total"), "3,688.72");
  assert.equal(await page.locator("#grid .tie").count(), 132);
  await share.press("ArrowRight");
  assert.equal(await text("percent"), "5%");
  assert.equal(await text("forecast"), "3,406");
  if (width < 600) await button("Half each").tap();
  else await button("Half each").click();
  assert.equal(await text("forecast"), "22,711");
  assert.equal(await text("total"), "3,490.05");
  await period.selectOption("6");
  await cursor.press("Home");
  assert.equal(await text("day"), "231");
  await cursor.press("ArrowRight");
  assert.equal(await text("day"), "232");
  await cursor.press("End");
  assert.equal(await text("day"), "237");
  const graph = page.locator("#graph");
  const box = await graph.boundingBox();
  const middle = {x: (box.width + 32) / 2, y: 34};
  if (width < 600) await graph.tap({position: middle});
  else await graph.click({position: middle});
  assert.equal(await text("day"), "234");
  await button("Largest miss").click();
  assert.equal(await text("day"), "233");
  await exportScenario(page, "ridge-50");

  await page.getByRole("radio", {name: "Use past weeks"}).check();
  assert.equal(await text("auto-share"), "100%");
  assert.match(await text("history-note"), /days 203 to 230/);
  assert.equal(await text("total"), "3,607.72");
  assert.equal(await text("last"), "3,343.32");
  assert.match(await text("wins"), /17 of 22/);
  await button("W5 0% ridge share").click();
  assert.equal(await period.inputValue(), "5");
  assert.match(await text("history-note"), /days 196 to 223/);
  assert.equal(await text("your-score"), await text("repeat-score"));
  await page.locator("summary").click();
  assert.equal(await page.locator("#values tbody tr").count(), 7);
  await checkAccess(page);
  await page.locator("#omit").selectOption("AAA 2013J");
  assert.equal(await text("total"), "3,607.72");
  await page.getByRole("button", {name: /^DDD 2014J/}).click();
  assert.equal(await run.inputValue(), "DDD 2014J");
  assert.equal(await period.inputValue(), "0");
  assert.equal(await page.locator("#values tbody tr").count(), 42);
  await exportScenario(page, "rolling");
  const peer = await context.newPage();
  await peer.goto(url);
  assert.equal(await peer.locator("#run").inputValue(), "FFF 2013B");
  assert.equal(await peer.locator("#share").inputValue(), "100");
  assert.equal(await peer.locator("#manual").isChecked(), true);
  await peer.close();
  await button("Reset").click();
  assert.equal(await run.inputValue(), "FFF 2013B");
  assert.equal(await text("day"), "233");
  assert.equal(await text("forecast"), "44,161");
  assert.equal(await page.locator("#omit").inputValue(), "FFF 2013B");
  assert.equal(await text("total"), "3,357.03");
  await page.getByRole("link", {name: "Report"}).click();
  assert.equal(page.url(), url + "report.html");
  assert.match(await text("finding"), /16 of 22/);
  assert.deepEqual(errors, []);
  await context.close();
  console.log("Verified /weektrace/ controls, weekly scores, exports and accessibility at " + width + "px.");
}

async function main() {
  const files = new Map([
    ["/weektrace/", await readFile("dist/index.html")],
    ["/weektrace/report.html", await readFile("dist/report.html")],
  ]);
  const server = createServer((request, response) => {
    const file = files.get(request.url);
    response.writeHead(file ? 200 : 404, {"Content-Type": "text/html; charset=utf-8"});
    response.end(file);
  });
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
  try {
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const url = "http://127.0.0.1:" + server.address().port + "/weektrace/";
    for (const width of [1280, 768, 390, 320]) await verify(browser, url, width);
  } finally {
    server.close();
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
