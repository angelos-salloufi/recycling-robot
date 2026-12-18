"use strict";

const decodeBytes = (encoded) => Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
let runtimeReady;

function openBeltModel() {
  if (!runtimeReady) {
    runtimeReady = (async () => {
      const wasm = URL.createObjectURL(new Blob([decodeBytes(window.visionAssets.wasm)], { type: "application/wasm" }));
      try {
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.wasmPaths = { "ort-wasm-simd.wasm": wasm };
        return await ort.InferenceSession.create(decodeBytes(window.beltModel), { executionProviders: ["wasm"] });
      } finally {
        URL.revokeObjectURL(wasm);
        delete window.beltModel;
        delete window.visionAssets.wasm;
      }
    })();
  }
  return runtimeReady;
}

function readGrid(data) {
  const cells = 40 * 16;
  const proposals = [];
  for (let i = 0; i < cells; i++) {
    const scores = [];
    let total = 1;
    for (let k = 1; k <= 7; k++) {
      const weight = Math.exp(data[k * cells + i] - data[i]);
      scores.push(weight);
      total += weight;
    }
    const largest = Math.max(...scores);
    const confidence = largest / total;
    if (confidence < 0.22) continue;
    const x = (i % 40 + data[8 * cells + i]) * 6;
    const y = (Math.floor(i / 40) + data[9 * cells + i]) * 6;
    const halfWidth = data[10 * cells + i] * 15;
    const halfHeight = data[11 * cells + i] * 15;
    if (halfWidth < 2 || halfHeight < 2 || x < 1 || x > 235 || y < 15 || y > 81) continue;
    proposals.push({ x, y, kind: scores.indexOf(largest), confidence, scores: scores.map((v) => v / total),
      left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight });
  }
  const detections = [];
  for (const candidate of proposals.sort((a, b) => b.confidence - a.confidence)) {
    if (!detections.some((box) => overlap(box, candidate) > 0.42 ||
        Math.hypot(box.x - candidate.x, box.y - candidate.y) < 7)) detections.push(candidate);
  }
  return detections;
}

async function makeBeltDetector() {
  const model = await openBeltModel();
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 128;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  const plane = 320 * 128;
  const input = new Float32Array(3 * plane);
  return async (frame) => {
    ctx.drawImage(frame, 0, 0, 320, 128);
    const pixels = ctx.getImageData(0, 0, 320, 128).data;
    for (let i = 0; i < plane; i++) {
      input[i] = pixels[4 * i] / 255;
      input[i + plane] = pixels[4 * i + 1] / 255;
      input[i + 2 * plane] = pixels[4 * i + 2] / 255;
    }
    const result = await model.run({ image: new ort.Tensor("float32", input, [1, 3, 128, 320]) });
    return readGrid(result.grid.data);
  };
}
