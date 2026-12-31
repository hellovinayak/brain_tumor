"""Download the MONAI pre-trained Swin UNETR weights for BraTS 2021 (fold 1, ~230 MB)."""
import io
import sys
import urllib.request
import zipfile
from pathlib import Path

URL = "https://github.com/Project-MONAI/MONAI-extra-test-data/releases/download/0.8.1/fold1_f48_ep300_4gpu_dice0_9059.zip"
DEST = Path(__file__).resolve().parents[1] / "models"


def main() -> None:
    target = DEST / "fold1_f48_ep300_4gpu_dice0_9059" / "model.pt"
    if target.exists():
        print(f"Already downloaded: {target}")
        return
    DEST.mkdir(parents=True, exist_ok=True)
    print(f"Downloading {URL}")
    with urllib.request.urlopen(URL) as response:
        total = int(response.headers.get("Content-Length", 0))
        buffer = io.BytesIO()
        while chunk := response.read(1 << 20):
            buffer.write(chunk)
            if total:
                sys.stdout.write(f"\r  {buffer.tell() / total:6.1%}")
                sys.stdout.flush()
    print()
    with zipfile.ZipFile(buffer) as archive:
        archive.extractall(DEST)
    print(f"Saved to {target}")


if __name__ == "__main__":
    main()
