"""API tests with a stand-in model (fast; no weights needed)."""
import gzip
import io
import os
import tempfile
import time

import nibabel as nib
import numpy as np
import pytest

os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="neuroseg-test-")
os.environ["SAMPLE_DIR"] = tempfile.mkdtemp(prefix="neuroseg-sample-")
os.environ["REQUIRE_LOGIN"] = "0"  # the scan tests below use anonymous browsers; accounts are tested at the end

from fastapi.testclient import TestClient  # noqa: E402

from app import inference  # noqa: E402
from app.main import app  # noqa: E402

SHAPE = (48, 48, 40)


def fake_load(self):
    self.model = object()
    self.best_dice = 0.9
    self.error = None


def fake_predict(self, volume, progress=lambda _: None):
    """A bright blob in FLAIR becomes the tumour: core in the middle, edema around it."""
    flair = volume[0]
    progress(0.5)
    wt = (flair > 1.5).astype(np.float32)
    x, y, z = np.indices(flair.shape)
    r2 = (x - 34) ** 2 + (y - 24) ** 2 + (z - 20) ** 2
    tc = wt * (r2 < 16)
    et = tc * (r2 >= 4)
    progress(1.0)
    return np.stack([tc, wt, et])


@pytest.fixture(scope="module")
def client():
    inference.Segmenter.load = fake_load
    inference.Segmenter.predict = fake_predict
    with TestClient(app) as c:
        yield c


def make_volume(seed: int) -> np.ndarray:
    """A noisy "brain" with a bright blob on the patient's right (x > centre in RAS)."""
    rng = np.random.default_rng(seed)
    vol = np.zeros(SHAPE, dtype=np.float32)
    vol[6:42, 6:42, 4:36] = rng.normal(100, 5, (36, 36, 32))
    x, y, z = np.indices(SHAPE)
    vol[(x - 34) ** 2 + (y - 24) ** 2 + (z - 20) ** 2 < 64] = 200
    return vol


def nifti_bytes(arr: np.ndarray, compress=True) -> bytes:
    img = nib.Nifti1Image(arr, np.eye(4))
    raw = img.to_bytes()
    return gzip.compress(raw) if compress else raw


ME = {"X-Client-Id": "browser-one-0123456789"}
OTHER = {"X-Client-Id": "browser-two-0123456789"}


def upload_four(client, label="Case A", **override):
    files = {s: (f"case_{s}.nii.gz", nifti_bytes(make_volume(i)), "application/gzip") for i, s in enumerate(("flair", "t1ce", "t1", "t2"))}
    files.update(override)
    return client.post("/api/scans", data={"label": label}, files=files, headers=ME)


