"""
DESI PRIVAT - Notification Service
Layanan pengelolaan notifikasi in-app untuk pengguna (Admin, Pemilik, Mentor, Orang Tua).
"""
import time
from services.database_service import execute_db, query_db

_UNREAD_CACHE = {}
_UNREAD_TTL_SECONDS = 5.0


def invalidate_unread_cache(user_id=None):
    if user_id is None:
        _UNREAD_CACHE.clear()
    else:
        _UNREAD_CACHE.pop(user_id, None)


def create_notification(user_id, title, message, notif_type="info", reference_url=None):
    """Membuat notifikasi baru untuk pengguna tertentu."""
    query = """
        INSERT INTO notifications (user_id, title, message, type, is_read, reference_url)
        VALUES (?, ?, ?, ?, 0, ?)
    """
    invalidate_unread_cache(user_id)
    return execute_db(query, (user_id, title, message, notif_type, reference_url))

def notify_admins(title, message, notif_type="info", reference_url=None):
    """Mengirim notifikasi ke semua pengguna dengan role admin."""
    admins = query_db("SELECT id FROM users WHERE role = 'admin' AND is_active = 1")
    for adm in admins:
        create_notification(adm["id"], title, message, notif_type, reference_url)

def get_user_notifications(user_id, limit=30, unread_only=False):
    """Mengambil daftar notifikasi milik pengguna."""
    if unread_only:
        query = """
            SELECT id, user_id, title, message, type, is_read, reference_url, created_at
            FROM notifications
            WHERE user_id = ? AND is_read = 0
            ORDER BY created_at DESC
            LIMIT ?
        """
    else:
        query = """
            SELECT id, user_id, title, message, type, is_read, reference_url, created_at
            FROM notifications
            WHERE user_id = ?
            ORDER BY created_at DESC
            LIMIT ?
        """
    return query_db(query, (user_id, limit))

def get_unread_count(user_id):
    """Menghitung jumlah notifikasi yang belum dibaca (micro-cache 5 detik)."""
    now = time.monotonic()
    cached = _UNREAD_CACHE.get(user_id)
    if cached is not None and (now - cached[1]) < _UNREAD_TTL_SECONDS:
        return cached[0]
    row = query_db(
        "SELECT COUNT(*) as unread_count FROM notifications WHERE user_id = ? AND is_read = 0",
        (user_id,),
        one=True
    )
    count = row["unread_count"] if row else 0
    _UNREAD_CACHE[user_id] = (count, now)
    return count

def mark_as_read(notification_id, user_id=None):
    """Menandai satu notifikasi sebagai sudah dibaca."""
    invalidate_unread_cache(user_id)
    if user_id:
        query = "UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?"
        return execute_db(query, (notification_id, user_id))
    else:
        query = "UPDATE notifications SET is_read = 1 WHERE id = ?"
        return execute_db(query, (notification_id,))

def mark_all_as_read(user_id):
    """Menandai semua notifikasi pengguna sebagai sudah dibaca."""
    invalidate_unread_cache(user_id)
    query = "UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0"
    return execute_db(query, (user_id,))
