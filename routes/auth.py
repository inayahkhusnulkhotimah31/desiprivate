import re
import secrets
import time
from datetime import datetime
from functools import wraps
from flask import (
    Blueprint, render_template, request, redirect,
    url_for, session, flash, abort, g, jsonify
)
from werkzeug.security import check_password_hash
from services.database_service import query_db, execute_db
from services.audit_service import log_audit
from services.notification_service import (
    archive_notification,
    broadcast_notification,
    delete_notification,
    get_unread_count,
    get_user_notifications,
    mark_all_as_read,
    mark_as_read,
    unarchive_notification,
)
from services.site_settings_service import (
    get_landing_achievements,
    get_landing_programs,
    get_owner_banks,
    get_site_settings,
    save_landing_achievements,
    save_landing_programs,
    save_owner_banks,
    save_site_settings,
)

auth_bp = Blueprint("auth", __name__)

def generate_csrf_token():

    if "_csrf_token" not in session:
        session["_csrf_token"] = secrets.token_hex(24)
    return session["_csrf_token"]

def validate_csrf():

    token = request.form.get("csrf_token") or request.headers.get("X-CSRF-Token")
    expected = session.get("_csrf_token")
    if not token or not expected or not secrets.compare_digest(str(token), str(expected)):
        abort(400, description="Token CSRF tidak valid atau telah kedaluwarsa. Silakan muat ulang halaman.")

def login_required(f):

    @wraps(f)
    def decorated_function(*args, **kwargs):
        if "user_id" not in session:
            flash("Silakan masuk terlebih dahulu untuk mengakses halaman ini.", "warning")
            return redirect(url_for("auth.login", next=request.url))

        user = query_db("SELECT id, is_active FROM users WHERE id = ?", (session["user_id"],), one=True)
        if not user or not user["is_active"]:
            session.clear()
            flash("Sesi login Anda telah kedaluwarsa atau akun tidak ditemukan. Silakan masuk kembali.", "warning")
            return redirect(url_for("auth.login"))

        return f(*args, **kwargs)
    return decorated_function

def role_required(*allowed_roles):

    def decorator(f):
        @wraps(f)
        def decorated_function(*args, **kwargs):
            if "user_id" not in session:
                flash("Silakan masuk terlebih dahulu.", "warning")
                return redirect(url_for("auth.login"))
            user_role = session.get("role")
            if user_role not in allowed_roles:
                abort(403, description="Akses ditolak. Anda tidak memiliki izin untuk mengakses fitur ini.")
            return f(*args, **kwargs)
        return decorated_function
    return decorator

def get_role_dashboard_url(role):

    mapping = {
        "admin": "admin.dashboard",
        "owner": "owner.dashboard",
        "mentor": "mentor.dashboard",
        "parent": "parent.dashboard"
    }
    return url_for(mapping.get(role, "auth.login"))

_ROLE_LABELS = {
    "admin": "Admin",
    "owner": "Owner",
    "mentor": "Mentor",
    "parent": "Orang Tua",
}

