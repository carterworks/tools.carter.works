import { Fog, loadSolver } from "./solver.js";
import { View } from "./view.js";

const AREA = 185;
const CELLS = 36000;
const DETAILS = [3, 2, 1];
const BUDGET = 13;
const EDGE = 3;
const HANDOVER = 4000;
const CLEARANCE = 1.75;

const $ = (id) => document.getElementById(id);
const canvas = $("stage");
const swirl = $("swirl");
const showSpin = $("spin");
const pause = $("pause");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (x, low, high) => Math.max(low, Math.min(high, x));

let wasm;
let view;
let sim;
let detail = 0;
let costs = [];
let paused = false;
let last = 0;
let clock = 0;
let pointer = null;
let touched = -Infinity;
const keys = new Set();

function build() {
  const aspect = clamp(innerWidth / innerHeight, 0.4, 2.8);
  const h = Math.sqrt(AREA / CELLS);
  const nx = Math.round(Math.sqrt(CELLS * aspect) / 8) * 8;
  const ny = Math.round(nx / aspect);
  sim?.free();
  sim = new Fog(wasm, { nx, ny, detail: DETAILS[detail], h });
  sim.swirl = Number(swirl.value);
  restart();
}

function restart() {
  clock = 0;
  costs = [];
  const { x, y } = lap(0);
  const next = lap(0.05);
  sim.start(x, y, Math.atan2(next.y - y, next.x - x));
  sim.paint();
}

/** What part of the grid is on screen. The outermost cells are wall, so they stay out of sight. */
function windowed() {
  const metre = Math.max(
    canvas.width / ((sim.nx - 2 * EDGE) * sim.h),
    canvas.height / ((sim.ny - 2 * EDGE) * sim.h),
  );
  return {
    metre,
    x: (sim.width - canvas.width / metre) / 2,
    y: (sim.height - canvas.height / metre) / 2,
  };
}

function resize() {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * ratio);
  canvas.height = Math.round(innerHeight * ratio);
  const drift = (innerWidth / innerHeight) * (sim.ny / sim.nx);
  // A phone's address bar changes the height a little on every scroll. Cropping covers that without losing the fog.
  if (drift > 1.25 || drift < 0.8) build();
  if (paused) draw();
}

function lap(t) {
  return {
    x: sim.width * (0.5 + 0.33 * Math.sin(0.72 * t - 1.1)),
    y: sim.height * (0.5 + 0.26 * Math.sin(1.44 * t + 0.5)),
  };
}

function aim(now) {
  const { x, y, yaw } = sim.car;
  let target = { x, y };
  if (keys.size) {
    const go = keys.has("up");
    const turn = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0);
    if (go || turn) {
      const forward = go ? 6 : 1.4;
      const side = turn * (go ? 5 : 2.4);
      target.x += forward * Math.cos(yaw) - side * Math.sin(yaw);
      target.y += forward * Math.sin(yaw) + side * Math.cos(yaw);
    }
  } else if (pointer) {
    const ratio = canvas.width / innerWidth;
    const shown = windowed();
    target = { x: shown.x + (pointer.x * ratio) / shown.metre, y: shown.y + (pointer.y * ratio) / shown.metre };
  } else if (!still.matches && now - touched > HANDOVER) {
    target = lap(clock);
  }
  return {
    x: clamp(target.x, CLEARANCE, sim.width - CLEARANCE),
    y: clamp(target.y, CLEARANCE, sim.height - CLEARANCE),
  };
}

function draw() {
  view.draw(sim, windowed(), showSpin.checked);
}

/** Drops to coarser fog on a machine that can't keep up. */
function settleDetail(cost) {
  costs.push(cost);
  // The first second or two runs slow while the browser optimises the solver, so only a hopeless start counts then.
  const budget = { 45: 2 * BUDGET, 150: BUDGET }[costs.length];
  if (!budget || detail === DETAILS.length - 1) return;
  const recent = costs.slice(-40).sort((a, b) => a - b);
  if (recent[20] <= budget) return;
  detail += 1;
  costs = [];
  sim = sim.coarser(DETAILS[detail]);
}

function frame(now) {
  if (paused) return;
  requestAnimationFrame(frame);
  // Fast screens would double the work, and every extra step softens the fog a little.
  if (now - last < 12) return;
  const dt = clamp((now - last) / 1000, 1 / 120, 1 / 40);
  last = now;
  clock += dt;
  const start = performance.now();
  sim.step(dt, aim(now));
  sim.paint();
  const cost = performance.now() - start;
  draw();
  report(cost, now);
  settleDetail(cost);
}

let shownAt = 0;
let average = 0;
function report(cost, now) {
  average = average ? average + 0.05 * (cost - average) : cost;
  if (now - shownAt < 500) return;
  shownAt = now;
  $("cost").textContent =
    `${average.toFixed(1)} ms a step, ${(sim.nx * sim.ny * sim.detail ** 2).toLocaleString("en-US")} fog cells`;
}

function setPaused(next) {
  paused = next;
  pause.textContent = paused ? "Play" : "Pause";
  if (!paused) {
    last = performance.now();
    requestAnimationFrame(frame);
  }
}

const steering = {
  ArrowUp: "up", KeyW: "up",
  ArrowDown: "down", KeyS: "down",
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
};

function listen() {
  const follow = (event) => {
    pointer = { x: event.clientX, y: event.clientY };
  };
  const letGo = () => {
    if (pointer) touched = performance.now();
    pointer = null;
  };
  canvas.addEventListener("pointerdown", (event) => {
    canvas.setPointerCapture(event.pointerId);
    follow(event);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "touch" || pointer) follow(event);
  });
  canvas.addEventListener("pointerup", (event) => {
    if (event.pointerType === "touch") letGo();
  });
  canvas.addEventListener("pointercancel", letGo);
  canvas.addEventListener("pointerleave", letGo);
  canvas.addEventListener("keydown", (event) => {
    const way = steering[event.code];
    if (!way || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    keys.add(way);
  });
  addEventListener("keyup", (event) => {
    if (keys.delete(steering[event.code])) touched = performance.now();
  });
  addEventListener("blur", () => {
    keys.clear();
    letGo();
  });
  addEventListener("resize", resize);
  pause.addEventListener("click", () => setPaused(!paused));
  $("fresh").addEventListener("click", () => {
    restart();
    draw();
  });
  swirl.addEventListener("input", () => {
    sim.swirl = Number(swirl.value);
  });
  showSpin.addEventListener("change", draw);
}

async function open() {
  const sprite = new Image();
  sprite.src = "car.webp";
  [wasm] = await Promise.all([loadSolver(fetch("fog.wasm")), sprite.decode()]);
  view = new View(canvas, sprite);
  build();
  resize();
  listen();
  document.body.dataset.ready = "";
  setPaused(false);
}

open().catch((error) => {
  console.error(error);
  $("trouble").textContent =
    "This demo could not start. It needs a browser with WebGL 2 and WebAssembly SIMD.";
  $("trouble").hidden = false;
});
