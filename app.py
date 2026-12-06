import json
import os
from datetime import datetime
from flask import Flask, Response, abort, redirect, render_template, request, send_from_directory, session, url_for
from markupsafe import escape
from werkzeug.utils import secure_filename
from config import Config, config_by_name
from services.cloud_sync_service import download_session_photo, sync_from_cloud, sync_to_cloud
from services.database_service import close_db, init_db, is_postgres, query_db, seed_initial_data
from services.icon_service import render_icon
from services.notification_service import get_unread_count, invalidate_unread_cache
from services.report_service import invalidate_dashboard_cache
from services.whatsapp_service import create_whatsapp_link, format_billing_wa_message
from routes.admin import admin_bp
from routes.auth import auth_bp, generate_csrf_token
from routes.developer import developer_bp
from routes.mentor import mentor_bp
from routes.owner import owner_bp
from routes.parent import parent_bp

_SKIP_SYNC_ENDPOINTS = {"static", "serve_session_photo", "auth.landing"}
_MONTHS_ID = ("", "Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember")
_DAYS_ID = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")
_STATUS_BADGES = {
    "aktif": ("Aktif", "badge-success"),
    "menunggu_validasi": ("Menunggu Validasi Pemilik", "badge-warning"),
    "nonaktif": ("Nonaktif", "badge-secondary"),
    "berhenti": ("Berhenti (Arsip)", "badge-warning"),
    "diarsipkan": ("Diarsipkan", "badge-warning"),
    "selesai": ("Selesai", "badge-info"),
    "draft": ("Draft", "badge-secondary"),
    "menunggu_konfirmasi_siswa": ("Menunggu Konfirmasi Siswa/Wali", "badge-warning"),
    "menunggu_persetujuan_admin": ("Menunggu Persetujuan Admin", "badge-info"),
    "disetujui": ("Resmi Disetujui", "badge-success"),
    "ditolak": ("Ditolak", "badge-danger"),
    "perlu_dijadwalkan_ulang": ("Perlu Dijadwalkan Ulang", "badge-warning"),
    "dibatalkan": ("Dibatalkan", "badge-danger"),
    "menunggu_konfirmasi": ("Menunggu Konfirmasi Mentor", "badge-warning"),
    "dikonfirmasi": ("Mentor Siap Mengajar", "badge-success"),
    "tidak_bisa": ("Mentor Berhalangan", "badge-danger"),
    "perlu_mentor_pengganti": ("Perlu Mentor Pengganti", "badge-danger"),
    "hadir": ("Hadir", "badge-success"),
    "izin": ("Izin", "badge-warning"),
    "tidak_hadir": ("Tidak Hadir (Alpa)", "badge-danger"),
    "bersedia": ("Bersedia", "badge-success"),
    "menunggu": ("Menunggu Koordinasi", "badge-warning"),
}

