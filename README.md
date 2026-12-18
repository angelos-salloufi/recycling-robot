# Conveyor Sort Lab

I built this simulator to explore a problem in recycling robotics. If a camera spots a can on a moving belt, can the gripper reach it in time? And if the camera mistakes the can for something else, can a metal sensor help?

The demo runs offline. Extract the ZIP, open **index.html** in Chrome or Edge and click **Run simulation**. The gripper sorts bottles and cans into separate bins. Cups, wrappers, cartons, trays and foam continue down the belt.

## Try the same run twice

Select **Unseen cans**. Turn off **Simulated inductive sensor** and run the simulation. Then turn it back on and run again. Both runs use the same four can photos, all excluded from training the belt detector. Watch the reading above the sensor strip as each item crosses it.

Here’s what I saw in Chrome. Each number counts correctly sorted items out of the bottles and cans on the belt.

| Scenario | Camera only | Camera and sensor |
| --- | ---: | ---: |
| Unseen cans | 1 of 4 | 3 of 4 |
| Mixed waste | 6 of 8 | 6 of 8 |
| Touching items | 3 of 3 | 3 of 3 |
| Crowded feed | 4 of 8 | 4 of 8 |

The extra signal helped with unfamiliar cans. In the crowded run, the gripper was often still busy when the next item went past. It takes 300 ms to reach an item and 1.12 seconds to complete a pick. When two items compete for the same slot, the controller gives priority to the one about to leave the pickup zone.

These are four repeatable examples on a simulated line. The photos are real. The belt, gripper and sensor readings are simulated.

## How it works

The camera sees a 960 × 384 image. Every third simulation tick, the browser resizes it to 320 × 128 and runs a detector built from the first five blocks of YOLO11n and a custom detection head. The tracker estimates each item’s speed from successive detections and predicts where it will be when the gripper arrives.

The sensor strip has 12 virtual coils. Each item has an assumed material response. Its distance from each coil and a small amount of noise affect the reading. The percentage above the strip shows the strongest signal. Only cans produce a strong response in this demo, so the controller gives more weight to the can class when a track crosses the strip with a strong reading. The sensor can help classify an existing track. It can’t recover an object the camera never found.

## Other tools

**Dataset studio** creates labeled conveyor scenes from 47 photo cutouts or procedural shapes. Try **Overlapping** and turn the boxes on and off. The generator uses the visible pixels of each object to calculate its box. The ZIP contains images, YOLO labels and an 80/10/10 train, validation and test split. Each source photo stays in one split. This four-class export is separate from the seven-class belt training data.

**Photo detection** runs a separate bottle and can detector on a sample photo or a local image. It uses YOLOv10n proposals and a classifier trained on 272 TACO photos. At the default 45% score cutoff, it found 14 of 57 labeled objects across 38 test photos, with 20 false positives. I used the test set during development, so these results are exploratory.

## Code and training

- `app/` contains the browser code. Start with `inference.js` for detection and `sorter.js` for tracking, sensor fusion and scheduling.
- `assets/` contains the images, object poses and bundled models. `vendor/` contains ONNX Runtime Web, JSZip and their licenses.
- `development/` contains the training scripts and a regression test for the original procedural simulator. Run that test with `node development/evaluate.js`.

To retrain the belt detector, use a copy of the project. Install Python 3.11, PyTorch, Ultralytics, NumPy, Pillow and ONNX. Put [yolo11n.pt](https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt) in the project root and run `python development/train_belt.py` there. The script generates 640 training scenes and 64 validation scenes, trains the head for 22 epochs and replaces `assets/belt-model.js`. Validation reuses the same cutouts in new arrangements.

For the photo detector, install SciPy and ONNX Runtime as well. Place the [YOLOv10n model](https://huggingface.co/onnx-community/yolov10n/resolve/main/onnx/model.onnx) in the root as `base.onnx`. Run `python development/prepare_photos.py` with curl and an internet connection, then `python development/train_detector.py`. This produces `detector.onnx`. The browser loads the previously bundled copy from `assets/weights.js`.

## Credits

The photos and annotations come from [TACO, Trash Annotations in Context](https://github.com/pedropro/TACO) by Pedro Proença and Pedro Simões. The [sample photo](https://img.tacodataset.org/thumb/33978955328_640.jpg) is TACO image 1164. The project uses [Ultralytics YOLO11n](https://github.com/ultralytics/ultralytics) and [YOLOv10n](https://huggingface.co/onnx-community/yolov10n) under [AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html).
