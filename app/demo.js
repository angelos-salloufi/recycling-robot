"use strict";

const { WIDTH, HEIGHT, ZONE, DT, PICK_TIME, CYCLE_TIME, LABELS, Simulation } = Sorter;
const get = (id) => document.getElementById(id);
const canvas = get("camera");
const context = canvas.getContext("2d");
let photoBelt;
const scale = canvas.width / WIDTH;
const colors = ["#adf1ac", "#a6ceff", "#d3b9fa", "#d3b9fa"];
const amber = "#f3c27b";
const base = [198, 83];
const binPositions = [[211, 85], [231, 85]];
let simulation, running, accumulator, previousTime;

function box(x, y, width, height, fill, stroke) {
  if (fill) {
    context.fillStyle = fill;
    context.fillRect(x, y, width, height);
  }
  if (stroke) {
    context.strokeStyle = stroke;
    context.strokeRect(x, y, width, height);
  }
}

function line(points, color, width = 1) {
  context.beginPath();
  context.moveTo(...points[0]);
  for (const point of points.slice(1)) context.lineTo(...point);
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
  context.lineWidth = 1;
}

function dot(x, y, radius, color) {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
}

function label(text, x, y, color, size = 3.2) {
  context.fillStyle = color;
  context.font = "600 " + size + "px Consolas, monospace";
  context.fillText(text, x, y);
}

function drawBelt() {
  box(0, 0, WIDTH, 13, "#111819");
  box(0, 83, WIDTH, 13, "#111819");
  for (const y of [10, 82]) {
    box(0, y, WIDTH, 3, "#495a5b");
    box(0, y + 1, WIDTH, 1, "#708384");
    for (let x = 5; x < WIDTH; x += 16) dot(x, y + 1.5, 0.6, "#192526");
  }
  for (let x = (simulation.time * simulation.speed) % 23; x < WIDTH; x += 23) {
    line([[x, 17], [x, 80]], "#a3bbb20b", 0.5);
  }
  for (const x of [6, 55, 104, 207]) {
    line([[x, 46], [x + 4, 48], [x, 50]], "#a3bbb23b", 0.65);
  }
  box(ZONE[0], 14, ZONE[1] - ZONE[0], 67, "#efbf6610");
  context.setLineDash([2, 1.6]);
  context.lineWidth = 0.62;
  box(ZONE[0], 14, ZONE[1] - ZONE[0], 67, null, amber);
  context.setLineDash([]);
  context.lineWidth = 1;
  if (simulation.coils) {
    const x = Sorter.SENSOR_X;
    const peak = Math.max(...simulation.coils);
    const color = peak > 0.55 ? colors[1] : "#c2cdce";
    label("METAL " + Math.round(100 * peak) + "%", x - 9, 7, color);
    for (let lane = 2; lane < 10; lane++) {
      const strong = simulation.coils[lane] > 0.55;
      line([[x, lane * 8], [x, lane * 8 + 7]], strong ? colors[1] : "#bcd2d64d", strong ? 1.4 : 0.4);
    }
  }
  label("INFEED", 5, 7, "#b9cccc");
  label("PICKUP ZONE", ZONE[0] + 3, 7, amber);
  label("OUTFEED", 208, 7, colors[2]);
  binPositions.forEach(([x, y], kind) => {
    context.lineWidth = 0.53;
    box(x - 8, y - 3.9, 15, 11, "#182122", colors[kind]);
    label(LABELS[kind].toUpperCase(), x - 6, 91, colors[kind], 2.85);
  });
}

