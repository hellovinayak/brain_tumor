# 🧠 NeuroSeg: 3D Brain Tumour Segmentation (Swin UNETR · BraTS 2021)

A full-stack web app that segments brain tumours (gliomas) in multi-sequence MRI. Upload a patient's four MRI scans. A **Swin UNETR** transformer model outlines the tumour in 3D, measures each region, and shows the results in an interactive MRI viewer.

**Stack:** React + TypeScript + Tailwind (frontend) · FastAPI + PyTorch + MONAI (backend) · Swin UNETR (model)

> ⚠️ For research and education only. Not a medical device and not for diagnosis.

![Results](docs/screenshots/03-results.png)

## ✨ Features

- **Easy upload:** drag in the four NIfTI files (FLAIR, T1, T1 contrast, T2). Each sequence is recognised from its file name, and a checklist shows what is missing. A single 4D file (Medical Segmentation Decathlon format) also works.
- **3D AI segmentation:** sliding-window inference with Swin UNETR on GPU (CUDA or Apple Silicon) or CPU, with live progress.
- **Interactive MRI viewer:**
  - Axial, coronal and sagittal views; switch between the four sequences.
  - Scroll or use the arrow keys to move through slices; jump to the slice where the tumour is largest.
  - Colour overlay of the regions, each of which can be hidden, plus an **AI confidence** heat map and an opacity control.
- **Measurements:** volume (cm³) of whole tumour, tumour core, enhancing tumour, necrotic core and edema; share of brain volume; size in mm; side and position in the brain.
- **Export:** download the segmentation as `.nii.gz` with BraTS labels, which opens in 3D Slicer or ITK-SNAP. A print-ready report has views in all three planes.
- **History:** every analysed scan with a thumbnail; scans can be deleted.
- **Dark mode:** a Light / Dark / Match-device switch, remembered on each device. Printed reports always stay light.
- **Installable app (PWA):** install it from the browser to get a home-screen icon and a full-screen window on Android, iPhone, Windows, macOS and Linux, plus fast start-up.
- **Privacy:** files are processed on your own server, and the original uploads are deleted after analysis. Each browser sees only its own scan history.

## 📸 Screenshots

| Upload | Analysis in progress |
|---|---|
| ![Upload](docs/screenshots/01-upload.png) | ![Analysing](docs/screenshots/02-analysing.png) |

| AI confidence (sagittal, T1ce) | Coronal view |
|---|---|
| ![Confidence](docs/screenshots/04-confidence.png) | ![Coronal](docs/screenshots/05-coronal.png) |

| Printable report | History | Mobile |
|---|---|---|
| ![Report](docs/screenshots/08-report.png) | ![History](docs/screenshots/06-history.png) | ![Mobile](docs/screenshots/09-mobile.png) |

*Screenshots use public sample scans from the Medical Segmentation Decathlon (CC BY-SA 4.0).*

## 🏗️ How it works

```
 Browser (React)                        FastAPI backend                         Swin UNETR (MONAI)
 ───────────────                        ───────────────                         ──────────────────
 Upload 4 × .nii.gz  ── POST /api/scans ─▶ validate NIfTI, save, queue job
                                          worker thread:
 Progress bar  ◀── GET /api/scans/{id} ──   load + z-score normalise (brain voxels)
 (polls status)                             sliding-window 128³, 50% overlap  ───▶  4-ch MRI → TC / WT / ET
                                            threshold → BraTS labels 1 / 2 / 4  ◀──  sigmoid probabilities
                                            reorient to RAS, measure volumes
 MRI viewer  ◀── GET …/slice/{plane}/{i}.png  (grey MRI + colour overlay PNGs)
 Download    ◀── GET …/mask.nii.gz           (original space, BraTS labels)
```

**Tumour regions** (BraTS convention):

| Label | Region | Colour |
|---|---|---|
| 1 | Necrotic core (NCR) | 🔴 red |
| 2 | Peritumoral edema (ED) | 🟢 green |
| 4 | Enhancing tumour (ET) | 🟡 yellow |

