import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Fog, loadSolver } from "../src/solver.js";

const wasm = await loadSolver(await readFile(new URL("../public/fog.wasm", import.meta.url)));
const dt = 1 / 60;
const make = () => new Fog(wasm, { nx: 128, ny: 72, detail: 2, h: 0.143 });
const span = (values) => {
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) {
    assert.ok(Number.isFinite(value));
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return [low, high];
};

test("the solver needs nothing from the page", async () => {
  const module = await WebAssembly.compile(await readFile(new URL("../public/fog.wasm", import.meta.url)));
  assert.deepEqual(WebAssembly.Module.imports(module), []);
});

test("twenty seconds of driving stays incompressible, bounded and turning both ways", () => {
  const sim = make();
  sim.start(4, 3, 0);
  let worst = 0;
  for (let i = 0; i < 1200; i++) {
    const t = i * dt;
    sim.step(dt, { x: sim.width * (0.5 + 0.35 * Math.sin(0.9 * t)), y: sim.height * (0.5 + 0.3 * Math.sin(1.8 * t)) });
    worst = Math.max(worst, sim.leak(dt));
  }
  assert.ok(worst < 0.01, `a cell gained ${worst} of its air in one step`);

  const [thin, thick] = span(sim.view("rho"));
  assert.ok(thin >= 0 && thick <= 2, `fog ran from ${thin} to ${thick}`);
  const [, fastest] = span(sim.view("u").map(Math.abs));
  assert.ok(fastest > 1 && fastest < 30, `wind reached ${fastest} m/s`);

  sim.paint();
  const [against, along] = span(sim.view("spin"));
  assert.ok(against < 100 && along > 156, `spin ran from ${against} to ${along}`);
  sim.free();
});

test("fog hangs still until the car moves", () => {
  const sim = make();
  sim.start(4, 3, 0);
  const wind = () => span(sim.view("u").map(Math.abs))[1];
  for (let i = 0; i < 60; i++) sim.step(dt, { x: 4, y: 3 });
  assert.equal(wind(), 0);
  for (let i = 0; i < 60; i++) sim.step(dt, { x: 12, y: 3 });
  assert.ok(wind() > 1);
  sim.free();
});

test("coarser fog carries the scene over", () => {
  const sim = make();
  sim.start(4, 3, 0);
  for (let i = 0; i < 120; i++) sim.step(dt, { x: 12, y: 6 });
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const { car } = sim;
  const wind = sim.view("u").slice();
  const fog = mean(sim.view("rho"));
  const next = sim.coarser(1);
  assert.deepEqual(next.car, car);
  assert.deepEqual(next.view("u"), wind);
  assert.ok(Math.abs(mean(next.view("rho")) - fog) < 0.02 * fog);
  next.step(dt, { x: 12, y: 6 });
  assert.ok(next.leak(dt) < 0.01);
  next.free();
});

test("freed grids are reused, so resizing does not leak", () => {
  make().free();
  const size = wasm.memory.buffer.byteLength;
  for (let i = 0; i < 20; i++) make().free();
  assert.equal(wasm.memory.buffer.byteLength, size);
});
