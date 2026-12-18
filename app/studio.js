"use strict";

const studio = (() => {
  const width = 960, height = 432;
  const labels = ["Bottle", "Can", "Food container", "Foam"];
  const palette = ["#b2ffab", "#8fd4ff", "#ffcb81", "#e7b0ff"];
  const preview = get("scene");
  const ctx = preview.getContext("2d");
  let index = 0;
  let current;
  let interval;
  let ready = false;
  const library = Promise.all(window.cutouts.map(async (asset) => {
    asset.image = new Image();
    asset.image.src = asset.src;
    await asset.image.decode();
  }));

  function random(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function surface(w, h) {
    const result = document.createElement("canvas");
    result.width = w;
    result.height = h;
    return result;
  }

  // Reuse a textured strip and shift it between exposures.
  const strip = surface(width * 2, height);
  const texture = strip.getContext("2d");
  const noise = random(17);
  const pattern = texture.createImageData(strip.width, height);
  for (let i = 0; i < pattern.data.length; i += 4) {
    const x = (i / 4) % strip.width;
    const y = Math.floor(i / 4 / strip.width);
    const value = 52 + noise() * 14 + (y % 3 === 0 ? 5 : 0) + (x % 5 === 0 ? 2 : 0);
    pattern.data.set([value, value + 5, value + 7, 255], i);
  }
  texture.putImageData(pattern, 0, 0);
  for (let i = 0; i < 400; i++) {
    texture.fillStyle = noise() < 0.5 ? "#00000015" : "#ffffff0c";
    texture.fillRect(noise() * strip.width, noise() * height, 12 + noise() * 120, 1);
  }
  const layer = surface(320, 320);
  const paint = layer.getContext("2d", { willReadFrequently: true });
  const owners = new Uint8Array(width * height);

  function belt(target, rng) {
    target.drawImage(strip, -Math.floor(rng() * width), 0);
    const edge = target.createLinearGradient(0, 0, 0, height);
    for (const [stop, value] of [[0,"#000b"],[0.14,"#0000"],[0.8,"#0000"],[1,"#000a"]]) edge.addColorStop(stop, value);
    target.fillStyle = edge;
    target.fillRect(0, 0, width, height);
    for (const y of [0, height - 14]) {
      const rail = target.createLinearGradient(0, y, 0, y + 14);
      rail.addColorStop(0, "#40484c");
      rail.addColorStop(0.35, "#b2babd");
      rail.addColorStop(1, "#454f52");
      target.fillStyle = rail;
      target.fillRect(0, y, width, 14);
      target.fillStyle = "#293236";
      for (let x = 25; x < width; x += 125) {
        target.beginPath();
        target.arc(x, y + 7, 3, 0, Math.PI * 2);
        target.fill();
      }
    }
  }

  function place(target, asset, x, y, angle, size, light, id) {
    const image = asset.image;
    const scale = size / Math.max(image.width, image.height);
    paint.clearRect(0, 0, 320, 320);
    paint.save();
    paint.translate(160, 160);
    paint.rotate(angle);
    paint.scale(scale, scale);
    paint.filter = "brightness(" + light + ")";
    paint.drawImage(image, -image.width / 2, -image.height / 2);
    paint.restore();
    const rgba = paint.getImageData(0, 0, 320, 320).data;
    const offsetX = Math.round(x) - 160, offsetY = Math.round(y) - 160;
    // The topmost cutout owns each visible pixel. Shadows never enter the mask.
    for (let row = 0; row < 320; row++) {
      const py = offsetY + row;
      if (py < 14 || py >= height - 14) continue;
      for (let col = 0; col < 320; col++) {
        const px = offsetX + col;
        if (px >= 0 && px < width && rgba[(row * 320 + col) * 4 + 3] >= 128) {
          owners[py * width + px] = id;
        }
      }
    }
    target.drawImage(layer, offsetX, offsetY);
  }

  function photoFrame(seed, split, spacing, bitmap) {
    const rng = random(seed);
    const target = bitmap.getContext("2d");
    belt(target, rng);
    target.save();
    target.beginPath();
    target.rect(0, 14, width, height - 28);
    target.clip();
    target.shadowColor = "#0009";
    target.shadowBlur = 7 + rng() * 9;
    target.shadowOffsetX = rng() * 12 - 6;
    target.shadowOffsetY = 6 + rng() * 5;
    owners.fill(0);
    const pool = window.cutouts.filter((asset) => asset.split === split);
    const boxes = [];
    const slots = [[155,117],[476,117],[795,117],[155,314],[476,314],[795,314]];
    const count = 4 + Math.floor(rng() * 3);
    const light = 0.84 + rng() * 0.30;
    for (let i = 0; i < count; i++) {
      const pick = Math.floor(rng() * slots.length);
      let [x, y] = slots.splice(pick, 1)[0];
      const choices = pool.filter((asset) => !boxes.some((box) => box.id === asset.id));
      const asset = choices[Math.floor(rng() * choices.length)];
      const size = (asset.kind === 0 ? 184 : 133) + rng() * 33;
      const angle = rng() * Math.PI * 2;
      if (spacing === "close" && i % 2 === 1) {
        const previous = boxes[i - 1];
        x = previous.x + (previous.x > 480 ? -1 : 1) * (38 + rng() * 30);
        y = previous.y + rng() * 34 - 17;
      } else if (spacing === "mixed") {
        x += rng() * 112 - 56;
        y += rng() * 66 - 33;
      }
      const diagonal = Math.hypot(asset.image.width, asset.image.height) / Math.max(asset.image.width, asset.image.height);
      const length = Math.min(size, (spacing === "even" ? 183 : 294) / diagonal);
      const radius = length * diagonal / 2;
      x = Math.max(radius, Math.min(width - radius, x));
      y = Math.max(15 + radius, Math.min(height - 15 - radius, y));
      place(target, asset, x, y, angle, length, light * (0.94 + rng() * 0.12), i + 1);
      boxes.push({ kind: asset.kind, id: asset.id, x, y, left: width, top: height, right: 0, bottom: 0, area: 0 });
    }
    target.restore();
    for (let i = 0; i < owners.length; i++) {
      if (!owners[i]) continue;
      const box = boxes[owners[i] - 1];
      const x = i % width, y = Math.floor(i / width);
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x + 1);
      box.bottom = Math.max(box.bottom, y + 1);
      box.area++;
    }
    return boxes.filter((box) => box.area >= 20);
  }

  function settings() {
    const photo = get("source").value === "photo";
    return { photo, seed: Number(get("seed").value), spacing: get("spacing").value,
      count: Number(get("count").value), names: photo ? labels : Sorter.LABELS,
      w: photo ? width : Sorter.WIDTH, h: photo ? height : Sorter.HEIGHT };
  }

  function frame(config, i, bitmap) {
    const position = config.photo ? (i + 2) % 10 : i % 10;
    const split = position === 0 ? "test" : position === 1 ? "val" : "train";
    const seed = (config.seed + Math.imul(i, 2654435761)) >>> 0;
    if (config.photo) return { split, boxes: photoFrame(seed, split, config.spacing, bitmap) };
    const { pixels, boxes } = Sorter.trainingFrame(seed);
    bitmap.getContext("2d").putImageData(new ImageData(pixels, config.w, config.h), 0, 0);
    return { split, boxes };
  }

  function draw() {
    if (!current) return;
    const { config, bitmap, boxes, split } = current;
    preview.height = Math.round(width * config.h / config.w);
    ctx.drawImage(bitmap, 0, 0, preview.width, preview.height);
    const factor = width / config.w;
    ctx.font = "bold 15px Segoe UI, sans-serif";
    if (get("show-boxes").checked) {
      const tags = [];
      for (const box of boxes) {
        const name = config.names[box.kind];
        const w = ctx.measureText(name).width + 16;
        const x = box.left * factor, y = box.top * factor;
        ctx.strokeStyle = ctx.fillStyle = palette[box.kind];
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, (box.right - box.left) * factor, (box.bottom - box.top) * factor);
        const tx = Math.min(width - w, x);
        const options = [y - 23, box.bottom * factor, y, box.bottom * factor - 23];
        const ty = options.find((top) => top >= 0 && top + 23 <= preview.height &&
          tags.every((tag) => top >= tag.y + 24 || top + 24 <= tag.y || tx >= tag.x + tag.w || tx + w <= tag.x));
        tags.push({ x: tx, y: ty ?? Math.max(0, y - 23), w, name, color: palette[box.kind] });
      }
      for (const tag of tags) {
        ctx.fillStyle = tag.color;
        ctx.fillRect(tag.x, tag.y, tag.w, 23);
        ctx.fillStyle = "#111919";
        ctx.fillText(tag.name, tag.x + 8, tag.y + 17);
      }
    }
    get("scene-number").textContent = (index + 1) + " / " + config.count + " · " + split;
    get("objects").replaceChildren(...config.names.map((name, kind) => {
      const span = document.createElement("span");
      const dot = document.createElement("i");
      dot.className = "swatch";
      dot.style.color = palette[kind];
      span.append(dot, name + " × " + boxes.filter((box) => box.kind === kind).length);
      return span;
    }));
  }

  function update(step = 0) {
    if (!ready || !get("seed").checkValidity()) return;
    const config = settings();
    index = step ? (index + step + config.count) % config.count : 0;
    const bitmap = surface(config.w, config.h);
    current = { config, bitmap, ...frame(config, index, bitmap) };
    get("spacing-control").hidden = !config.photo;
    get("resolution").textContent = config.w + " × " + config.h;
    get("method").textContent = config.photo ?
      "The 47 cutouts come from TACO photographs. Each photo appears in only one split. Labels cover the visible part of each object." :
      "Procedural objects from the original simulator. Each PNG includes a separate YOLO label file.";
    draw();
  }

  function changeView(name) {
    const view = ["studio", "belt", "photos"].includes(name) ? name : "belt";
    for (const section of document.querySelectorAll(".view")) section.hidden = section.id !== view;
    for (const tab of document.querySelectorAll("[data-view]")) tab.setAttribute("aria-pressed", tab.dataset.view === view);
    if (view !== "belt" && running) get("play").click();
    if (view !== "studio") stopCycle();
  }
  function stopCycle() {
    clearInterval(interval);
    interval = undefined;
    get("cycle").textContent = "Play scenes";
  }
  get("cycle").onclick = () => {
    if (interval) return stopCycle();
    get("cycle").textContent = "Pause scenes";
    interval = setInterval(() => update(1), 2500);
  };
  for (const tab of document.querySelectorAll("[data-view]")) tab.onclick = () => {
    changeView(tab.dataset.view);
    history.replaceState(null, "", "#" + tab.dataset.view);
  };
  const shortcuts = { "#photo-tool": "photos", "#dataset-tool": "studio" };
  changeView(shortcuts[location.hash] || location.hash.slice(1));
  for (const id of ["count", "seed", "spacing", "source"]) get(id).onchange = () => {
    get("progress").textContent = "80% training · 10% validation · 10% test";
    update();
  };
  get("previous").onclick = () => update(-1);
  get("next").onclick = () => update(1);
  get("show-boxes").onchange = draw;
  get("generate").disabled = true;
  library.then(() => {
    ready = true;
    update();
    get("generate").disabled = false;
  }).catch((error) => { get("method").textContent = "Could not load photo assets. " + error.message; });
  return { settings, frame, surface };
})();