def wait_done(client, scan_id, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        scan = client.get(f"/api/scans/{scan_id}").json()
        if scan["status"] in ("done", "failed"):
            return scan
        time.sleep(0.1)
    raise AssertionError("scan did not finish")


def test_health(client):
    h = client.get("/api/health").json()
    assert h["model_loaded"] is True and h["status"] == "ok"
    assert h["sample_available"] is False


def test_full_flow(client):
    r = upload_four(client, label="  Case   A  ")
    assert r.status_code == 200, r.text
    scan = r.json()
    assert scan["label"] == "Case A" and "files" not in scan
    scan = wait_done(client, scan["id"])
    assert scan["status"] == "done", scan["error"]
    s = scan["summary"]
    assert s["detected"] is True
    assert s["regions"]["wt"]["volume_cm3"] > s["regions"]["tc"]["volume_cm3"] > 0
    assert s["regions"]["ed"]["voxels"] + s["regions"]["ncr"]["voxels"] + s["regions"]["et"]["voxels"] == s["regions"]["wt"]["voxels"]
    assert s["hemisphere"] == "right"
    assert set(s["best_slices"]) == {"axial", "coronal", "sagittal"}

    # slices
    for layer in ("flair", "t1ce", "seg", "prob"):
        r = client.get(f"/api/scans/{scan['id']}/slice/axial/{s['best_slices']['axial']}.png", params={"layer": layer})
        assert r.status_code == 200 and r.headers["content-type"] == "image/png" and r.content[:4] == b"\x89PNG"
    assert client.get(f"/api/scans/{scan['id']}/slice/axial/999.png").status_code == 404
    assert client.get(f"/api/scans/{scan['id']}/slice/oblique/1.png").status_code == 400

    # mask is in original space with BraTS labels
    r = client.get(f"/api/scans/{scan['id']}/mask.nii.gz")
    assert r.status_code == 200 and "Case_A" in r.headers["content-disposition"]
    mask = nib.Nifti1Image.from_bytes(gzip.decompress(r.content))
    assert mask.shape == SHAPE and set(np.unique(np.asanyarray(mask.dataobj))) <= {0, 1, 2, 4}

    # uploads are removed after analysis
    folder = os.path.join(os.environ["DATA_DIR"], "scans", scan["id"])
    assert not [f for f in os.listdir(folder) if f.startswith(("flair", "t1", "t2"))]

    # each browser sees only its own scans; only the owner can delete
    assert any(x["id"] == scan["id"] for x in client.get("/api/scans", headers=ME).json()["scans"])
    assert not any(x["id"] == scan["id"] for x in client.get("/api/scans", headers=OTHER).json()["scans"])
    assert "owner" not in scan
    assert client.delete(f"/api/scans/{scan['id']}", headers=OTHER).status_code == 403
    assert client.delete(f"/api/scans/{scan['id']}", headers=ME).status_code == 200
    assert client.get(f"/api/scans/{scan['id']}").status_code == 404


def test_stack_upload(client):
    stack = np.stack([make_volume(i) for i in range(4)], axis=-1)
    r = client.post("/api/scans", files={"stack": ("BRATS_1.nii", nifti_bytes(stack, compress=False), "application/octet-stream")})
    assert r.status_code == 200, r.text
    assert wait_done(client, r.json()["id"])["status"] == "done"


def test_missing_sequence(client):
    files = {s: (f"x_{s}.nii.gz", nifti_bytes(make_volume(0)), "application/gzip") for s in ("flair", "t1", "t2")}
    r = client.post("/api/scans", files=files)
    assert r.status_code == 400 and "T1 contrast" in r.json()["detail"]


def test_not_nifti(client):
    r = upload_four(client, t2=("notes.txt", b"hello world", "text/plain"))
    assert r.status_code == 400 and "not a NIfTI" in r.json()["detail"]


def test_mismatched_shapes(client):
    r = upload_four(client, t1=("x_t1.nii.gz", nifti_bytes(np.zeros((40, 40, 40), np.float32)), "application/gzip"))
    scan = wait_done(client, r.json()["id"])
    assert scan["status"] == "failed" and "same size" in scan["error"]


def test_bad_ids(client):
    assert client.get("/api/scans/..%2F..%2Fetc").status_code == 404
    assert client.get("/api/scans/doesnotexist").status_code == 404
    assert client.post("/api/scans/sample").status_code == 404


def test_queue_limit(client, monkeypatch):
    from app import config
    monkeypatch.setattr(config, "MAX_QUEUE", 0)
    r = upload_four(client)
    assert r.status_code == 429 and "busy" in r.json()["detail"]


# ── Accounts ─────────────────────────────────────────────────────────────────


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_accounts(client, monkeypatch):
    from app import config

    # sign up; scans made on this device before signing up move to the account
    device = {"X-Client-Id": "phone-before-signup-01"}
    files = {s: (f"case_{s}.nii.gz", nifti_bytes(make_volume(i)), "application/gzip") for i, s in enumerate(("flair", "t1ce", "t1", "t2"))}
    early = client.post("/api/scans", data={"label": "Before"}, files=files, headers=device).json()
    wait_done(client, early["id"])

    r = client.post("/api/auth/signup", json={"name": " Asha  Rao ", "email": "Asha@Example.com", "password": "brain-scan-42", "role": "Radiologist"}, headers=device)
    assert r.status_code == 200, r.text
    token, user = r.json()["token"], r.json()["user"]
    assert user["name"] == "Asha Rao" and user["email"] == "asha@example.com" and "password" not in user and "salt" not in user
    assert user["stats"]["scans"] == 1 and user["stats"]["tumours_found"] == 1

    # validation and duplicates
    assert client.post("/api/auth/signup", json={"name": "X", "email": "asha@example.com", "password": "another-pass"}).status_code == 409
    assert client.post("/api/auth/signup", json={"name": "X", "email": "not-an-email", "password": "another-pass"}).status_code == 400
    assert client.post("/api/auth/signup", json={"name": "X", "email": "x@example.com", "password": "short"}).status_code == 400

    # log in, wrong password, me
    assert client.post("/api/auth/login", json={"email": "asha@example.com", "password": "wrong-password"}).status_code == 401
    r = client.post("/api/auth/login", json={"email": "ASHA@example.com ", "password": "brain-scan-42"})
    assert r.status_code == 200
    token2 = r.json()["token"]
    assert client.get("/api/auth/me", headers=auth(token2)).json()["email"] == "asha@example.com"
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers=auth("made-up-token")).status_code == 401

    # with login required, scans need an account and are private to it
    monkeypatch.setattr(config, "REQUIRE_LOGIN", True)
    assert client.get("/api/scans", headers=ME).status_code == 401
    mine = client.get("/api/scans", headers=auth(token)).json()["scans"]
    assert [m["id"] for m in mine if m["label"] == "Before"] == [early["id"]]
    other = client.post("/api/auth/signup", json={"name": "Dev", "email": "dev@example.com", "password": "different-42"}).json()["token"]
    assert not client.get("/api/scans", headers=auth(other)).json()["scans"] or all(m["id"] != early["id"] for m in client.get("/api/scans", headers=auth(other)).json()["scans"])
    assert client.delete(f"/api/scans/{early['id']}", headers=auth(other)).status_code == 403

    # profile edit
    r = client.patch("/api/auth/me", json={"name": "Dr Asha Rao", "role": "Not a role", "organisation": "City Hospital"}, headers=auth(token))
    assert r.status_code == 200 and r.json()["name"] == "Dr Asha Rao" and r.json()["role"] == "" and r.json()["organisation"] == "City Hospital"

    # change password signs out other sessions
    assert client.post("/api/auth/password", json={"current": "nope-nope", "new": "new-pass-123"}, headers=auth(token)).status_code == 403
    assert client.post("/api/auth/password", json={"current": "brain-scan-42", "new": "new-pass-123"}, headers=auth(token)).status_code == 200
    assert client.get("/api/auth/me", headers=auth(token2)).status_code == 401
    assert client.post("/api/auth/login", json={"email": "asha@example.com", "password": "new-pass-123"}).status_code == 200

    # log out
    assert client.post("/api/auth/logout", headers=auth(token)).status_code == 200
    assert client.get("/api/auth/me", headers=auth(token)).status_code == 401

    # delete account removes its scans
    t = client.post("/api/auth/login", json={"email": "asha@example.com", "password": "new-pass-123"}).json()["token"]
    assert client.request("DELETE", "/api/auth/me", json={"password": "wrong"}, headers=auth(t)).status_code == 403
    assert client.request("DELETE", "/api/auth/me", json={"password": "new-pass-123"}, headers=auth(t)).status_code == 200
    assert client.get(f"/api/scans/{early['id']}").status_code == 404
    assert client.post("/api/auth/login", json={"email": "asha@example.com", "password": "new-pass-123"}).status_code == 401


def test_login_attempts_are_limited(client):
    client.post("/api/auth/signup", json={"name": "Lim", "email": "lim@example.com", "password": "right-password"})
    codes = [client.post("/api/auth/login", json={"email": "lim@example.com", "password": "bad-guess"}).status_code for _ in range(6)]
    assert codes[:5] == [401] * 5 and codes[5] == 429
    assert client.post("/api/auth/login", json={"email": "lim@example.com", "password": "right-password"}).status_code == 429