@auth_bp.route("/")
@auth_bp.route("/landing")
def index():
    role = session.get("role") if "user_id" in session else None
    if session.get("is_developer") and not role:
        dashboard_url = url_for("developer.dashboard")
        role_label = "Developer"
    else:
        dashboard_url = get_role_dashboard_url(role) if role else None
        role_label = _ROLE_LABELS.get(role) if role else None

    try:
        st_count_row = query_db("SELECT COUNT(*) as c FROM students WHERE status = 'aktif'", one=True)
        m_count_row = query_db("SELECT COUNT(*) as c FROM mentors WHERE status = 'aktif'", one=True)
        p_count_row = query_db("SELECT COUNT(*) as c FROM programs WHERE status = 'aktif'", one=True)
        st_count = st_count_row["c"] if st_count_row else 0
        m_count = m_count_row["c"] if m_count_row else 0
        p_count = p_count_row["c"] if p_count_row else 0

        att_stat = query_db("SELECT COUNT(*) as total, SUM(CASE WHEN status = 'hadir' THEN 1 ELSE 0 END) as hadir FROM attendance", one=True)
        satisfaction_rate = 98
        if att_stat and att_stat["total"] and att_stat["total"] > 0:
            satisfaction_rate = max(90, min(100, round((att_stat["hadir"] / att_stat["total"]) * 100)))

        real_programs = query_db("SELECT id, name, description FROM programs WHERE status = 'aktif' ORDER BY id ASC LIMIT 4")
    except Exception:
        st_count, m_count, p_count, satisfaction_rate, real_programs = 0, 0, 0, 98, []

    return render_template(
        "landing.html",
        student_count=st_count,
        mentor_count=m_count,
        program_count=p_count,
        satisfaction_rate=satisfaction_rate,
        programs=real_programs,
        dashboard_url=dashboard_url,
        role_label=role_label,
        landing_achievements=get_landing_achievements(),
        landing_programs=get_landing_programs(),
    )

def _is_android_request():
    ua = (request.headers.get("User-Agent") or "").lower()
    ch_platform = (request.headers.get("Sec-CH-UA-Platform") or "").lower()
    client_platform = (request.form.get("client_platform") or request.args.get("client_platform") or "").strip().lower()
    return "android" in ua or "android" in ch_platform or client_platform == "android"

_LOGIN_LOCKOUT_STEPS = (0, 0, 0, 1, 2, 5, 15)
_LOGIN_FAILURES = {}

def _normalize_username(raw):
    return re.sub(r"\s+", "_", (raw or "").strip().lower())

def _get_lockout_state(client_ip):
    rec = _LOGIN_FAILURES.get(client_ip)
    if not rec:
        return 0, 0
    now = time.time()
    rem = int(rec.get("locked_until", 0) - now)
    if rem > 0:
        return rec.get("fails", 0), rem
    return rec.get("fails", 0), 0

def _record_login_failure(client_ip):
    now = time.time()
    rec = _LOGIN_FAILURES.get(client_ip) or {"fails": 0, "locked_until": 0}
    fails = rec["fails"] + 1
    idx = min(fails - 1, len(_LOGIN_LOCKOUT_STEPS) - 1)
    lock_minutes = _LOGIN_LOCKOUT_STEPS[idx]
    locked_until = now + (lock_minutes * 60) if lock_minutes > 0 else 0
    _LOGIN_FAILURES[client_ip] = {"fails": fails, "locked_until": locked_until}
    return fails, lock_minutes

def _clear_login_failures(client_ip):
    _LOGIN_FAILURES.pop(client_ip, None)

