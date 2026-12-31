"""
Download two public sample brain MRI cases (Medical Segmentation Decathlon,
Task01_BrainTumour, CC BY-SA 4.0) without fetching the whole 7 GB archive:
the archive is streamed and reading stops once the cases are saved.
"""
import tarfile
import urllib.request
from pathlib import Path

URL = "https://msd-for-monai.s3-us-west-2.amazonaws.com/Task01_BrainTumour.tar"
DEST = Path(__file__).resolve().parents[1] / "samples" / "msd"
WANTED = 2


def main() -> None:
    DEST.mkdir(parents=True, exist_ok=True)
    saved = sorted(DEST.glob("BRATS_*.nii.gz"))
    if len(saved) >= WANTED:
        print("Samples already present:", ", ".join(p.name for p in saved))
        return
    print("Streaming", URL, "(stops after", WANTED, "cases)")
    with urllib.request.urlopen(URL) as response, tarfile.open(fileobj=response, mode="r|") as archive:
        for member in archive:
            name = Path(member.name).name
            if not member.isfile():
                continue
            if name == "dataset.json" or ("/imagesTr/" in member.name and name.startswith("BRATS_")):
                data = archive.extractfile(member).read()
                (DEST / name).write_bytes(data)
                print("  saved", name)
                if len(list(DEST.glob("BRATS_*.nii.gz"))) >= WANTED:
                    break
    print("Done. Files are in", DEST)


if __name__ == "__main__":
    main()
