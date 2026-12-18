"""Convert TACO's COCO annotations into a reproducible two-class YOLO dataset."""
import json
import random
import subprocess
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

root = Path("photos").resolve()
root.mkdir(exist_ok=True)
metadata = Path("taco.json")
if not metadata.exists():
    subprocess.run(["curl", "-fsSL", "https://raw.githubusercontent.com/pedropro/TACO/master/data/annotations.json", "-o", metadata], check=True)
data = json.loads(metadata.read_text(encoding="utf-8"))
classes = {4: 0, 5: 0, 6: 0, 10: 1, 12: 1}
labels = defaultdict(list)
for annotation in data["annotations"]:
    if annotation["category_id"] in classes:
        labels[annotation["image_id"]].append(annotation)

images = [image for image in data["images"] if image["id"] in labels]
random.Random(403).shuffle(images)
for split in ["train", "val", "test"]:
    for folder in ["images", "labels"]:
        (root / folder / split).mkdir(parents=True, exist_ok=True)


def convert(entry):
    index, image = entry
    split = "test" if index % 10 == 0 else "val" if index % 10 == 1 else "train"
    key = str(image["id"])
    path = root / "images" / split / (key + ".jpg")
    url = image["flickr_640_url"]
    if not url or not url.startswith("https://img.tacodataset.org/thumb/"):
        return None
    try:
        if not path.exists():
            subprocess.run(["curl", "-fsSL", "--max-time", "25", "-o", path, url], check=True)
        with Image.open(path) as photo:
            photo.verify()
        width, height = image["width"], image["height"]
        rows = []
        for box in labels[image["id"]]:
            x, y, w, h = box["bbox"]
            values = [(x + w / 2) / width, (y + h / 2) / height, w / width, h / height]
            rows.append(str(classes[box["category_id"]]) + " " + " ".join(f"{v:.7f}" for v in values))
        (root / "labels" / split / (key + ".txt")).write_text("\n".join(rows))
        return f"{split},{key},{url}"
    except (OSError, subprocess.CalledProcessError) as error:
        path.unlink(missing_ok=True)
        print(key, error, flush=True)


with ThreadPoolExecutor(max_workers=8) as pool:
    sources = [line for line in pool.map(convert, enumerate(images)) if line]
(root / "sources.csv").write_text("split,id,url\n" + "\n".join(sources))
(root / "data.yaml").write_text(f"path: {root.as_posix()}\ntrain: images/train\nval: images/val\ntest: images/test\nnames: [Bottle, Can]\n")
print("Downloaded", len(sources), "of", len(images))
