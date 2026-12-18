"use strict";

async function exportTrainingData() {
  const config = studio.settings();
  const { w: WIDTH, h: HEIGHT, names: LABELS } = config;
  if (!get("seed").reportValidity()) return;
  const count = Number(get("count").value);
  const seed = Number(get("seed").value);
  const status = get("progress");
  const zip = new JSZip();
  const bitmap = studio.surface(WIDTH, HEIGHT);
  const controls = ["source", "spacing", "seed", "count", "generate"].map(get);
  for (const control of controls) control.disabled = true;
  let cancelled = false;
  get("cancel-export").hidden = false;
  get("cancel-export").onclick = () => { cancelled = true; };
  let total = 0;
  try {
    if (config.photo) {
      const sources = window.cutouts.map(({ split, id, kind, source }) => [split, id, LABELS[kind], source].join(","));
      zip.file("sources.csv", "split,taco_id,class,url\n" + sources.join("\n"));
    }
    zip.file("settings.json", JSON.stringify(config, null, 2));
    zip.file("data.yaml", "train: images/train\nval: images/val\ntest: images/test\nnames: " + JSON.stringify(LABELS) + "\n");
    for (let i = 0; i < count; i++) {
      if (cancelled) {
        status.textContent = "Export canceled.";
        return;
      }
      const { split, boxes } = studio.frame(config, i, bitmap);
      const name = split + "/" + seed + "-" + i;
      const extension = config.photo ? ".jpg" : ".png";
      const image = await new Promise((resolve) => bitmap.toBlob(resolve, config.photo ? "image/jpeg" : "image/png", 0.9));
      if (!image) throw new Error("Image encoding failed");
      zip.file("images/" + name + extension, image);
      const rows = boxes.map(({ kind, left, right, top, bottom }) => {
        const values = [(left + right) / (2 * WIDTH), (top + bottom) / (2 * HEIGHT),
          (right - left) / WIDTH, (bottom - top) / HEIGHT];
        return kind + " " + values.map((value) => value.toFixed(7)).join(" ");
      });
      total += rows.length;
      zip.file("labels/" + name + ".txt", rows.join("\n"));
      status.textContent = "Generated " + (i + 1) + " of " + count + " images";
    }
    status.textContent = "Packaging " + count + " images…";
    const archive = await zip.generateAsync({ type: "blob" });
    if (cancelled) {
      status.textContent = "Export canceled.";
      return;
    }
    const url = URL.createObjectURL(archive);
    const link = document.createElement("a");
    link.href = url;
    link.download = (config.photo ? "photo-belt-" : "belt-") + seed + "-" + count + ".zip";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    status.textContent = count + " images · " + total + " labeled objects · seed " + seed;
  } catch (error) {
    status.textContent = "Export failed. " + error.message;
  } finally {
    for (const control of controls) control.disabled = false;
    get("cancel-export").hidden = true;
  }
}

get("generate").addEventListener("click", exportTrainingData);

let detector;
let currentPrediction;

async function loadDetector() {
  if (detector) return detector;
  await openBeltModel();
  detector = await ort.InferenceSession.create(decodeBytes(window.visionAssets.model), { executionProviders: ["wasm"] });
  delete window.visionAssets.model;
  return detector;
}

function overlap(a, b) {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const area = (box) => (box.right - box.left) * (box.bottom - box.top);
  return width * height / Math.max(1, area(a) + area(b) - width * height);
}

function drawPredictions() {
  const cutoff = Number(get("threshold").value);
  get("score-value").textContent = cutoff + "%";
  if (!currentPrediction) return;
  const { photo, candidates } = currentPrediction;
  const preview = get("preview");
  preview.hidden = false;
  preview.width = preview.height = 640;
  const ctx = preview.getContext("2d");
  ctx.drawImage(photo, 0, 0);
  const kept = [];
  for (const candidate of candidates) {
    if (candidate.score < cutoff / 100) break;
    if (kept.some((previous) => overlap(previous, candidate) > 0.45)) continue;
    kept.push(candidate);
    const { left, top, right, bottom, kind, score } = candidate;
    ctx.strokeStyle = ctx.fillStyle = colors[kind];
    ctx.lineWidth = 3;
    ctx.strokeRect(left, top, right - left, bottom - top);
    const x = Math.min(515, Math.max(0, left));
    const y = Math.max(24, top);
    ctx.fillRect(x, y - 24, 125, 24);
    ctx.fillStyle = "#101617";
    ctx.font = "bold 16px system-ui";
    ctx.fillText(LABELS[kind] + " " + Math.round(score * 100) + "%", x + 5, y - 6);
  }
  get("prediction").textContent = kept.length ? kept.map((item) =>
    LABELS[item.kind] + " " + Math.round(item.score * 100) + "%").join(" · ") :
    "No bottles or cans detected at this score cutoff.";
}

async function detectPhoto(url) {
  currentPrediction = null;
  get("preview").hidden = true;
  get("photo").disabled = get("sample").disabled = true;
  get("prediction").textContent = "Analyzing photo on this computer…";
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const session = await loadDetector();
    const photo = document.createElement("canvas");
    photo.width = photo.height = 640;
    const ctx = photo.getContext("2d");
    ctx.fillStyle = "#727272";
    ctx.fillRect(0, 0, 640, 640);
    const ratio = 640 / Math.max(image.width, image.height);
    const w = Math.round(image.width * ratio);
    const h = Math.round(image.height * ratio);
    ctx.drawImage(image, Math.floor((640 - w) / 2), Math.floor((640 - h) / 2), w, h);
    const pixels = ctx.getImageData(0, 0, 640, 640).data;
    const plane = 640 * 640;
    const tensor = new Float32Array(plane * 3);
    for (let i = 0; i < plane; i++) {
      for (let c = 0; c < 3; c++) tensor[c * plane + i] = pixels[4 * i + c] / 255;
    }
    const { detections } = await session.run({ images: new ort.Tensor("float32", tensor, [1, 3, 640, 640]) });
    const n = detections.dims[2];
    const data = detections.data;
    const proposals = Array.from({ length: n }, (_, i) => i);
    proposals.sort((a, b) => data[7 * n + b] - data[7 * n + a]);
    const candidates = proposals.slice(0, 200).map((i) => {
      const kind = data[4 * n + i] > data[5 * n + i] ? 0 : 1;
      return { kind, score: data[(4 + kind) * n + i], left: data[i], top: data[n + i],
        right: data[2 * n + i], bottom: data[3 * n + i] };
    }).sort((a, b) => b.score - a.score);
    currentPrediction = { photo, candidates };
    drawPredictions();
  } catch (error) {
    get("prediction").textContent = "Photo analysis failed. " + error.message;
  } finally {
    get("photo").disabled = get("sample").disabled = false;
    if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  }
}

get("photo").addEventListener("change", (event) => {
  const [file] = event.target.files;
  if (file) detectPhoto(URL.createObjectURL(file));
});
get("sample").addEventListener("click", () => {
  get("photo").value = "";
  detectPhoto(window.samplePhoto);
});
get("threshold").addEventListener("input", drawPredictions);
