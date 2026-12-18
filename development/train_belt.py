"""Train a single-scale YOLO detector on randomized scenes from the belt library."""
import base64
import io
import json
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance
import torch
from torch import nn
from torch.nn import functional as F
from ultralytics import YOLO

torch.set_num_threads(4)
torch.manual_seed(42)
root = Path(__file__).resolve().parents[1] / "assets"
rng = random.Random(490)
assets = {}
for filename in ["cutouts.js", "belt-extras.js"]:
    for entry in json.loads((root / filename).read_text().split("=", 1)[1].strip().rstrip(";")):
        raw = base64.b64decode(entry["src"].split(",")[1])
        assets[entry["kind"], entry["id"]] = Image.open(io.BytesIO(raw)).convert("RGBA")
poses = json.loads((root / "poses.js").read_text().split("=", 1)[1].strip().rstrip(";"))


def scene():
    level = rng.randint(43, 58)
    belt = Image.new("RGB", (320, 128), (level, level+6, level+8))
    target = torch.zeros(16, 40, 5)
    occupied = []
    for _ in range(rng.randint(3, 8)):
        kind = rng.randrange(7)
        key, size, angle = rng.choice(poses[kind])
        source = assets[kind, key]
        scale = size * rng.uniform(.93, 1.07) / (3 * max(source.size))
        patch = source.resize(tuple(round(x * scale) for x in source.size), Image.Resampling.LANCZOS)
        patch = patch.rotate(-angle + rng.uniform(-5, 5), expand=True, resample=Image.Resampling.BICUBIC)
        patch = patch.crop(patch.getbbox())
        patch = ImageEnhance.Brightness(patch).enhance(rng.uniform(.85, 1.15))
        w, h = patch.size
        for attempt in range(25):
            x, y = rng.randrange(18, 302), rng.randrange(32, 96)
            if all((x-u)**2 + (y-v)**2 >= 26**2 for u, v in occupied):
                break
        else:
            continue
        occupied.append((x, y))
        belt.paste(patch, (x-w//2, y-h//2), patch)
        target[y//8, x//8] = torch.tensor([kind+1, x/8%1, y/8%1, w/40, h/40])
    return torch.from_numpy(np.array(belt)).permute(2, 0, 1).float()/255, target


class BeltYOLO(nn.Module):
    def __init__(self):
        super().__init__()
        self.backbone = YOLO("yolo11n.pt").model.model[:5].eval().requires_grad_(False)
        self.head = nn.Sequential(nn.Conv2d(128, 48, 1), nn.BatchNorm2d(48), nn.SiLU(),
                                  nn.Conv2d(48, 48, 3, padding=1), nn.BatchNorm2d(48), nn.SiLU(),
                                  nn.Conv2d(48, 12, 1))

    def forward(self, image):
        return self.head(self.backbone(image))


model = BeltYOLO()
with torch.no_grad():
    batches = []
    targets = []
    for i in range(44):
        images, labels = zip(*(scene() for _ in range(16)))
        batches.append(model.backbone(torch.stack(images)))
        targets.extend(labels)
    x = torch.cat(batches)
    y = torch.stack(targets)
print("Cached", x.shape, flush=True)
optimizer = torch.optim.AdamW(model.head.parameters(), lr=.004)
weights = torch.tensor([.035]+[1.]*7)
for epoch in range(22):
    model.head.train()
    if epoch == 16:
        optimizer.param_groups[0]["lr"] = .001
    for ids in torch.randperm(640).split(32):
        logits = model.head(x[ids]).permute(0,2,3,1)
        truth = y[ids]
        mask = truth[...,0] > 0
        classification = F.cross_entropy(logits[...,:8].reshape(-1,8), truth[...,0].flatten().long(), weight=weights)
        regression = F.smooth_l1_loss(logits[mask][:,8:], truth[mask][:,1:], beta=.2)
        loss = classification + 4 * regression
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
    model.head.eval()
    with torch.no_grad():
        pred = model.head(x[640:]).permute(0,2,3,1)
        classes = pred[...,:8].argmax(-1)
        real = y[640:,...,0]
        print(epoch, "correct cells", int(((classes == real) & (real > 0)).sum()), "of", int((real > 0).sum()), flush=True)
model.eval()
torch.onnx.export(model, torch.zeros(1,3,128,320), "belt.onnx", opset_version=17, dynamo=False,
                  input_names=["image"], output_names=["grid"])
encoded = base64.b64encode(Path("belt.onnx").read_bytes()).decode()
(root/"belt-model.js").write_text('window.beltModel = "' + encoded + '";')
