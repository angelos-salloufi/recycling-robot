"use strict";

const assert = require("node:assert/strict");
const { Simulation, SCENARIOS } = require("../app/sorter");

function run(options, observe = () => {}) {
  const simulation = new Simulation(options);
  while (!simulation.done && simulation.time < 30) {
    observe(simulation);
    simulation.tick();
  }
  const { seen, sorted, bypassed, wrong, missed, bins } = simulation.metrics;
  assert.ok(simulation.done, "Scenario did not finish in 30 simulated seconds");
  assert.equal(seen, sorted + bypassed + wrong + missed, "Every fed item must have a final outcome");
  assert.equal(bins[0] + bins[1], sorted + wrong, "Bin counts must agree with completed drops");
  return simulation;
}

const demo = run({ scenario: "standard", speed: 42 });
assert.ok(demo.metrics.sorted > 0, "The default run must show a successful sort");
assert.ok(demo.events.some((event) => event.type === "skip" && event.message.includes("gripper was busy")),
  "The default run must explain an expired pickup window");

const waste = run({ scenario: "waste", speed: 42 });
assert.equal(waste.metrics.bypassed, 4, "All four residual items must reach the outfeed in the demo");
assert.equal(waste.metrics.wrong, 0, "The waste demo must keep residual items out of both recycling bins");
for (const label of ["Food tray", "Foam insert"]) {
  assert.ok(waste.events.some((event) => event.type === "bypass" && event.message.startsWith(label)),
    "The controller must recognize and bypass " + label.toLowerCase());
  assert.ok(!waste.events.some((event) => event.type === "schedule" && event.message.startsWith(label)),
    "The controller must leave identified residual items on the belt");
}

const touchingBaseline = run({ scenario: "touching", splitTouching: false }, ({ time, visible }) => {
  if (time < 0.04) assert.equal(visible.length, 1, "The baseline must merge the touching cans");
});
let separateIds;
let keptIds = false;
const touching = run({ scenario: "touching" }, ({ time, visible }) => {
  if (time < 0.04) {
    assert.equal(visible.length, 2, "Both touching cans must be detected in their first frame");
    assert.ok(visible.every((track) => track.kind === 1 && track.split === "Shape split"));
  }
  if (time > 4.2 && time < 4.25) separateIds = visible.map((track) => track.id);
  if (time > 4.7 && time < 5.2 && visible.length === 2 && visible.every((track) => track.split === "Track split")) {
    assert.deepEqual(visible.map((track) => track.id).sort(), separateIds.slice().sort(), "The merged pair must keep its track IDs");
    keptIds = true;
  }
});
assert.ok(keptIds, "The converging bottle and foam insert must be separated by their existing tracks");
assert.equal(touchingBaseline.metrics.sorted, 0);
assert.equal(touching.metrics.sorted, 3);
assert.equal(touching.metrics.wrong, 0);

const rows = [];
for (const scenario of Object.keys(SCENARIOS)) {
  for (const speed of [32, 42, 58]) {
    const modes = scenario === "touching" || scenario === "rush" ? [false, true] : [true];
    for (const splitTouching of modes) {
      const totals = { scenario, speed, split: splitTouching, fed: 0, sorted: 0, bypassed: 0, wrong: 0, missed: 0 };
      for (let seed = 801; seed <= 810; seed++) {
        const light = [0.78, 1, 1.14][seed % 3];
        const { metrics } = run({ scenario, speed, seed, light, splitTouching });
        totals.fed += metrics.seen;
        totals.sorted += metrics.sorted;
        totals.bypassed += metrics.bypassed;
        totals.wrong += metrics.wrong;
        totals.missed += metrics.missed;
      }
      rows.push(totals);
    }
  }
}
console.table(rows);