The model predicts the three overlapping regions used in BraTS: **TC** (tumour core = 1 + 4), **WT** (whole tumour = 1 + 2 + 4) and **ET** (4).

## 📊 Model and results

| Model | Training | Mean Dice (TC / WT / ET) |
|---|---|---|
| Swin UNETR trained from scratch (`notebooks/MLproject_final.ipynb`) | 5 epochs, 30 cases, feature size 24 | **0.10** |
| MONAI pre-trained Swin UNETR (used by the app) | 300 epochs on BraTS 2021 folds 0, 2, 3, 4 | **0.906** (validation, fold 1, reported by MONAI) |
| Fine-tuned (`notebooks/finetune_colab.ipynb`) | Transfer learning on BraTS 2021, measured on unseen fold 1 | *run the notebook and add your result* |

- **From scratch:** the first notebook trains Swin UNETR from scratch. With only 5 epochs on 30 cases it reaches a Dice of 0.10, which is far too little training for a 3D transformer.
- **Pre-trained:** the app therefore uses MONAI's pre-trained weights for the same architecture.
- **Fine-tuning:** the fine-tuning notebook continues training from those weights. It compares the fine-tuned model against the pre-trained baseline on the **same held-out fold**, both with and without test-time augmentation.

## 🚀 Quick start

Requirements: Python 3.10–3.12, Node 18+, about 2 GB of disk space.

```bash
git clone https://github.com/hellovinayak/brain_tumor.git
cd brain_tumor

# 1. Backend
python3 -m venv venv
venv/bin/pip install -r backend/requirements.txt
venv/bin/python scripts/download_weights.py      # pre-trained Swin UNETR (~230 MB)
venv/bin/python scripts/download_sample.py       # 2 public sample MRI cases (optional)
cd backend && ../venv/bin/python -m uvicorn app.main:app --port 8100

# 2. Frontend (new terminal)
cd frontend
npm install
npm run dev                                       # http://127.0.0.1:5180
```

The frontend's dev server forwards `/api` to the backend on port 8100, so both run as one site. To host the API elsewhere, set `VITE_API_URL` when building the frontend and add the site to `ALLOWED_ORIGINS` (see `.env.example`).

**Speed:** about 75 s per scan on an Apple M-series GPU and a few seconds on an NVIDIA GPU; on CPU it takes several minutes.

### Using your own trained model

```bash
MODEL_PATH=models/finetuned/model.pt FEATURE_SIZE=48 MODEL_NAME="Swin UNETR · fine-tuned" \
  ../venv/bin/python -m uvicorn app.main:app --port 8100
```

Use `FEATURE_SIZE=24` for checkpoints from `MLproject_final.ipynb`.

## 📱 Install it like an app

Once the app is served over **HTTPS** (any host below), open it in a browser:

| Device | How |
|---|---|
| Android (Chrome) | Tap **Install app** in the header, or ⋮ → *Install app* |
| iPhone / iPad (Safari) | Tap **Install app** for the steps: Share → *Add to Home Screen* |
| Windows / macOS / Linux (Chrome, Edge) | Click **Install app**, or the install icon in the address bar |

On `localhost` you can install it without HTTPS.

## ☁️ Run it anywhere (deploy)

After `npm run build`, the backend also serves the frontend. One address and one port then run everything, and the `Dockerfile` packages it all: the frontend, the API, the model weights and a sample case.

```bash
docker build -t neuroseg .
docker run -p 7860:7860 neuroseg        # http://localhost:7860
```

**Free hosting on Hugging Face Spaces:**
1. Create a new Space and choose **Docker**.
2. Push this repository to it. The Space's README needs `sdk: docker` and `app_port: 7860` in its header.
3. You get an HTTPS link that works on any device and can be installed as an app.

The free CPU tier takes a few minutes per scan, and a GPU Space is much faster. Uploaded scans are temporary there (`DATA_DIR=/tmp/neuroseg`).