function drawTracks() {
  const tracks = simulation.visible.filter((track) => track.state !== "picked");
  const tags = [];
  for (const track of tracks) {
    const color = track.state === "skipped" ? amber : (colors[track.kind] ?? colors[2]);
    context.lineWidth = 0.48;
    box(track.left - 1.3, track.top - 1.3, track.right - track.left + 2.6, track.bottom - track.top + 2.6, null, color);
    const metal = track.metal > 0.55 && track.kind === 1;
    const labelName = metal ? "CAN + METAL" : Sorter.photoLabels[track.kind].toUpperCase();
    const text = track.state === "skipped" ? "MISSED" : labelName;
    const width = text.length * 1.8 + 1.8;
    const x = Math.max(0, Math.min(WIDTH - width, track.left - 1.5));
    const positions = [track.top - 6.7, track.bottom + 1.5, track.top + 0.3];
    const y = positions.find((top) => top >= 13 && top + 5.2 <= 82 &&
      tracks.every((other) => other === track || x + width < other.left || x > other.right ||
        top + 5.2 < other.top - 1.3 || top > other.bottom + 1.3) &&
      tags.every((tag) => x + width < tag.x || x > tag.x + tag.width || Math.abs(tag.y - top) > 5.2));
    if (y !== undefined) tags.push({ x, y, width, text, color });
  }
  for (const tag of tags) {
    box(tag.x, tag.y, tag.width, 5.2, "#0e1618e8");
    label(tag.text, tag.x + 0.9, tag.y + 3.9, tag.color, 3);
  }
}

function drawGripper() {
  const job = simulation.controller.job;
  const interpolate = (from, to, fraction) => from + (to - from) * Math.max(0, Math.min(1, fraction));
  let head = base;
  let holding = false;
  if (job) {
    const phase = simulation.time - job.started;
    const target = [job.x, job.y];
    if (phase < PICK_TIME) {
      head = base.map((value, i) => interpolate(value, target[i], phase / PICK_TIME));
    } else {
      const transfer = (phase - PICK_TIME) / (CYCLE_TIME - PICK_TIME);
      head = target.map((value, i) => interpolate(value, binPositions[job.bin][i], transfer));
      holding = Boolean(job.item);
    }
  }
  if (holding) {
    const size = 192 / scale;
    context.drawImage(job.item.sprite, head[0] - size / 2, head[1] - size / 2, size, size);
  }
  const elbow = [(base[0] + head[0]) / 2 + 3, (base[1] + head[1]) / 2 - 4];
  line([base, elbow, head], "#101717", 4);
  line([base, elbow, head], "#9aa9aa", 1.9);
  dot(...base, 3.1, "#758587");
  dot(...base, 1.6, "#273233");
  dot(...elbow, 1.3, "#d0dddd");
  box(head[0] - 2.1, head[1] - 2.1, 4.2, 4.2, holding ? colors[job.kind] : "#dce6e5", "#2d3b3d");
}

function renderCamera() {
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.imageSmoothingEnabled = false;
  context.drawImage(photoBelt.frame, 0, 0, WIDTH, HEIGHT);
  drawBelt();
  drawTracks();
  drawGripper();
}

function renderResults() {
  const { time, metrics, done } = simulation;
  get("play").textContent = done ? "Run again" : running ? "Pause" : time > DT ? "Resume" : "Run simulation";
  for (const key of ["sorted", "bypassed", "missed", "wrong"]) {
    get(key).textContent = metrics[key];
  }
  get("wrong-result").hidden = metrics.wrong === 0;
}

function render() {
  renderCamera();
  renderResults();
}

async function reset() {
  running = false;
  accumulator = 0;
  simulation = new Simulation({ scenario: get("scenario").value, photoBelt, sensor: get("sensor").checked });
  await simulation.tick();
  render();
}

async function animate(now) {
  if (running) {
    accumulator += Math.min(0.1, (now - previousTime) / 1000);
    if (accumulator >= DT) {
      while (accumulator >= DT && !simulation.done) {
        await simulation.tick();
        accumulator -= DT;
      }
      if (simulation.done) running = false;
      render();
    }
  }
  previousTime = now;
  requestAnimationFrame(animate);
}

get("play").addEventListener("click", async () => {
  if (simulation.done) await reset();
  running = !running;
  previousTime = performance.now();
  render();
});
get("sensor").addEventListener("change", reset);
get("scenario").addEventListener("change", reset);
get("reset").addEventListener("click", reset);

get("sensor").disabled = get("scenario").disabled = get("reset").disabled = true;
createPhotoBelt().then(async (belt) => {
  photoBelt = belt;
  await reset();
  get("sensor").disabled = get("scenario").disabled = get("reset").disabled = get("play").disabled = false;
  requestAnimationFrame(animate);
}).catch((error) => {
  get("play").textContent = "Model unavailable";
  console.error(error);
});