@auth_bp.route("/login", methods=["GET", "POST"])
def login():
    if "user_id" in session:
        if _is_android_request():
            return redirect(get_role_dashboard_url(session.get("role")))
        return redirect(url_for("auth.index"))

    if request.method == "POST":

        validate_csrf()

        client_ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "local").split(",")[0].strip()
        prev_fails, rem_secs = _get_lockout_state(client_ip)
        if rem_secs > 0:
            rem_mins = max(1, (rem_secs + 59) // 60)
            lockout_info = {
                "minutes": rem_mins,
                "seconds": rem_secs,
                "contact_admin": prev_fails >= 5,
            }
            flash(f"Terlalu banyak percobaan login. Coba lagi dalam {rem_mins} menit.", "danger")
            return render_template("login.html", login_lockout=lockout_info)

        username = request.form.get("username", "").strip()
        password = request.form.get("password", "").strip()

        if not username or not password:
            flash("Mohon masukkan ID pengguna dan password.", "danger")
            return render_template("login.html")

        norm_username = _normalize_username(username)

        from config import Config
        dev_user = getattr(Config, "DEVELOPER_USERNAME", "developer")
        dev_pass = getattr(Config, "DEVELOPER_PASSWORD", "Developer*1")
        if secrets.compare_digest(norm_username, _normalize_username(dev_user)) and secrets.compare_digest(password, dev_pass):
            _clear_login_failures(client_ip)
            session.clear()
            session["is_developer"] = True
            session["developer_username"] = dev_user
            session["developer_login_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            session["_csrf_token"] = secrets.token_hex(24)
            log_audit(
                user_id=None,
                user_name=f"dev:{dev_user}",
                action_type="DEVELOPER_LOGIN",
                target_entity="developer_session",
                target_id=dev_user,
                details=f"Developer {dev_user} berhasil login via /login.",
                ip_address=request.remote_addr,
                module_name="Developer",
            )
            return redirect(url_for("developer.dashboard"))

        user = query_db(
            "SELECT * FROM users WHERE REPLACE(LOWER(username), ' ', '_') = ?",
            (norm_username,),
            one=True,
        )

        if not user or not check_password_hash(user["password_hash"], password):
            fails, lock_minutes = _record_login_failure(client_ip)
            lockout_info = None
            if lock_minutes > 0:
                lockout_info = {
                    "minutes": lock_minutes,
                    "seconds": lock_minutes * 60,
                    "contact_admin": fails >= 5,
                }
                flash(f"ID Pengguna atau password salah. Akun dikunci sementara {lock_minutes} menit.", "danger")
            else:
                flash("ID Pengguna atau password salah. Silakan periksa kembali.", "danger")
            return render_template("login.html", login_lockout=lockout_info)

        if user["role"] not in ("admin", "owner", "mentor", "parent"):
            flash("Akses sistem tidak dikenali. Silakan hubungi pengelola DESI PRIVATE.", "warning")
            return render_template("login.html")

        if not user["is_active"]:
            flash("Akun Anda telah dinonaktifkan oleh administrator. Silakan hubungi pengelola DESI PRIVATE.", "danger")
            return render_template("login.html")

        _clear_login_failures(client_ip)

        session.clear()
        session["user_id"] = user["id"]
        session["username"] = user["username"]
        session["role"] = user["role"]
        session["full_name"] = user["full_name"]
        session["_csrf_token"] = secrets.token_hex(24)

        if user["role"] == "mentor":
            mentor_rec = query_db("SELECT id FROM mentors WHERE user_id = ?", (user["id"],), one=True)
            if mentor_rec:
                session["mentor_id"] = mentor_rec["id"]
        elif user["role"] == "parent":
            parent_rec = query_db("SELECT id FROM parents WHERE user_id = ?", (user["id"],), one=True)
            if parent_rec:
                session["parent_id"] = parent_rec["id"]

        log_audit(
            user["id"],
            user["username"],
            "LOGIN",
            "users",
            user["id"],
            f"Pengguna {user['username']} ({user['role']}) berhasil masuk ke sistem.",
            request.remote_addr
        )

        is_android = _is_android_request()
        next_url = request.args.get("next")
        if next_url and next_url.startswith("/") and not next_url.startswith("//") and "\\" not in next_url:
            if not (is_android and next_url in ("/", "/landing")):
                return redirect(next_url)
        if is_android:
            return redirect(get_role_dashboard_url(user["role"]))
        return redirect(url_for("auth.index"))

    return render_template("login.html")

@auth_bp.route("/logout", methods=["GET", "POST"])
def logout():

    u_id = session.get("user_id")
    u_name = session.get("username")
    if u_id:
        log_audit(u_id, u_name, "LOGOUT", "users", u_id, f"Pengguna {u_name} keluar dari sistem.", request.remote_addr)
    session.clear()
    return redirect("/")

_NOTIF_MONTHS = ("", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")

def _format_notif_date(date_val):
    if not date_val:
        return "-"
    try:
        dt = date_val if isinstance(date_val, datetime) else datetime.strptime(str(date_val).split(" ")[0], "%Y-%m-%d")
        return f"{dt.day} {_NOTIF_MONTHS[dt.month]} {dt.year}"
    except Exception:
        return str(date_val)

def _serialize_notif_rows(rows):
    items = []
    for r in rows:
        raw_ref = r["reference_url"] or ""
        is_archived = str(raw_ref).startswith("archived|")
        ref = raw_ref[len("archived|"):] if is_archived else raw_ref
        if not ref or str(ref).startswith("patch:"):
            ref = None
        items.append({
            "id": r["id"],
            "title": r["title"],
            "message": r["message"],
            "type": r["type"] or "info",
            "is_archived": is_archived,
            "is_read": bool(r["is_read"]),
            "reference_url": ref,
            "created_at_label": _format_notif_date(r["created_at"]),
        })
    return items

@auth_bp.route("/api/notifications", methods=["GET"])
@login_required
def api_notifications_list():
    uid = session["user_id"]
    active_rows = get_user_notifications(uid, limit=30, archived=False)
    archived_rows = get_user_notifications(uid, limit=30, archived=True)
    return jsonify({
        "notifications": _serialize_notif_rows(active_rows),
        "archived_notifications": _serialize_notif_rows(archived_rows),
        "archived_count": len(archived_rows),
        "unread_count": get_unread_count(uid),
        "can_create": session.get("role") in ("admin", "owner"),
    })

@auth_bp.route("/api/notifications/<int:notification_id>/archive", methods=["POST"])
@login_required
def api_notification_archive(notification_id):
    validate_csrf()
    uid = session["user_id"]
    archive_notification(notification_id, uid)
    return jsonify({"success": True, "unread_count": get_unread_count(uid)})

@auth_bp.route("/api/notifications/<int:notification_id>/unarchive", methods=["POST"])
@login_required
def api_notification_unarchive(notification_id):
    validate_csrf()
    uid = session["user_id"]
    unarchive_notification(notification_id, uid)
    return jsonify({"success": True, "unread_count": get_unread_count(uid)})

@auth_bp.route("/api/notifications/<int:notification_id>/read", methods=["POST"])
@login_required
def api_notification_read(notification_id):
    validate_csrf()
    uid = session["user_id"]
    mark_as_read(notification_id, uid)
    return jsonify({"success": True, "unread_count": get_unread_count(uid)})

@auth_bp.route("/api/notifications/read-all", methods=["POST"])
@login_required
def api_notifications_read_all():
    validate_csrf()
    uid = session["user_id"]
    mark_all_as_read(uid)
    return jsonify({"success": True, "unread_count": 0})

@auth_bp.route("/api/notifications/<int:notification_id>/delete", methods=["POST"])
@login_required
def api_notification_delete(notification_id):
    validate_csrf()
    uid = session["user_id"]
    delete_notification(notification_id, uid)
    return jsonify({"success": True, "unread_count": get_unread_count(uid)})

@auth_bp.route("/api/notifications/create", methods=["POST"])
@login_required
def api_notification_create():
    validate_csrf()
    if session.get("role") not in ("admin", "owner"):
        return jsonify({"success": False, "error": "Akses ditolak."}), 403
    title = (request.form.get("title") or "").strip()
    message = (request.form.get("message") or "").strip()
    target = (request.form.get("target") or "all").strip().lower()
    if not title or not message:
        return jsonify({"success": False, "error": "Judul dan isi notifikasi wajib diisi."}), 400
    sent_count = broadcast_notification(title[:120], message[:500], target_role=target)
    uid = session["user_id"]
    return jsonify({
        "success": True,
        "sent_count": sent_count,
        "unread_count": get_unread_count(uid),
    })

@auth_bp.route("/settings/site", methods=["GET", "POST"])
@login_required
def site_settings_page():
    if session.get("role") not in ("admin", "owner"):
        abort(403, description="Akses ditolak.")
    if request.method == "POST":
        validate_csrf()
        save_site_settings(
            {
                "brand_name": request.form.get("brand_name"),
                "whatsapp_number": request.form.get("whatsapp_number"),
                "instagram_handle": request.form.get("instagram_handle"),
                "operational_hours": request.form.get("operational_hours"),
                "location_text": request.form.get("location_text"),
                "default_bill_amount": request.form.get("default_bill_amount"),
                "app_version": request.form.get("app_version"),
            },
            session["user_id"],
            session["username"],
            request.remote_addr
        )
        flash("Pengaturan website berhasil disimpan.", "success")
        return redirect(url_for("auth.site_settings_page"))
    return render_template("shared/site_settings.html", settings=get_site_settings())

@auth_bp.route("/settings/bank-accounts", methods=["POST"])
@login_required
def manage_bank_accounts():
    validate_csrf()
    if session.get("role") not in ("admin", "owner"):
        abort(403, description="Akses ditolak.")
    action = (request.form.get("action") or "update").strip().lower()
    bank_id = (request.form.get("bank_id") or "").strip()
    channel = (request.form.get("channel") or "").strip()[:80]
    account_number = (request.form.get("account_number") or "").strip()[:60]
    account_name = (request.form.get("account_name") or "").strip()[:120]
    banks = list(get_owner_banks())

    if action == "add":
        if not channel or not account_number or not account_name:
            flash("Bank/E-Wallet, nomor rekening, dan atas nama wajib diisi.", "danger")
            return redirect(request.referrer or url_for("auth.site_settings_page"))
        banks.append({
            "channel": channel,
            "account_number": account_number,
            "account_name": account_name,
        })
        save_owner_banks(banks, session["user_id"], session["username"], request.remote_addr)
        flash("Rekening pembayaran baru berhasil ditambahkan.", "success")
    elif action == "delete":
        if len(banks) <= 1:
            flash("Minimal harus ada satu rekening pembayaran resmi.", "warning")
            return redirect(request.referrer or url_for("auth.site_settings_page"))
        next_banks = [b for b in banks if b["id"] != bank_id]
        if len(next_banks) == len(banks):
            flash("Rekening tidak ditemukan.", "danger")
            return redirect(request.referrer or url_for("auth.site_settings_page"))
        save_owner_banks(next_banks, session["user_id"], session["username"], request.remote_addr)
        flash("Rekening pembayaran berhasil dihapus.", "success")
    else:
        if not channel or not account_number or not account_name:
            flash("Bank/E-Wallet, nomor rekening, dan atas nama wajib diisi.", "danger")
            return redirect(request.referrer or url_for("auth.site_settings_page"))
        updated = False
        for b in banks:
            if b["id"] == bank_id or (not bank_id and not updated):
                b["channel"] = channel
                b["bank_name"] = channel
                b["account_number"] = account_number
                b["account_name"] = account_name
                updated = True
                break
        if not updated:
            banks.append({
                "channel": channel,
                "account_number": account_number,
                "account_name": account_name,
            })
        save_owner_banks(banks, session["user_id"], session["username"], request.remote_addr)
        flash("Rekening pembayaran berhasil diperbarui.", "success")

    return redirect(request.referrer or url_for("auth.site_settings_page"))

@auth_bp.route("/api/landing/achievements", methods=["POST"])
@login_required
def api_save_landing_achievements():
    validate_csrf()
    if session.get("role") not in ("admin", "owner"):
        return jsonify({"success": False, "error": "Akses ditolak."}), 403
    payload = request.get_json(silent=True) or {}
    saved = save_landing_achievements(payload, session["user_id"], session["username"], request.remote_addr)
    return jsonify({"success": True, "state": saved})

@auth_bp.route("/api/landing/programs", methods=["POST"])
@login_required
def api_save_landing_programs():
    validate_csrf()
    if session.get("role") not in ("admin", "owner"):
        return jsonify({"success": False, "error": "Akses ditolak."}), 403
    payload = request.get_json(silent=True) or {}
    saved = save_landing_programs(payload, session["user_id"], session["username"], request.remote_addr)
    return jsonify({"success": True, "state": saved})
