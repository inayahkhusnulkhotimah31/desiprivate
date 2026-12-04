"""
DESI PRIVAT - Cloud Database Synchronization Service
Menyinkronkan database secara otomatis dan real-time ke Supabase Storage Cloud,
sehingga data tersinkronisasi 100% antara HP, Laptop, dan semua perangkat
secara instan tanpa perlu konfigurasi password manual dari pengguna.
"""
import os
import sqlite3
import sys
import time
from pathlib import Path
import requests
from flask import g, has_app_context
from config import Config

SUPABASE_URL = Config.SUPABASE_URL
SUPABASE_KEY = Config.SUPABASE_SECRET_KEY
BUCKET_NAME = "database_sync"
FILE_NAME = "desi_privat.db"

_last_synced_etag = None
_last_check_time = 0
_db_dirty = False
_SYNC_INTERVAL_SECONDS = 15.0

# Persistent HTTP session (Keep-Alive) agar tidak mengulang TCP+TLS handshake setiap request
_http_session = requests.Session()


def get_headers():
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
    }


def mark_db_dirty():
    """Menandai bahwa ada perubahan data baru (INSERT/UPDATE/DELETE) yang perlu diunggah ke cloud."""
    global _db_dirty
    _db_dirty = True


def _cleanup_wal_files(target_path):
    """Menghapus file sidecar WAL/SHM lama saat file database diganti penuh dari cloud."""
    for suffix in ("-wal", "-shm"):
        sidecar = Path(f"{target_path}{suffix}")
        if sidecar.exists():
            try:
                sidecar.unlink()
            except OSError:
                pass


def _checkpoint_sqlite_wal(target_path):
    """Memastikan seluruh transaksi di SQLite WAL sudah tertulis ke file .db utama sebelum diunggah."""
    try:
        if has_app_context():
            active_db = g.get("db")
            if active_db is not None and not g.get("is_pg"):
                active_db.commit()
                active_db.execute("PRAGMA wal_checkpoint(TRUNCATE);")
                return
    except Exception as e:
        print(f"[CLOUD SYNC] Peringatan checkpoint koneksi aktif: {e}", file=sys.stderr)

    try:
        conn = sqlite3.connect(str(target_path), timeout=5)
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
        conn.close()
    except Exception as e:
        print(f"[CLOUD SYNC] Peringatan checkpoint file DB: {e}", file=sys.stderr)


def sync_from_cloud(force=False):
    """
    Mengunduh database terbaru dari Supabase Cloud jika ada perubahan dari perangkat lain.
    """
    global _last_synced_etag, _last_check_time
    if getattr(Config, "TESTING", False) or not SUPABASE_URL or not SUPABASE_KEY:
        return False

    # Jangan menimpa database lokal jika masih ada perubahan yang belum diunggah ke cloud
    if _db_dirty and not force:
        return False

    target_path = Path(Config.DATABASE_PATH)
    now = time.time()
    # Batasi pemeriksaan agar navigasi/refresh halaman tidak terhambat HTTP round-trip terus-menerus
    if not force and target_path.exists() and (now - _last_check_time) < _SYNC_INTERVAL_SECONDS:
        return False
    _last_check_time = now

    try:
        info_url = f"{SUPABASE_URL.rstrip('/')}/storage/v1/object/info/{BUCKET_NAME}/{FILE_NAME}"
        r = _http_session.get(info_url, headers=get_headers(), timeout=1.5)
        if r.status_code == 200:
            remote_etag = r.json().get("etag")
            if remote_etag and (remote_etag != _last_synced_etag or not target_path.exists()):
                download_url = f"{SUPABASE_URL.rstrip('/')}/storage/v1/object/{BUCKET_NAME}/{FILE_NAME}"
                res = _http_session.get(download_url, headers=get_headers(), timeout=4)
                if res.status_code == 200 and len(res.content) > 1000:
                    os.makedirs(target_path.parent, exist_ok=True)
                    tmp_path = target_path.with_suffix(".db.tmp")
                    with open(tmp_path, "wb") as f:
                        f.write(res.content)
                    try:
                        os.chmod(tmp_path, 0o666)
                    except Exception:
                        pass
                    _cleanup_wal_files(target_path)
                    os.replace(tmp_path, target_path)
                    _last_synced_etag = remote_etag
                    return True
        return False
    except Exception as e:
        print(f"[CLOUD SYNC] Catatan sinkronisasi masuk: {e}", file=sys.stderr)
        return False


def sync_to_cloud():
    """
    Mengunggah database lokal ke Supabase Cloud jika ada data yang baru diubah.
    """
    global _db_dirty, _last_synced_etag, _last_check_time
    if getattr(Config, "TESTING", False) or not SUPABASE_URL or not SUPABASE_KEY:
        return False

    if not _db_dirty:
        return False

    target_path = Path(Config.DATABASE_PATH)
    if not target_path.exists():
        return False

    try:
        _checkpoint_sqlite_wal(target_path)

        upload_url = f"{SUPABASE_URL.rstrip('/')}/storage/v1/object/{BUCKET_NAME}/{FILE_NAME}"
        headers = {
            **get_headers(),
            "Content-Type": "application/x-sqlite3",
            "x-upsert": "true"
        }
        with open(target_path, "rb") as f:
            content = f.read()

        res = _http_session.post(upload_url, headers=headers, data=content, timeout=8)
        if res.status_code in (200, 201):
            _db_dirty = False
            _last_check_time = time.time()
            # Hindari HTTP round-trip kedua jika ETag sudah tersedia di header response
            etag = res.headers.get("ETag") or res.headers.get("etag")
            if etag:
                _last_synced_etag = etag.strip('"')
            return True
        return False
    except Exception as e:
        print(f"[CLOUD SYNC] Catatan sinkronisasi keluar: {e}", file=sys.stderr)
        return False


def upload_session_photo(file_bytes, filename, content_type="image/jpeg"):
    """Mengunggah foto dokumentasi sesi ke Supabase Storage agar persisten di Vercel."""
    if getattr(Config, "TESTING", False) or not SUPABASE_URL or not SUPABASE_KEY:
        return False
    try:
        upload_url = f"{SUPABASE_URL.rstrip('/')}/storage/v1/object/{BUCKET_NAME}/session_photos/{filename}"
        headers = get_headers()
        headers["Content-Type"] = content_type or "application/octet-stream"
        headers["x-upsert"] = "true"
        res = _http_session.post(upload_url, headers=headers, data=file_bytes, timeout=8)
        return res.status_code in (200, 201)
    except Exception as e:
        print(f"[CLOUD SYNC] Gagal upload foto sesi: {e}", file=sys.stderr)
        return False


def download_session_photo(filename):
    """Mengunduh foto dokumentasi sesi dari Supabase Storage."""
    if getattr(Config, "TESTING", False) or not SUPABASE_URL or not SUPABASE_KEY:
        return None, None
    try:
        download_url = f"{SUPABASE_URL.rstrip('/')}/storage/v1/object/{BUCKET_NAME}/session_photos/{filename}"
        res = _http_session.get(download_url, headers=get_headers(), timeout=8)
        if res.status_code == 200:
            return res.content, res.headers.get("Content-Type", "image/jpeg")
        return None, None
    except Exception as e:
        print(f"[CLOUD SYNC] Gagal unduh foto sesi: {e}", file=sys.stderr)
        return None, None
