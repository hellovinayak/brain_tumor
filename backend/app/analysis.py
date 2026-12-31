"""
Turns a segmentation into numbers people can read, and renders slices.

Display volumes are reoriented to RAS so every scan is shown the same way, in
radiological convention: patient's right on the left of the screen.
"""
from __future__ import annotations

import io

import nibabel as nib
import numpy as np
from nibabel.orientations import apply_orientation, axcodes2ornt, io_orientation, ornt_transform
from PIL import Image

REGIONS = {
    # key: (label values, name, short description)
    "wt": ((1, 2, 4), "Whole tumour", "All abnormal tissue, including swelling"),
    "tc": ((1, 4), "Tumour core", "The solid tumour, without the swelling"),
    "et": ((4,), "Enhancing tumour", "Active part that lights up with contrast"),
    "ncr": ((1,), "Necrotic core", "Dead tissue inside the tumour"),
    "ed": ((2,), "Edema", "Swelling around the tumour"),
}

# Overlay colours (RGB) per BraTS label
LABEL_COLOURS = {1: (239, 68, 68), 2: (34, 197, 94), 4: (250, 204, 21)}

PLANES = ("axial", "coronal", "sagittal")


def to_ras(array: np.ndarray, affine: np.ndarray) -> np.ndarray:
    """Reorient a 3D (or channel-first 4D) array from its affine to RAS."""
    transform = ornt_transform(io_orientation(affine), axcodes2ornt(("R", "A", "S")))
    if array.ndim == 4:
        return np.stack([apply_orientation(a, transform) for a in array])
    return apply_orientation(array, transform)


def window_uint8(volume: np.ndarray) -> np.ndarray:
    """Scale each sequence to 0-255 using the 0.5-99.5 percentile of brain voxels."""
    out = np.zeros(volume.shape, dtype=np.uint8)
    for c in range(volume.shape[0]):
        channel = volume[c]
        brain = channel[channel > 0]
        if brain.size == 0:
            continue
        lo, hi = np.percentile(brain, (0.5, 99.5))
        scaled = np.clip((channel - lo) / max(hi - lo, 1e-6), 0, 1)
        out[c] = (scaled * 255).astype(np.uint8)
    return out


def summarise(seg_ras: np.ndarray, brain_ras: np.ndarray, zooms: tuple) -> dict:
    voxel_cm3 = float(np.prod(zooms)) / 1000.0
    regions = {}
    for key, (labels, name, description) in REGIONS.items():
        count = int(np.isin(seg_ras, labels).sum())
        regions[key] = {"name": name, "description": description, "voxels": count,
                        "volume_cm3": round(count * voxel_cm3, 2)}

    brain_voxels = int(brain_ras.sum())
    wt_mask = seg_ras > 0
    result = {
        "regions": regions,
        "brain_volume_cm3": round(brain_voxels * voxel_cm3, 1),
        "tumour_percent_of_brain": round(100 * regions["wt"]["voxels"] / brain_voxels, 2) if brain_voxels else 0,
        "detected": regions["wt"]["volume_cm3"] >= 0.1,
        "shape": list(seg_ras.shape),
        "voxel_mm": [round(z, 3) for z in zooms],
    }

    if result["detected"]:
        idx = np.argwhere(wt_mask)
        centre = idx.mean(axis=0)
        lo, hi = idx.min(axis=0), idx.max(axis=0)
        brain_centre = np.argwhere(brain_ras).mean(axis=0) if brain_voxels else np.array(seg_ras.shape) / 2
        # RAS: +x = patient's right, +y = anterior, +z = superior
        side = "right" if centre[0] > brain_centre[0] else "left"
        offset_mm = abs(centre[0] - brain_centre[0]) * zooms[0]
        if offset_mm < 8:
            side = "midline"
        front_back = "front" if centre[1] > brain_centre[1] + 15 / zooms[1] else (
            "back" if centre[1] < brain_centre[1] - 15 / zooms[1] else "middle")
        # Slices through the largest cross-section of the tumour
        best = {
            "sagittal": int(np.argmax(wt_mask.sum(axis=(1, 2)))),
            "coronal": int(np.argmax(wt_mask.sum(axis=(0, 2)))),
            "axial": int(np.argmax(wt_mask.sum(axis=(0, 1)))),
        }
        extent_mm = [round(float((hi[i] - lo[i] + 1) * zooms[i]), 1) for i in range(3)]
        result.update({
            "hemisphere": side,
            "front_back": front_back,
            "best_slices": best,
            "extent_mm": {"left_right": extent_mm[0], "front_back": extent_mm[1], "top_bottom": extent_mm[2]},
        })
    else:
        result["best_slices"] = {p: int(seg_ras.shape[i] // 2) for p, i in (("sagittal", 0), ("coronal", 1), ("axial", 2))}
    return result


def plane_size(shape: tuple, plane: str) -> int:
    return {"sagittal": shape[0], "coronal": shape[1], "axial": shape[2]}[plane]


def take_slice(volume: np.ndarray, plane: str, index: int) -> np.ndarray:
    """2D slice of a RAS volume, in radiological display orientation."""
    if plane == "axial":
        sl = volume[:, :, index]       # (x, y) -> rows anterior..posterior, cols right..left
    elif plane == "coronal":
        sl = volume[:, index, :]       # (x, z) -> rows superior..inferior, cols right..left
    else:
        sl = volume[index, :, :]       # (y, z) -> rows superior..inferior, cols anterior..posterior
    return np.flip(sl.T, axis=(0, 1))


def png(array: np.ndarray, mode: str) -> bytes:
    buffer = io.BytesIO()
    Image.fromarray(np.ascontiguousarray(array), mode=mode).save(buffer, format="PNG", optimize=False, compress_level=3)
    return buffer.getvalue()


def render_gray(sl: np.ndarray) -> bytes:
    return png(sl, "L")


def render_labels(sl: np.ndarray, show: set[int]) -> bytes:
    rgba = np.zeros(sl.shape + (4,), dtype=np.uint8)
    for label, colour in LABEL_COLOURS.items():
        if label in show:
            m = sl == label
            rgba[m, :3] = colour
            rgba[m, 3] = 255
    return png(rgba, "RGBA")


def render_heat(sl: np.ndarray) -> bytes:
    """Model confidence (0-255) as a yellow-to-red heat map; transparent where ~0."""
    p = sl.astype(np.float32) / 255.0
    rgba = np.zeros(sl.shape + (4,), dtype=np.uint8)
    rgba[..., 0] = 255
    rgba[..., 1] = (230 * (1 - p)).astype(np.uint8)
    rgba[..., 2] = (60 * (1 - p)).astype(np.uint8)
    rgba[..., 3] = (np.clip((p - 0.05) / 0.95, 0, 1) ** 0.6 * 255).astype(np.uint8)
    return png(rgba, "RGBA")


def save_label_nifti(seg: np.ndarray, affine: np.ndarray, header: nib.Nifti1Header, path) -> None:
    """Label map in the original image space, BraTS labels 0/1/2/4."""
    out = nib.Nifti1Image(seg.astype(np.uint8), affine, header)
    out.set_data_dtype(np.uint8)
    out.header["descrip"] = b"BraTS labels: 1 NCR, 2 ED, 4 ET"
    nib.save(out, str(path))