def create_app(config_class=None):
    if config_class is None:
        env = os.getenv("FLASK_ENV", "production" if os.getenv("ENV") == "production" else "development")
        config_class = config_by_name.get(env, Config)

    app = Flask(__name__)
    app.config.from_object(config_class)
    app.config.setdefault("SEND_FILE_MAX_AGE_DEFAULT", 31536000)

    with app.app_context():
        try:
            init_db()
            seed_initial_data()
        except Exception as e:
            app.logger.warning(f"Database auto-init warning: {e}")

    app.teardown_appcontext(close_db)

    @app.route("/api/index")
    @app.route("/api")
    def vercel_entry_alias():
        return redirect(url_for("auth.login"))

    @app.before_request
    def before_request_cloud_sync():
        if (
            request.endpoint in _SKIP_SYNC_ENDPOINTS
            or (request.endpoint == "auth.login" and request.method == "GET")
            or request.path.startswith("/static/")
            or request.path == "/favicon.ico"
        ):
            return
        if getattr(Config, "IS_VERCEL", False) and not getattr(Config, "TESTING", False) and not is_postgres():
            try:
                sync_from_cloud()
            except Exception as e:
                app.logger.debug(f"Cloud sync pull skipped: {e}")

    @app.after_request
    def after_request_cloud_sync(response):
        if request.endpoint == "static" or request.path.startswith("/static/"):
            response.headers.setdefault("Cache-Control", "public, max-age=31536000, immutable")
            return response
        if request.method != "GET":
            invalidate_dashboard_cache()
            invalidate_unread_cache()
            if getattr(Config, "IS_VERCEL", False) and not getattr(Config, "TESTING", False) and not is_postgres():
                try:
                    sync_to_cloud()
                except Exception as e:
                    app.logger.debug(f"Cloud sync push skipped: {e}")
        return response

    for bp in (auth_bp, admin_bp, owner_bp, mentor_bp, parent_bp, developer_bp):
        app.register_blueprint(bp)

    @app.route("/uploads/session_photos/<path:filename>")
    def serve_session_photo(filename):
        if "user_id" not in session:
            abort(401)
        safe_name = secure_filename(filename)
        if safe_name != filename:
            abort(400)

        role = session.get("role")
        base_upload_dir = "/tmp/uploads" if os.environ.get("VERCEL") else os.path.join(app.root_path, "uploads")
        folder = os.path.join(base_upload_dir, "session_photos")

        def _serve_photo():
            if os.path.isfile(os.path.join(folder, safe_name)):
                resp = send_from_directory(folder, safe_name)
                resp.headers["Cache-Control"] = "private, max-age=3600"
                return resp
            img_bytes, mime_type = download_session_photo(safe_name)
            if img_bytes:
                return Response(img_bytes, mimetype=mime_type or "image/jpeg", headers={"Cache-Control": "private, max-age=3600"})
            abort(404)

        if role in ("admin", "owner"):
            return _serve_photo()
        if role == "mentor":
            mentor = query_db("SELECT id FROM mentors WHERE user_id = ?", (session.get("user_id"),), one=True)
            if mentor and query_db("SELECT id FROM attendance WHERE documentation_photo = ? AND mentor_id = ?", (safe_name, mentor["id"]), one=True):
                return _serve_photo()
        abort(403)

    app.jinja_env.globals["icon"] = render_icon
    app.jinja_env.globals["svg_icon"] = render_icon
    app.template_filter("svg_icon")(render_icon)

    def format_wa_billing_url(phone, student_name, amount, bill_type="periode_berikutnya", period_number=None, program_name=None, parent_name=None):
        message = format_billing_wa_message(
            student_name=student_name,
            amount=amount,
            bill_type=bill_type,
            period_number=period_number,
            program_name=program_name,
            parent_name=parent_name,
        )
        return create_whatsapp_link(phone, message) or ""

    app.jinja_env.globals["wa_billing_url"] = format_wa_billing_url

    default_owner_bank = {
        "bank_name": Config.OWNER_BANK_NAME,
        "channel": Config.OWNER_BANK_CHANNEL,
        "account_number": Config.OWNER_BANK_ACCOUNT_NUMBER,
        "account_name": Config.OWNER_BANK_ACCOUNT_NAME,
    }
    bank_cache = {"data": None}

    def get_owner_bank_info():
        if bank_cache["data"] is not None:
            return bank_cache["data"]
        info = dict(default_owner_bank)
        try:
            row = query_db(
                "SELECT details FROM audit_logs WHERE action_type = 'UPDATE_OWNER_BANK' ORDER BY id DESC LIMIT 1",
                one=True
            )
            if row and row["details"]:
                parsed = json.loads(row["details"])
                if isinstance(parsed, dict):
                    for k in ("bank_name", "channel", "account_number", "account_name"):
                        val = (parsed.get(k) or "").strip()
                        if val:
                            info[k] = val
        except Exception:
            pass
        bank_cache["data"] = info
        return info

    app.config["INVALIDATE_BANK_CACHE"] = lambda: bank_cache.__setitem__("data", None)

    @app.context_processor
    def inject_global_data():
        user = None
        unread_count = 0
        if "user_id" in session:
            user = {
                "id": session.get("user_id"),
                "username": session.get("username"),
                "role": session.get("role"),
                "full_name": session.get("full_name"),
            }
            try:
                unread_count = get_unread_count(session["user_id"])
            except Exception:
                unread_count = 0

        return {
            "current_user": user,
            "unread_count": unread_count,
            "csrf_token": generate_csrf_token,
            "app_name": "DESI PRIVATE",
            "current_year": datetime.now().year,
            "icon": render_icon,
            "svg_icon": render_icon,
            "owner_bank": get_owner_bank_info(),
        }

    @app.template_filter("date_indo")
    def date_indo_filter(date_str):
        if not date_str:
            return "-"
        try:
            dt = date_str if isinstance(date_str, datetime) else datetime.strptime(str(date_str).split(" ")[0], "%Y-%m-%d")
            return f"{_DAYS_ID[dt.weekday()]}, {dt.day} {_MONTHS_ID[dt.month]} {dt.year}"
        except Exception:
            return str(date_str)

    @app.template_filter("status_badge")
    def status_badge_filter(status_code):
        text, css_class = _STATUS_BADGES.get(str(status_code).lower(), (str(status_code), "badge-secondary"))
        return f'<span class="badge {css_class}">{escape(text)}</span>'

    @app.errorhandler(400)
    def bad_request(error):
        return render_template("errors/400.html", description=error.description), 400

    @app.errorhandler(403)
    def forbidden(error):
        return render_template("errors/403.html", description=error.description), 403

    @app.errorhandler(404)
    def not_found(error):
        return render_template("errors/404.html"), 404

    @app.errorhandler(500)
    def internal_error(error):
        return render_template("errors/500.html"), 500

    return app

app = create_app()

if __name__ == "__main__":
    app.run(debug=True, host="127.0.0.1", port=5000)
