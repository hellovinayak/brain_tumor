"""
Brain tumour segmentation with Swin UNETR (MONAI).

Input: four co-registered MRI sequences of one patient, in the order the model
was trained on: FLAIR, T1ce (T1 with contrast), T1, T2.
Output: three overlapping masks (sigmoid > 0.5):
  TC  tumour core       (labels 1 + 4)
  WT  whole tumour      (labels 1 + 2 + 4)
  ET  enhancing tumour  (label 4)
which are turned into the BraTS label map:
  1 necrotic core (NCR), 2 peritumoral edema (ED), 4 enhancing tumour (ET).
"""
from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from functools import partial
from typing import Callable, Optional

import nibabel as nib
import numpy as np
import torch
from monai.inferers import sliding_window_inference
from monai.networks.nets import SwinUNETR

from . import config

log = logging.getLogger("inference")

# Model input order (as in the BraTS 2021 training lists)
SEQUENCES = ("flair", "t1ce", "t1", "t2")


def pick_device() -> torch.device:
    if config.DEVICE != "auto":
        return torch.device(config.DEVICE)
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


class Segmenter:
    """Loads the checkpoint once; runs one scan at a time."""

    def __init__(self) -> None:
        self.device = pick_device()
        self.model: Optional[SwinUNETR] = None
        self.best_dice: Optional[float] = None
        self.error: Optional[str] = None
        self._lock = threading.Lock()

    def load(self) -> None:
        path = config.MODEL_PATH
        if not path.exists():
            self.error = f"Model weights not found at {path}. Run: python scripts/download_weights.py"
            log.error(self.error)
            return
        checkpoint = torch.load(path, map_location="cpu", weights_only=False)
        state = checkpoint.get("state_dict", checkpoint) if isinstance(checkpoint, dict) else checkpoint
        model = SwinUNETR(in_channels=4, out_channels=3, feature_size=config.FEATURE_SIZE, use_checkpoint=False)
        model.load_state_dict(state, strict=True)
        model.eval().to(self.device)
        self.model = model
        best = checkpoint.get("best_acc") if isinstance(checkpoint, dict) else None
        self.best_dice = float(best) if best is not None else None
        log.info("Loaded %s on %s (best validation Dice %s)", path.name, self.device, self.best_dice)

    @property
    def ready(self) -> bool:
        return self.model is not None

    def predict(self, volume: np.ndarray, progress: Callable[[float], None] = lambda _: None) -> np.ndarray:
        """volume: float32 (4, H, W, D), already normalised. Returns sigmoid probabilities (3, H, W, D)."""
        assert self.model is not None
        image = torch.from_numpy(volume[None]).to(self.device)

        total = _window_count(volume.shape[1:], config.ROI, config.OVERLAP)
        done = [0]

        def predictor(x: torch.Tensor) -> torch.Tensor:
            out = self.model(x)
            done[0] += x.shape[0]
            progress(min(done[0] / total, 1.0))
            return out

        infer = partial(sliding_window_inference, roi_size=config.ROI, sw_batch_size=1,
                        predictor=predictor, overlap=config.OVERLAP, mode="gaussian")
        with self._lock, torch.no_grad():
            try:
                logits = infer(image)
            except (RuntimeError, NotImplementedError) as err:
                if self.device.type == "cpu":
                    raise
                # Some 3D ops are missing on MPS; fall back to CPU for good.
                log.warning("Inference on %s failed (%s); switching to CPU", self.device, err)
                self.device = torch.device("cpu")
                self.model.to(self.device)
                done[0] = 0
                logits = infer(image.cpu())
            probs = torch.sigmoid(logits)[0].float().cpu().numpy()
        return probs


def _window_count(shape, roi, overlap) -> int:
    count = 1
    for size, r in zip(shape, roi):
        size = max(size, r)
        step = max(int(r * (1 - overlap)), 1)
        count *= int(np.ceil((size - r) / step)) + 1
    return count


# ── Pre / post-processing ────────────────────────────────────────────────────


@dataclass
class LoadedScan:
    volume: np.ndarray          # (4, H, W, D) float32, raw intensities
    affine: np.ndarray
    header: nib.Nifti1Header
    zooms: tuple                # voxel size in mm


class ScanError(ValueError):
    pass


def load_sequences(paths: dict[str, str]) -> LoadedScan:
    """paths: {"flair": ..., "t1ce": ..., "t1": ..., "t2": ...} or {"stack": 4D file (FLAIR, T1, T1ce, T2)}."""
    if "stack" in paths:
        img = nib.load(paths["stack"])
        data = np.asanyarray(img.dataobj)
        if data.ndim != 4 or data.shape[3] != 4:
            raise ScanError(f"A single file must be 4D with 4 sequences; got shape {data.shape}.")
        # Medical Segmentation Decathlon order: FLAIR, T1w, T1gd, T2w -> model order
        flair, t1, t1ce, t2 = (data[..., i] for i in range(4))
        channels = [flair, t1ce, t1, t2]
        ref = img
    else:
        missing = [s for s in SEQUENCES if s not in paths]
        if missing:
            raise ScanError("Missing sequence(s): " + ", ".join(s.upper() for s in missing))
        imgs = {s: nib.load(paths[s]) for s in SEQUENCES}
        channels = []
        shape = None
        for s in SEQUENCES:
            arr = np.asanyarray(imgs[s].dataobj)
            if arr.ndim == 4 and arr.shape[3] == 1:
                arr = arr[..., 0]
            if arr.ndim != 3:
                raise ScanError(f"{s.upper()} must be a 3D volume; got shape {arr.shape}.")
            if shape and arr.shape != shape:
                raise ScanError(f"All sequences must have the same size; {s.upper()} is {arr.shape}, expected {shape}.")
            shape = arr.shape
            channels.append(arr)
        ref = imgs["flair"]

    volume = np.stack([np.asarray(c, dtype=np.float32) for c in channels])
    if min(volume.shape[1:]) < 32 or volume.size > 4 * 400 ** 3:
        raise ScanError(f"Unexpected volume size {volume.shape[1:]}.")
    if not np.isfinite(volume).all():
        volume = np.nan_to_num(volume)
    return LoadedScan(volume=volume, affine=ref.affine, header=ref.header,
                      zooms=tuple(float(z) for z in ref.header.get_zooms()[:3]))


def normalise(volume: np.ndarray) -> np.ndarray:
    """Per-channel z-score over non-zero (brain) voxels, as in training."""
    out = np.zeros_like(volume, dtype=np.float32)
    for c in range(volume.shape[0]):
        channel = volume[c]
        mask = channel != 0
        if mask.any():
            values = channel[mask]
            std = values.std()
            out[c][mask] = (values - values.mean()) / (std if std > 0 else 1.0)
    return out


def to_label_map(probs: np.ndarray, threshold: float = 0.5) -> np.ndarray:
    tc, wt, et = (probs[i] > threshold for i in range(3))
    seg = np.zeros(probs.shape[1:], dtype=np.uint8)
    seg[wt] = 2
    seg[tc] = 1
    seg[et] = 4
    return seg


segmenter = Segmenter()
