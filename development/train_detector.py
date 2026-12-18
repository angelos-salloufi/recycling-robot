"""Fit a bottle/can softmax head on frozen YOLOv10n proposals."""
from pathlib import Path
import numpy as np
import onnx
import onnxruntime as ort
from onnx import helper, numpy_helper
from PIL import Image, ImageOps
from scipy.optimize import minimize
from scipy.special import softmax

root = Path("photos")
model = onnx.load("base.onnx")
graph = model.graph
del graph.node[next(i for i, node in enumerate(graph.node) if node.name == "/model.23/Sigmoid"):]
del graph.output[:]
boxes_name = "/model.23/Mul_output_0"
features_name = "/model.23/Split_output_1"
for name, channels in [(boxes_name, 4), (features_name, 80)]:
    graph.output.append(helper.make_tensor_value_info(name, onnx.TensorProto.FLOAT, [1, channels, 8400]))
options = ort.SessionOptions()
options.intra_op_num_threads = 3
options.log_severity_level = 3
session = ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])


def iou(boxes, target):
    corner = np.maximum(0, np.minimum(boxes[:, 2:], target[2:]) - np.maximum(boxes[:, :2], target[:2]))
    intersection = corner.prod(axis=1)
    area = (boxes[:, 2:] - boxes[:, :2]).prod(axis=1) + (target[2:] - target[:2]).prod()
    return intersection / np.maximum(1, area - intersection)


def extract(path):
    photo = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    photo.thumbnail((640, 640))
    w, h = photo.size
    left, top = (640 - w) // 2, (640 - h) // 2
    square = Image.new("RGB", (640, 640), (114, 114, 114))
    square.paste(photo, (left, top))
    tensor = np.asarray(square, dtype=np.float32).transpose(2, 0, 1)[None] / 255
    boxes, features = session.run(None, {"images": tensor})
    indices = features[0].max(axis=0).argsort()[-200:]
    proposals = boxes[0].T[indices]
    vectors = features[0].T[indices]
    targets = []
    labels = root / "labels" / path.parent.name / (path.stem + ".txt")
    for row in labels.read_text().splitlines():
        kind, x, y, width, height = map(float, row.split())
        targets.append([left + (x-width/2)*w, top + (y-height/2)*h,
                        left + (x+width/2)*w, top + (y+height/2)*h, int(kind)])
    return proposals, vectors, np.array(targets)


def dataset(split):
    cases = []
    for path in sorted((root / "images" / split).glob("*.jpg")):
        cache = Path("features") / (path.stem + ".npz")
        if not cache.exists():
            np.savez(cache, *extract(path))
        with np.load(cache) as data:
            cases.append((path.stem, *[data[key] for key in data.files]))
    print(split, len(cases), flush=True)
    return cases


Path("features").mkdir(exist_ok=True)
train = dataset("train")
validation = dataset("val")
test = dataset("test")
inputs, labels = [], []
for _, proposals, vectors, targets in train:
    overlaps = np.stack([iou(proposals, target[:4]) for target in targets])
    best = overlaps.max(axis=0)
    keep = (best < 0.3) | (best >= 0.5)
    labels.extend(np.where(best >= 0.5, targets[overlaps.argmax(axis=0), 4], 2)[keep].astype(int))
    inputs.extend(vectors[keep])
features = np.asarray(inputs, dtype=np.float64)
mean, std = features.mean(axis=0), features.std(axis=0).clip(0.1)
x = np.column_stack(((features - mean) / std, np.ones(len(labels))))
y = np.eye(3)[labels]


def objective(params):
    matrix = params.reshape(-1, 3)
    probabilities = softmax(x @ matrix, axis=1)
    loss = -np.sum(y * np.log(probabilities.clip(1e-12)))
    gradient = x.T @ (probabilities - y)
    return loss + 50 * np.sum(params**2), gradient.ravel() + 100 * params


solution = minimize(objective, np.zeros(243), jac=True, method="L-BFGS-B", options={"maxiter": 80})
matrix = solution.x.reshape(-1, 3)
kernel = matrix[:-1] / std[:, None]
bias = matrix[-1] - mean @ kernel


def evaluate(cases, threshold):
    true = false = missed = 0
    examples = []
    for key, boxes, vectors, targets in cases:
        probabilities = softmax(vectors @ kernel + bias, axis=1)[:, :2]
        scores = probabilities.max(axis=1)
        used, chosen = set(), []
        for i in scores.argsort()[::-1]:
            if scores[i] < threshold:
                break
            if chosen and iou(boxes[chosen], boxes[i]).max() > 0.45:
                continue
            chosen.append(i)
            overlap = iou(targets[:, :4], boxes[i])
            match = next((j for j in overlap.argsort()[::-1] if j not in used and overlap[j] >= 0.5
                          and targets[j, 4] == probabilities[i].argmax()), None)
            if match is not None:
                used.add(match)
                true += 1
                examples.append((round(scores[i], 3), key, int(targets[match, 4])))
            else:
                false += 1
        missed += len(targets) - len(used)
    return 2 * true / max(1, 2 * true + false + missed), threshold, true, false, missed, sorted(examples, reverse=True)


best = max(evaluate(validation, t / 100) for t in range(5, 95, 5))
print("validation", best[:5])
print("test", evaluate(test, best[1]))
del graph.output[:]
for name, value in [("kernel", kernel.T[:, :, None]), ("bias", bias)]:
    graph.initializer.append(numpy_helper.from_array(value.astype("float32"), name))
graph.node.extend([
    helper.make_node("Conv", [features_name, "kernel", "bias"], ["scores"], kernel_shape=[1]),
    helper.make_node("Softmax", ["scores"], ["probabilities"], axis=1),
    helper.make_node("ReduceMax", [features_name], ["ranking"], axes=[1], keepdims=1),
    helper.make_node("Concat", [boxes_name, "probabilities", "ranking"], ["detections"], axis=1)
])
graph.output.append(helper.make_tensor_value_info("detections", onnx.TensorProto.FLOAT, [1, 8, 8400]))
helper.set_model_props(model, {"description": "YOLOv10n with TACO bottle/can head", "license": "AGPL-3.0"})
onnx.checker.check_model(model)
onnx.save(model, "detector.onnx")
