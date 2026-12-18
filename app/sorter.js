(function (root) {
  "use strict";

  const WIDTH = 240;
  const HEIGHT = 96;
  const ZONE = [145, 190];
  const DT = 1 / 30;
  const PICK_TIME = 0.30;
  const CYCLE_TIME = 1.12;
  const ITEMS = [
    { name: "Bottle", bin: 0 },
    { name: "Can", bin: 1 },
    { name: "Food tray", bin: null },
    { name: "Foam insert", bin: null }
  ];
  const LABELS = ITEMS.map((item) => item.name);
  ITEMS.push({ name: "Carton", bin: null }, { name: "Cup", bin: null }, { name: "Wrapper", bin: null });
  const photoLabels = ITEMS.map((item) => item.name);
  const SCENARIOS = {
    waste: [
      [0, 0, 33], [0.65, 2, 62], [1.32, 1, 62], [1.56, 0, 34],
      [2.28, 3, 35], [2.91, 1, 35], [3.47, 0, 62], [4.17, 2, 34],
      [4.70, 1, 61], [5.02, 0, 33], [5.76, 3, 61], [6.65, 1, 35]
    ],
    standard: [
      [0, 0, 33], [1.32, 1, 62], [1.56, 0, 34], [2.91, 1, 35],
      [3.47, 0, 62], [4.70, 1, 61], [5.02, 0, 33], [6.65, 1, 35]
    ],
    spaced: [
      [0, 0, 33], [1.42, 1, 62], [2.84, 0, 34], [4.26, 1, 35],
      [5.68, 0, 62], [7.10, 1, 35]
    ],
    rush: [
      [0, 0, 33], [0.22, 1, 62], [0.58, 0, 32], [1.03, 1, 61],
      [1.71, 0, 33], [1.96, 1, 62], [2.19, 0, 34], [2.68, 1, 61]
    ],
    touching: [
      [0, 1, 33, { x: 37, angle: 0, finish: 0 }],
      [0, 1, 33, { angle: 0, finish: 1 }],
      [2.50, 0, 33, { angle: 0, finish: 2 }],
      [2.88, 3, 62, { angle: 0, finish: 0, targetY: 41 }]
    ]
  };

  function random(seed) {
    return () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function background(light) {
    const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const offset = (y * WIDTH + x) * 4;
        const belt = y >= 13 && y < 83;
        const grit = ((x * 19 ^ y * 31) & 7) - 3;
        const level = ((belt ? 31 : 17) + grit + ((x % 18 === 0 && belt) ? 5 : 0)) * light;
        pixels[offset] = level;
        pixels[offset + 1] = level + 5;
        pixels[offset + 2] = level + 8;
        pixels[offset + 3] = 255;
      }
    }
    return pixels;
  }

  const finishes = [[136, 180, 161], [128, 164, 190], [188, 162, 116], [156, 162, 178]];
  const trayFinishes = [[211, 136, 67], [217, 150, 79], [194, 110, 63], [205, 132, 70]];
  const foamFinishes = [[212, 215, 205], [196, 197, 194], [227, 222, 209], [203, 209, 207]];

  function paint(pixels, item, light, owners, id) {
    const angle = item.angle;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const palette = item.kind === 2 ? trayFinishes : item.kind === 3 ? foamFinishes : finishes;
    const color = palette[item.finish];
    const radius = Math.ceil(17 * item.size);
    for (let y = Math.max(0, Math.floor(item.y - radius)); y <= Math.min(HEIGHT - 1, item.y + radius); y++) {
      for (let x = Math.max(0, Math.floor(item.x - radius)); x <= Math.min(WIDTH - 1, item.x + radius); x++) {
        const dx = x - item.x;
        const dy = y - item.y;
        const u = (dx * cos + dy * sin) / item.size;
        const v = (-dx * sin + dy * cos) / item.size;
        const across = Math.abs(v);
        let shade;
        if (item.kind === 0) {
          if (u < -13 || u > 14) continue;
          const half = u > 9 ? 2 : u > 5 ? 5 - (u - 5) * 0.75 : u < -11 ? 4 : 5;
          if (across > half) continue;
          const label = u > -6 && u < 2;
          shade = (label ? 27 : 0) + (u > 11 ? -21 : 0) - 3 * across + (v < 0 ? 9 : 0);
        } else if (item.kind === 1) {
          if (Math.abs(u) > 8 || across > 6.2) continue;
          if (Math.abs(u) > 7 && across > 5.2) continue;
          const rim = Math.abs(u) > 6;
          const pullTab = u > 3 && u < 5 && across < 2;
          shade = (rim ? 35 : 0) - 3 * across - (pullTab ? 45 : 0) + (v < 0 ? 13 : 0);
        } else if (item.kind === 2) {
          if (Math.abs(u) > 10 || across > 9 || Math.abs(u) + across > 17.5) continue;
          const lip = Math.abs(u) > 8 || across > 7;
          const residue = Math.hypot(u + 3, v - 2) < 3.2 || Math.hypot(u - 3, v + 3) < 2.2;
          shade = lip ? 21 : residue ? -39 : -9;
        } else {
          if (Math.abs(u) > 9 || across > 8) continue;
          if (Math.hypot(u, v) < 4.9) continue;
          const beveled = Math.abs(u) > 7.5 || across > 6.5;
          const grain = ((x * 29 ^ y * 13) & 15) > 10 ? -14 : 0;
          shade = (beveled ? -21 : 8) + grain;
        }
        shade += ((x * 11 ^ y * 23) & 7) - 3;
        const offset = (y * WIDTH + x) * 4;
        if (owners) owners[y * WIDTH + x] = id;
        for (let channel = 0; channel < 3; channel++) {
          pixels[offset + channel] = (color[channel] + shade) * light;
        }
      }
    }
  }

  // Only the dataset exporter sees this pixel ownership map.
  function trainingFrame(seed) {
    const rng = random(seed);
    const light = 0.72 + rng() * 0.5;
    const pixels = background(light);
    const owners = new Uint8Array(WIDTH * HEIGHT);
    const count = 1 + Math.floor(rng() * 8);
    const boxes = [];
    for (let id = 1; id <= count; id++) {
      const item = {
        kind: Math.floor(rng() * LABELS.length), finish: Math.floor(rng() * finishes.length),
        x: 8 + rng() * (WIDTH - 16), y: 29 + rng() * 38,
        size: 0.78 + rng() * 0.45, angle: rng() * Math.PI * 2
      };
      paint(pixels, item, light, owners, id);
      boxes.push({ kind: item.kind, left: WIDTH, top: HEIGHT, right: 0, bottom: 0, area: 0 });
    }
    owners.forEach((id, index) => {
      if (!id) return;
      const box = boxes[id - 1];
      const x = index % WIDTH;
      const y = Math.floor(index / WIDTH);
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x + 1);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y + 1);
      box.area++;
    });
    return { pixels, boxes: boxes.filter((box) => box.area >= 20) };
  }

  function blobs(pixels, reference) {
    const mask = new Uint8Array(WIDTH * HEIGHT);
    const queue = new Int32Array(mask.length);
    for (let y = 13; y < 83; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const index = y * WIDTH + x;
        const offset = index * 4;
        mask[index] = Number(pixels[offset + 1] - reference[offset + 1] > 45);
      }
    }
    const regions = [];
    for (let index = 0; index < mask.length; index++) {
      if (!mask[index]) continue;
      mask[index] = 0;
      queue[0] = index;
      let end = 1;
      for (let start = 0; start < end; start++) {
        const pixel = queue[start];
        const x = pixel % WIDTH;
        for (const neighbor of [x > 0 ? pixel - 1 : -1, x < WIDTH - 1 ? pixel + 1 : -1, pixel - WIDTH, pixel + WIDTH]) {
          if (mask[neighbor]) {
            mask[neighbor] = 0;
            queue[end++] = neighbor;
          }
        }
      }
      if (end < 45) continue;
      const region = describe(queue.slice(0, end), pixels, reference);
      if (region.left > 0 && region.right < WIDTH - 1) regions.push(region);
    }
    return regions;
  }

  function describe(points, pixels, reference) {
    const end = points.length;
    let sumX = 0, sumY = 0, xx = 0, yy = 0, xy = 0;
    let red = 0, green = 0, blue = 0, beltGreen = 0;
    let left = WIDTH, right = 0, top = HEIGHT, bottom = 0;
    for (const pixel of points) {
      const x = pixel % WIDTH;
      const y = Math.floor(pixel / WIDTH);
      sumX += x;
      sumY += y;
      xx += x * x;
      yy += y * y;
      xy += x * y;
      const offset = pixel * 4;
      red += pixels[offset];
      green += pixels[offset + 1];
      blue += pixels[offset + 2];
      beltGreen += reference[offset + 1] - 5;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    const x = sumX / end;
    const y = sumY / end;
    const varX = xx / end - x * x;
    const varY = yy / end - y * y;
    const covariance = xy / end - x * y;
    const spread = Math.hypot(varX - varY, 2 * covariance);
    const ratio = Math.sqrt((varX + varY + spread) / Math.max(0.1, varX + varY - spread));
    const tone = (red - blue) / (red + green + blue);
    const brightness = green / beltGreen;
    const compactness = end / Math.sqrt(Math.max(0.1, varX * varY - covariance * covariance));
    const angle = 0.5 * Math.atan2(2 * covariance, varX - varY);
    const length = Math.sqrt(6 * (varX + varY + spread));
    return { x, y, left, right, top, bottom, ratio, tone, brightness, compactness, angle, length, points };
  }

  function train() {
    const rng = random(14291);
    const samples = LABELS.map(() => []);
    for (let index = 0; index < 320; index++) {
      const kind = index % LABELS.length;
      const light = 0.73 + rng() * 0.49;
      const reference = background(light);
      const pixels = reference.slice();
      paint(pixels, {
        x: 120 + rng(), y: 48 + rng(), kind, angle: -0.75 + 1.5 * rng(),
        size: 0.80 + 0.42 * rng(), finish: Math.floor(rng() * finishes.length)
      }, light);
      const [region] = blobs(pixels, reference);
      if (region) samples[kind].push(region);
    }
    return samples.map((group) => ({
      ratio: group.reduce((sum, sample) => sum + sample.ratio, 0) / group.length,
      tone: group.reduce((sum, sample) => sum + sample.tone, 0) / group.length,
      brightness: group.reduce((sum, sample) => sum + sample.brightness, 0) / group.length,
      compactness: group.reduce((sum, sample) => sum + sample.compactness, 0) / group.length,
      minArea: Math.min(...group.map((sample) => sample.points.length)),
      maxArea: Math.max(...group.map((sample) => sample.points.length)),
      maxLength: Math.max(...group.map((sample) => sample.length))
    }));
  }

  const centroids = train();

  function classify(region) {
    const matches = centroids.map((center, kind) => ({
      kind,
      distance: Math.hypot(center.ratio - region.ratio, 3 * (center.tone - region.tone),
        0.60 * (center.brightness - region.brightness),
        0.35 * (center.compactness - region.compactness))
    })).sort((a, b) => a.distance - b.distance);
    region.kind = matches[0].kind;
    region.error = matches[0].distance;
    region.confidence = Math.min(0.99, 0.5 + (matches[1].distance - matches[0].distance) / 2);
    return region;
  }

  function plausible(region, kind = region.kind) {
    const shape = centroids[kind];
    return region.points.length >= 0.62 * shape.minArea &&
      region.points.length <= 1.16 * shape.maxArea && region.length <= 1.13 * shape.maxLength;
  }

  function splitAroundTracks(region, seeds, pixels, reference) {
    const groups = seeds.map(() => []);
    for (const pixel of region.points) {
      const x = pixel % WIDTH;
      const y = Math.floor(pixel / WIDTH);
      let closest = 0;
      let distance = Infinity;
      for (let i = 0; i < seeds.length; i++) {
        const error = (seeds[i].x - x) ** 2 + (seeds[i].y - y) ** 2;
        if (error < distance) {
          closest = i;
          distance = error;
        }
      }
      groups[closest].push(pixel);
    }
    if (groups.some((group) => group.length < 45)) return [];
    const parts = groups.map((group, i) => {
      const { track } = seeds[i];
      const part = classify(describe(group, pixels, reference));
      return { ...part, trackId: track.id, split: "Track split" };
    });
    const reasonable = parts.every((part, i) => plausible(part, seeds[i].track.kind) &&
      Math.hypot(part.x - seeds[i].x, part.y - seeds[i].y) <= 5);
    return reasonable ? parts : [];
  }

  function splitAtSeam(region, pixels, reference, seed) {
    let best;
    let bestScore = Infinity;
    const soundWhole = plausible(region) && (!seed || region.points.length < 1.55 * seed.track.area);
    for (const angle of [0, Math.PI / 2, region.angle]) {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const bins = new Map();
      const projected = region.points.map((pixel) => {
        const position = Math.round(((pixel % WIDTH) - region.x) * cos +
          (Math.floor(pixel / WIDTH) - region.y) * sin);
        const bin = bins.get(position) ?? { count: 0, r: 0, g: 0, b: 0 };
        bin.count++;
        bin.r += pixels[pixel * 4];
        bin.g += pixels[pixel * 4 + 1];
        bin.b += pixels[pixel * 4 + 2];
        bins.set(position, bin);
        return position;
      });
      for (const [cut, before] of bins) {
        const after = bins.get(cut + 1);
        const left = bins.get(cut - 3);
        const right = bins.get(cut + 4);
        if (!after || !left || !right) continue;
        const neck = Math.max(before.count, after.count) / Math.min(left.count, right.count);
        const contrast = Math.hypot(before.r / before.count - after.r / after.count,
          before.g / before.count - after.g / after.count, before.b / before.count - after.b / after.count);
        if (neck > 0.72 && contrast < 30 && (soundWhole || !seed)) continue;
        const groups = [[], []];
        region.points.forEach((pixel, i) => groups[Number(projected[i] > cut)].push(pixel));
        if (groups.some((group) => group.length < 75)) continue;
        const parts = groups.map((group) => classify(describe(group, pixels, reference)));
        if (parts.some((part) => !plausible(part) || part.confidence < 0.60 || part.error > 0.62)) continue;
        if (Math.hypot(parts[0].x - parts[1].x, parts[0].y - parts[1].y) < 10) continue;
        let score = (parts[0].error + parts[1].error) / 2;
        if (seed) {
          const anchored = parts.find((part) => part.kind === seed.track.kind &&
            Math.hypot(part.x - seed.x, part.y - seed.y) <= 3.5 &&
            part.points.length >= 0.76 * seed.track.area && part.points.length <= 1.24 * seed.track.area);
          if (!anchored) continue;
          score += Math.hypot(anchored.x - seed.x, anchored.y - seed.y) / 15;
        }
        if ((!soundWhole || score + 0.14 < region.error) && score < bestScore) {
          best = parts;
          bestScore = score;
        }
      }
    }
    return best?.map((part) => ({ ...part, split: "Shape split" }));
  }

  const SENSOR_X = 89;

  // A virtual strip of inductive coils. Only the simulator accesses the materials.
  function readMetalStrip(items, time) {
    const coils = Array.from({ length: 12 }, (_, lane) =>
      0.045 + 0.035 * Math.sin(87 * time + lane * 19));
    for (const item of items) {
      const dx = (item.x - SENSOR_X) / 5;
      if (Math.abs(dx) > 3) continue;
      for (let lane = 0; lane < coils.length; lane++) {
        const dy = (item.y - (lane * 8 + 4)) / 6;
        coils[lane] += item.sprite.inductance * Math.exp(-0.5 * (dx * dx + dy * dy));
      }
    }
    return coils.map((value) => Math.min(1, value));
  }

  function fuse(track, detection, coils) {
    const scores = detection.scores.map((value, i) =>
      track.scores ? 0.8 * track.scores[i] + 0.2 * value : value);
    detection.scores = scores;
    if (coils && Math.abs(detection.x - SENSOR_X) < 4) {
      const reading = coils[Math.floor(detection.y / 8)];
      track.metal = Math.max(track.metal || 0, reading);
    }
    const combined = scores.slice();
    if (track.metal !== undefined) {
      // Only cans have strong inductive responses in the seven-class simulation.
      if (track.metal > 0.55) {
        for (let i = 0; i < combined.length; i++) combined[i] *= 0.15;
        combined[1] += 0.85 * track.metal;
      } else if (track.metal < 0.35 && detection.x > SENSOR_X + 4) {
        combined[1] *= 0.15;
      }
    }
    detection.confidence = Math.max(...combined);
    detection.kind = combined.indexOf(detection.confidence);
  }

  class Camera {
    constructor(light, splitTouching) {
      this.reference = background(light);
      this.splitTouching = splitTouching;
      this.tracks = [];
      this.nextId = 1;
    }

    separate(region, pixels, now) {
      if (!this.splitTouching) return [region];
      const seeds = this.tracks.filter((track) => track.hits >= 4 && now - track.seen < 0.24)
        .map((track) => ({ track, x: track.x + track.vx * (now - track.seen), y: track.y }))
        .filter(({ track, x, y }) => {
          if (x < region.left || x > region.right || y < region.top || y > region.bottom) return false;
          // A foam insert has a hole at its center, so its support pixels can be farther from the seed.
          const supportRadius = track.kind === 3 ? 6 : 3;
          return region.points.some((pixel) => Math.hypot(x - pixel % WIDTH, y - Math.floor(pixel / WIDTH)) <= supportRadius);
        });
      if (seeds.length > 1) return splitAroundTracks(region, seeds, pixels, this.reference);
      const [seed] = seeds;
      const grew = seed && region.points.length >= 1.55 * seed.track.area;
      if (region.points.length >= 150 && (grew || !plausible(region) || region.error > 0.60)) {
        const split = splitAtSeam(region, pixels, this.reference, seed);
        if (split) return split;
        if (!plausible(region)) return [];
      }
      return [region];
    }

    observe(pixels, now, photoDetections, coils) {
      const used = new Set();
      this.ambiguous = [];
      this.tracks = this.tracks.filter((track) => track.state !== "picked" && now - track.seen < 0.24);
      const detections = photoDetections ?? blobs(pixels, this.reference)
        .flatMap((region) => {
          const parts = this.separate(classify(region), pixels, now);
          if (!parts.length) this.ambiguous.push(region);
          return parts;
        })
        .sort((a, b) => Number(Boolean(b.trackId)) - Number(Boolean(a.trackId)));
      for (const detection of detections) {
        let nearest = this.tracks.find((track) => track.id === detection.trackId && !used.has(track.id));
        let distance = 10;
        if (!nearest) {
          for (const track of this.tracks) {
            if (used.has(track.id)) continue;
            const lastX = track.measuredX ?? track.x;
            const error = Math.hypot(detection.x - lastX - track.vx * (now - track.seen), detection.y - track.y);
            if (error < distance) {
              distance = error;
              nearest = track;
            }
          }
        }
        if (!nearest) {
          nearest = { id: this.nextId++, vx: 0, seen: now, x: detection.x, hits: 0, state: "tracking" };
          this.tracks.push(nearest);
        }
        if (nearest.hits) {
          const measured = (detection.x - (nearest.measuredX ?? nearest.x)) / (now - nearest.seen);
          nearest.vx = nearest.hits === 1 ? measured : 0.72 * nearest.vx + 0.28 * measured;
        }
        if (detection.scores) {
          nearest.measuredX = detection.x;
          fuse(nearest, detection, coils);
          if (nearest.hits > 0) nearest.vx = Math.max(20, Math.min(65, nearest.vx));
        }
        if (nearest.state !== "tracking" || (detection.trackId && nearest.confidence >= 0.62)) {
          detection.kind = nearest.kind;
          detection.confidence = nearest.confidence;
        }
        const { points, ...appearance } = detection;
        Object.assign(nearest, appearance, { area: points?.length, split: detection.split, seen: now, hits: nearest.hits + 1 });
        used.add(nearest.id);
      }
      return this.tracks.filter((track) => used.has(track.id));
    }
  }

  class Controller {
    constructor(emit) {
      this.emit = emit;
      this.job = null;
    }

    update(tracks, now) {
      if (this.job && now >= this.job.started + PICK_TIME && !this.job.attempted) {
        this.job.attempted = true;
        this.emit("attempt", this.job);
      }
      if (this.job && now >= this.job.started + CYCLE_TIME) {
        this.emit("drop", this.job);
        this.job = null;
      }
      const candidates = tracks.filter((track) => track.state === "tracking" && track.hits >= 4 && track.vx > 5)
        .sort((a, b) => (ZONE[1] - a.x) / a.vx - (ZONE[1] - b.x) / b.vx);
      for (const track of candidates) {
        const bin = ITEMS[track.kind].bin;
        if (track.scores && track.x < SENSOR_X + 6) continue;
        if (bin === null && track.confidence >= 0.62) {
          track.state = "bypass";
          this.emit("bypass", { track });
          continue;
        }
        const predicted = track.x + track.vx * PICK_TIME;
        if (predicted < ZONE[0] + 3) continue;
        if (predicted > ZONE[1] - 3) {
          track.state = "skipped";
          const reason = track.blocked ? "Pickup window expired while gripper was busy" :
            track.confidence < 0.62 ? "Low classification confidence" : "No reachable intercept before the deadline";
          this.emit("skip", { track, reason });
          continue;
        }
        if (track.confidence < 0.62) continue;
        if (this.job) {
          track.blocked = true;
          continue;
        }
        track.state = "scheduled";
        this.job = { track, kind: track.kind, bin, started: now, x: predicted, y: track.y, attempted: false };
        this.emit("schedule", this.job);
      }
    }
  }

  class Simulation {
    constructor({ scenario = "standard", speed = 42, seed = 92, light = 1, splitTouching = true, photoBelt = null, sensor = true } = {}) {
      this.speed = speed;
      this.photoBelt = photoBelt;
      this.sensor = sensor;
      this.spriteCounts = ITEMS.map(() => 0);
      this.frameNumber = 0;
      this.scenario = SCENARIOS[scenario];
      if (photoBelt && scenario === "unseen") {
        this.spriteCounts[1] = 4;
        this.scenario = [[0, 1, 33], [0.7, 5, 61], [1.4, 1, 61], [2.8, 1, 33], [3.5, 6, 62], [4.2, 1, 62]];
      }
      if (photoBelt && scenario === "waste") {
        this.scenario = this.scenario.map((entry, index) => {
          const replacements = { 1: 5, 7: 6, 10: 4 };
          return [entry[0], replacements[index] ?? entry[1], entry[2]];
        });
        this.scenario.push([7.24, 2, 62]);
      }
      this.light = light;
      this.rng = random(seed);
      this.camera = new Camera(light, splitTouching);
      this.pixels = this.camera.reference.slice();
      this.controller = new Controller((type, data) => this.record(type, data));
      this.time = 0;
      this.index = 0;
      this.items = [];
      this.events = [];
      this.visible = [];
      this.metrics = { seen: 0, sorted: 0, bypassed: 0, wrong: 0, missed: 0, bins: [0, 0] };
      this.done = false;
      if (!photoBelt) this.tick();
    }

    record(type, data) {
      const id = data.track.id;
      const kind = data.kind ?? data.track.kind;
      const label = photoLabels[kind];
      let message;
      if (type === "schedule") message = label + " #" + id + " Β· intercept scheduled" +
        (data.track.split ? " after separating a merged region" : "");
      if (type === "skip") message = label + " #" + id + " Β· " + data.reason;
      if (type === "bypass") message = label + " #" + id + " Β· left on belt by sorting policy";
      if (type === "attempt") {
        const target = this.items.find((item) => item.x >= ZONE[0] && item.x <= ZONE[1] &&
          Math.hypot(item.x - data.x, item.y - data.y) <= 7);
        if (target) {
          data.item = target;
          data.track.state = "picked";
          this.items = this.items.filter((item) => item !== target);
          message = label + " #" + id + " Β· picked";
        } else {
          message = label + " #" + id + " Β· gripper closed without an item";
        }
      }
      if (type === "drop" && data.item) {
        this.metrics.bins[data.bin]++;
        const actualBin = ITEMS[data.item.kind].bin;
        const correct = data.bin === actualBin;
        this.metrics[correct ? "sorted" : "wrong"]++;
        message = label + " #" + id + (correct ? " Β· sorted into " + label.toLowerCase() + " bin" :
          actualBin === null ? " Β· residual waste entered a recycling bin" : " Β· wrong bin");
        if (!correct) type = "wrong-drop";
      }
      if (message) this.events.unshift({ time: this.time, type, message });
    }

    tick() {
      if (this.done) return;
      this.time += DT;
      for (const item of this.items) {
        item.x += this.speed * DT;
        if (item.targetY !== undefined) {
          const change = item.targetY - item.y;
          item.y += Math.sign(change) * Math.min(Math.abs(change), 8 * DT);
        }
      }
      while (this.scenario[this.index] && this.time >= this.scenario[this.index][0]) {
        const [, kind, y, appearance] = this.scenario[this.index++];
        this.items.push({ x: 22, y, kind, angle: -0.62 + this.rng() * 1.24,
          size: 0.83 + this.rng() * 0.36, finish: Math.floor(this.rng() * finishes.length), passed: false,
          ...appearance });
        if (this.photoBelt) {
          const options = this.photoBelt.sprites[kind];
          this.items.at(-1).sprite = options[this.spriteCounts[kind]++ % options.length];
        }
        this.metrics.seen++;
      }
      if (this.photoBelt) {
        this.coils = this.sensor ? readMetalStrip(this.items, this.time) : null;
        if (this.frameNumber++ % 3 === 0) {
          return this.photoBelt.capture(this.items).then((detections) => this.finishTick(detections));
        }
        // Move the existing boxes between neural frames without inventing new hits.
        this.photoBelt.render(this.items);
        this.visible = this.visible.filter((track) => track.state !== "picked");
        for (const track of this.visible) {
          const delta = track.vx * DT;
          track.x += delta;
          track.left += delta;
          track.right += delta;
        }
        this.updateController();
        return;
      }
      this.pixels.set(this.camera.reference);
      for (const item of this.items) paint(this.pixels, item, this.light);
      this.finishTick();
    }

    finishTick(detections) {
      this.visible = this.camera.observe(this.pixels, this.time, detections, this.coils);
      this.updateController();
    }

    updateController() {
      this.controller.update(this.visible, this.time);
      for (const item of this.items) {
        if (item.x > ZONE[1] + 8 && !item.passed) {
          item.passed = true;
          this.metrics[ITEMS[item.kind].bin === null ? "bypassed" : "missed"]++;
        }
      }
      this.items = this.items.filter((item) => item.x < WIDTH + 15);
      this.done = this.index === this.scenario.length && this.items.length === 0 && !this.controller.job;
    }
  }

  const api = { SENSOR_X, WIDTH, HEIGHT, ZONE, DT, PICK_TIME, CYCLE_TIME, LABELS, photoLabels, SCENARIOS, Simulation, trainingFrame };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Sorter = api;
})(globalThis);
