"""Settings, read from environment variables (all optional)."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _env_path(name: str, default: Path) -> Path:
    value = os.getenv(name)
    return Path(value).expanduser().resolve() if value else default


# Swin UNETR checkpoint (a dict with "state_dict", as saved by the notebook)
MODEL_PATH = _env_path("MODEL_PATH", ROOT / "models" / "fold1_f48_ep300_4gpu_dice0_9059" / "model.pt")
# feature_size must match the checkpoint: 48 for the MONAI pre-trained weights,
# 24 for the model trained in notebooks/MLproject_final.ipynb
FEATURE_SIZE = int(os.getenv("FEATURE_SIZE", "48"))
MODEL_NAME = os.getenv("MODEL_NAME", "Swin UNETR · MONAI pre-trained (BraTS 2021, fold 1)")

# Where scans and results are kept
DATA_DIR = _env_path("DATA_DIR", ROOT / "backend" / "data")
SAMPLE_DIR = _env_path("SAMPLE_DIR", ROOT / "samples")

# Inference
ROI = (128, 128, 128)
OVERLAP = float(os.getenv("OVERLAP", "0.5"))
DEVICE = os.getenv("DEVICE", "auto")  # auto | cpu | cuda | mps

# Uploads
# Accounts: the app asks people to sign in; with 0 the API also accepts anonymous browsers
REQUIRE_LOGIN = os.getenv("REQUIRE_LOGIN", "1") not in ("0", "false", "no")
MAX_QUEUE = int(os.getenv("MAX_QUEUE", "10"))  # waiting scans before new uploads are refused
# Built frontend (npm run build) served by the API, so one address runs the whole app
FRONTEND_DIST = _env_path("FRONTEND_DIST", ROOT / "frontend" / "dist")
MAX_FILE_MB = int(os.getenv("MAX_FILE_MB", "200"))
# Browser dev server + the Android (https://localhost) and iOS (capacitor://localhost) apps
APP_ORIGINS = ["capacitor://localhost", "https://localhost", "http://localhost"]
ALLOWED_ORIGINS = [o.strip() for o in os.getenv(
    "ALLOWED_ORIGINS", "http://localhost:5180,http://127.0.0.1:5180").split(",") if o.strip()] + APP_ORIGINS

DATA_DIR.mkdir(parents=True, exist_ok=True)