Settings for public hosting: `MAX_QUEUE` (default 5 in Docker) limits how many scans can wait at once.

## 🔌 API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Model status, device, validation Dice |
| POST | `/api/scans` | Upload `flair`, `t1ce`, `t1`, `t2` (or one 4D `stack`) and an optional `label` |
| POST | `/api/scans/sample` | Analyse the bundled sample case |
| GET | `/api/scans` | List scans |
| GET | `/api/scans/{id}` | Status, progress and measurements |
| GET | `/api/scans/{id}/slice/{plane}/{index}.png?layer=flair\|t1ce\|t1\|t2\|seg\|prob` | Rendered slice |
| GET | `/api/scans/{id}/mask.nii.gz` | Segmentation download |
| DELETE | `/api/scans/{id}` | Delete a scan and its results |

Interactive docs: http://127.0.0.1:8100/docs

## 🗂️ Project structure

```
backend/
  app/
    main.py        API routes, upload validation
    inference.py   Swin UNETR loading, preprocessing, sliding-window inference
    analysis.py    volumes, location, RAS reorientation, slice rendering
    scans.py       scan storage + background worker
    config.py      settings (env variables)
  tests/           API tests (stand-in model, run in ~2 s)
frontend/src/
  pages/           New scan, Scan results, History, How it works
  components/      Viewer (MRI slice viewer), Layout
  lib/             API client, hooks
notebooks/
  MLproject_final.ipynb   original training notebook (from scratch, Colab)
  finetune_colab.ipynb    transfer learning + fair evaluation (Colab)
scripts/           download_weights.py, download_sample.py
```

## 🧪 Tests

```bash
cd backend && ../venv/bin/python -m pytest -q
```

The tests cover:
- Upload validation: missing sequences, non-NIfTI files, mismatched sizes.
- The full analysis flow, slice rendering and the mask download in the original space.
- Tumour side detection, 4D uploads, cleanup of the uploaded files, and path safety.

## ⚠️ Limitations

- Trained on adult glioma scans (BraTS). Other tumour types, children's scans or very different scanners may give wrong results.
- Input must be skull-stripped and co-registered, like BraTS data. Raw DICOM is not supported.
- There are no user accounts. Each browser gets a private history, but anyone with a scan's link can view that scan. For real patient data, add authentication.

## 📚 Credits

- **Swin UNETR:** Hatamizadeh et al., *Swin UNETR: Swin Transformers for Semantic Segmentation of Brain Tumors in MRI Images* (2022).
- **[MONAI](https://monai.io):** framework and pre-trained weights (Apache 2.0).
- **BraTS 2021:** Baid et al. (2021); Menze et al., IEEE TMI (2015); Bakas et al., Nature Scientific Data (2017).
- **Sample scans:** [Medical Segmentation Decathlon](http://medicaldecathlon.com/), Task01 BrainTumour (CC BY-SA 4.0).

### Accounts

Sign up / log in with email and password, a profile (name, role, institution, scan stats), password change, log out and account deletion.
Passwords are stored as salted PBKDF2-SHA256 hashes; sessions are random tokens (only their hash is kept); repeated wrong passwords are slowed down.
Scans belong to the signed-in account. Set `REQUIRE_LOGIN=0` to also allow anonymous use of the API.

## Android app

NeuroSeg is also a real Android app (Capacitor): launch screen, app icon, bottom tab bar, back button, dark mode, haptics and a native share sheet for downloads.
The app is the interface; the AI runs on a NeuroSeg server (your computer or a hosted one), which you set in **Settings**.

```bash
cd frontend
npm run build:mobile && npx cap sync android     # bundle the web app into the Android project
cd android && ./gradlew assembleDebug            # → app/build/outputs/apk/debug/app-debug.apk (needs JDK 21 + Android SDK)
npm run android                                  # or build, install and launch on a connected phone/emulator
```

Run the backend with `--host 0.0.0.0`, then in the app open **Settings → Server address** and enter `http://<your-computer-ip>:8100` (phone on the same Wi-Fi).
