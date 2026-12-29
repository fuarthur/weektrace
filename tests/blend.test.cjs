const assert = require("node:assert/strict");
const test = require("node:test");
const {blend, prepareRun, replay} = require("../weektrace/web/blend.mjs");

function course(actual) {
  return Array.from({length: 84}, (_, i) => ({
    day: 56 + i, actual: actual(i), repeat: 0, ridge: 100,
  }));
}

test("each manual endpoint reproduces its source and half clicks round up", () => {
  const day = {ridge: 12, repeat: 5};
  assert.equal(blend(day, 0), 5);
  assert.equal(blend(day, 100), 12);
  assert.equal(blend(day, 50), 9);
  assert.equal(blend(day, 25), 7);
});

test("choose a ridge share per run, using just the previous four complete weeks", () => {
  const history = course(i => i < 14 || i >= 42 ? 90 : 15);
  const run = prepareRun("A", history);
  const second = prepareRun("B", course(() => 65));
  const {runs} = replay([run, second], null);
  assert.equal(runs[0].rows.length, 42);
  assert.equal(runs[0].rows[0].day, 98);
  assert.deepEqual(runs[0].rows.filter((_, i) => i % 7 === 0).map(row => row.share),
    [15, 15, 15, 90, 90, 90]);
  assert.ok(runs[1].rows.every(row => row.share === 65 && row.forecast === 65));
  for (let i = 0; i < 42; i += 7) {
    const spike = history.map((row, j) => j >= 42 + i ? {...row, actual: 5000} : row);
    const result = replay([prepareRun("A", spike)], null);
    for (let j = i; j < i + 7; j++) {
      assert.equal(result.runs[0].rows[j].share, runs[0].rows[j].share);
      assert.equal(result.runs[0].rows[j].forecast, runs[0].rows[j].forecast);
    }
  }
});

test("when past errors tie, prefer the smaller ridge share", () => {
  const data = course(() => 0).map(day => ({...day, ridge: 0}));
  const {runs} = replay([prepareRun("A", data)], null);
  assert.ok(runs[0].rows.every(row => row.share === 0));
  assert.equal(runs[0].score.gap, 0);
});

test("pool absolute daily errors without cancelling opposite misses", () => {
  const a = prepareRun("A", course(() => 0));
  const b = prepareRun("B", course(i => i < 77 ? 100 : 10));
  const result = replay([a, b], 50);
  assert.equal(result.runs[0].score.mae, 50);
  assert.equal(result.runs[1].weeks[5].mae, 40);
  assert.equal(result.score.mae, (50 * 42 + 50 * 35 + 40 * 7) / 84);
  assert.equal(result.score.repeat, (100 * 35 + 10 * 7) / 84);
  assert.equal(result.score.gap, -40 * 14 / 84);
  assert.equal(result.weeks[5].gap, -40);
  assert.ok(replay([a, b], 0).runs.every(run => run.score.gap === 0));
});
