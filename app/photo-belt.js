"use strict";

async function createPhotoBelt() {
  const scale = 4;
  const width = Sorter.WIDTH * scale;
  const height = Sorter.HEIGHT * scale;
  const frame = document.createElement("canvas");
  frame.width = width;
  frame.height = height;
  const ctx = frame.getContext("2d", { willReadFrequently: true });
  const texture = ctx.createImageData(width, height);
  let seed = 41;
  for (let i = 0; i < width * height; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const level = 39 + (seed >>> 28) + (i % 5 === 0 ? 6 : 0) + (Math.floor(i / width) % 3 ? 0 : 6);
    texture.data.set([level, level + 6, level + 8, 255], i * 4);
  }
  const detect = await makeBeltDetector();
  const assets = [...window.cutouts, ...window.beltExtras];
  const poses = window.beltPoses.map((group) => group.slice());
  // Additional cans are reserved for the unseen-items comparison.
  poses[1].push([784, 90, 8], [46, 85, 24], [1483, 83, -21], [67, 87, 0]);
  const sprites = await Promise.all(poses.map((group, kind) => Promise.all(group.map(async ([id, size, angle]) => {
    const asset = assets.find((entry) => entry.kind === kind && entry.id === id);
    const image = new Image();
    image.src = asset.src;
    await image.decode();
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = 192;
    const brush = sprite.getContext("2d");
    brush.translate(96, 96);
    brush.rotate(angle * Math.PI / 180);
    const factor = size / Math.max(image.width, image.height);
    brush.scale(factor, factor);
    brush.drawImage(image, -image.width / 2, -image.height / 2);
    const shaded = document.createElement("canvas");
    shaded.width = shaded.height = 192;
    const shadow = shaded.getContext("2d");
    shadow.shadowColor = "#0009";
    shadow.shadowBlur = 7;
    shadow.shadowOffsetY = 6;
    shadow.drawImage(sprite, 0, 0);
    // Approximate response of the simulated material at the sensing line.
    const response = [0.07, 0.87, 0.08, 0.03, 0.10, 0.06, 0.26];
    shaded.inductance = response[kind];
    return shaded;
  }))));

  function render(items) {
    ctx.putImageData(texture, 0, 0);
    for (const item of items) {
      ctx.drawImage(item.sprite, Math.round(item.x * scale) - 96, Math.round(item.y * scale) - 96);
    }

  }

  function capture(items) {
    render(items);
    return detect(frame);
  }

  return { frame, sprites, capture, render };
}
