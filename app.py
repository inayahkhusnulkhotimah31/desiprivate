"""
DESI PRIVAT - Aplikasi Utama Flask
Sistem Informasi Manajemen Tempat Les Privat
"""
import os
from datetime import datetime
from flask import Flask, render_template, session, g, request
from markupsafe import escape
from config import Config, config_by_name
from services.database_service import close_db, init_db, seed_initial_data, query_db
from services.notification_service import get_unread_count
from services.whatsapp_service import create_whatsapp_link
from routes.auth import auth_bp, generate_csrf_token
from routes.admin import admin_bp
from routes.owner import owner_bp
from routes.mentor import mentor_bp
from routes.parent import parent_bp
from routes.developer import developer_bp
from services.icon_service import render_icon

def create_app(config_class=None):
    """Application factory untuk DESI PRIVAT."""
    if config_class is None:
        env = os.getenv("FLASK_ENV", "production" if os.getenv("ENV") == "production" else "development")
        config_class = config_by_name.get(env, Config)

    app = Flask(__name__)
    app.config.from_object(config_class)

    with app.app_context():
        try:
            init_db()
            seed_initial_data()
        except Exception as e:
            app.logger.warning(f"Database auto-init warning: {e}")

    # Daftarkan teardown database
    app.teardown_appcontext(close_db)

    # Alias rute serverless Vercel /api/index
    @app.route('/api/index')
    @app.route('/api')
    def vercel_entry_alias():
        from flask import redirect, url_for
        return redirect(url_for('auth.login'))

    # Sinkronisasi Database Otomatis Antar Perangkat via Supabase Cloud
    @app.before_request
    def before_request_cloud_sync():
        if request.endpoint == "static":
            return
        if getattr(Config, "IS_VERCEL", False) and not getattr(Config, "TESTING", False):
            try:
                from services.cloud_sync_service import sync_from_cloud
                sync_from_cloud()
            except Exception as e:
                app.logger.debug(f"Cloud sync pull skipped: {e}")

    @app.after_request
    def after_request_cloud_sync(response):
        if request.endpoint == "static":
            return response
        if getattr(Config, "IS_VERCEL", False) and not getattr(Config, "TESTING", False):
            try:
                from services.cloud_sync_service import sync_to_cloud
                sync_to_cloud()
            except Exception as e:
                app.logger.debug(f"Cloud sync push skipped: {e}")
        return response

    # Daftarkan Blueprint Routes
    app.register_blueprint(auth_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(owner_bp)
    app.register_blueprint(mentor_bp)
    app.register_blueprint(parent_bp)
    app.register_blueprint(developer_bp)

    # Endpoint Terproteksi untuk Dokumentasi Foto Sesi Belajar (Langkah 3)
    @app.route("/uploads/session_photos/<path:filename>")
    def serve_session_photo(filename):
        from werkzeug.utils import secure_filename
        from flask import abort, send_from_directory, session
        import os

        # 1. Autentikasi: pengguna wajib login
        if "user_id" not in session:
            abort(401)

        safe_name = secure_filename(filename)
        if safe_name != filename:
            abort(400)

        role = session.get("role")
        user_id = session.get("user_id")

        # 2. Otorisasi Role:
        # Admin dan Owner memiliki hak penuh untuk verifikasi & audit
        if role in ("admin", "owner"):
            folder = os.path.join(app.root_path, "uploads", "session_photos")
            return send_from_directory(folder, safe_name)

        # Mentor hanya dapat melihat foto dari sesi siswa yang diajar oleh dirinya
        if role == "mentor":
            mentor = query_db("SELECT id FROM mentors WHERE user_id = ?", (user_id,), one=True)
            if mentor:
                allowed = query_db(
                    "SELECT id FROM attendance WHERE documentation_photo = ? AND mentor_id = ?",
                    (safe_name, mentor["id"]),
                    one=True
                )
                if allowed:
                    folder = os.path.join(app.root_path, "uploads", "session_photos")
                    return send_from_directory(folder, safe_name)

        # Akun Orang Tua (Parent) dan pengguna umum diblokir demi privasi siswa
        abort(403)

    # Registrasi Sistem SVG Icon Helper
    app.jinja_env.globals["icon"] = render_icon
    app.jinja_env.globals["svg_icon"] = render_icon
    app.template_filter("svg_icon")(render_icon)

    def format_wa_billing_url(phone, student_name, amount):
        try:
            amt = float(amount or 0)
        except (ValueError, TypeError):
            amt = 0.0
        nominal_str = f"{amt:,.0f}".replace(",", ".")

        message = (
            "Assalamu'alaikum, selamat malam Bapak/Ibu.\n\n"
            f"Kami dari Admin DESI PRIVAT ingin menginformasikan bahwa periode pembelajaran Ananda *{student_name}* telah memasuki periode selanjutnya.\n\n"
            f"Sehubungan dengan hal tersebut, kami ingin mengingatkan Bapak/Ibu terkait pembayaran biaya les untuk periode berikutnya sebesar *Rp{nominal_str}*.\n\n"
            "Pembayaran dapat dilakukan melalui transfer ke rekening resmi berikut:\n"
            f"• Bank: *{Config.OWNER_BANK_CHANNEL} ({Config.OWNER_BANK_NAME})*\n"
            f"• No. Rekening: *{Config.OWNER_BANK_ACCOUNT_NUMBER}*\n"
            f"• Atas Nama: *{Config.OWNER_BANK_ACCOUNT_NAME}*\n\n"
            "Mohon kesediaannya untuk melakukan pembayaran agar kegiatan pembelajaran Ananda pada periode selanjutnya dapat terus berjalan dengan lancar.\n\n"
            "Jika sudah melakukan pembayaran, Bapak/Ibu dapat mengabaikan pesan ini dan mengirimkan bukti pembayaran kepada admin.\n\n"
            "Terima kasih atas perhatian dan kerja samanya.\n\n"
            "Salam,\n"
            "*Admin DESI PRIVAT*"
        )
        return create_whatsapp_link(phone, message) or ""

    app.jinja_env.globals["wa_billing_url"] = format_wa_billing_url

    # Context Processor untuk Template Jinja2
    @app.context_processor
    def inject_global_data():
        user = None
        unread_count = 0
        if "user_id" in session:
            user = {
                "id": session.get("user_id"),
                "username": session.get("username"),
                "role": session.get("role"),
                "full_name": session.get("full_name")
            }
            try:
                unread_count = get_unread_count(session["user_id"])
            except Exception:
                unread_count = 0

        return {
            "current_user": user,
            "unread_count": unread_count,
            "csrf_token": generate_csrf_token,
            "app_name": "DESI PRIVAT",
            "current_year": datetime.now().year,
            "icon": render_icon,
            "svg_icon": render_icon,
            "owner_bank": {
                "bank_name": Config.OWNER_BANK_NAME,
                "channel": Config.OWNER_BANK_CHANNEL,
                "account_number": Config.OWNER_BANK_ACCOUNT_NUMBER,
                "account_name": Config.OWNER_BANK_ACCOUNT_NAME
            }
        }

    # Filter Jinja kustom dalam Bahasa Indonesia
    @app.template_filter("date_indo")
    def date_indo_filter(date_str):
        if not date_str:
            return "-"
        try:
            if isinstance(date_str, datetime):
                dt = date_str
            else:
                date_str = str(date_str).split(" ")[0]
                dt = datetime.strptime(date_str, "%Y-%m-%d")
            months = [
                "", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
                "Juli", "Agustus", "September", "Oktober", "November", "Desember"
            ]
            days = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]
            day_name = days[dt.weekday()]
            return f"{day_name}, {dt.day} {months[dt.month]} {dt.year}"
        except Exception:
            return str(date_str)

    @app.template_filter("status_badge")
    def status_badge_filter(status_code):
        labels = {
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
            "menunggu": ("Menunggu Koordinasi", "badge-warning")
        }
        text, css_class = labels.get(str(status_code).lower(), (str(status_code), "badge-secondary"))
        return f'<span class="badge {css_class}">{escape(text)}</span>'

    # Penanganan Error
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
    def server_error(error):
        return render_template("errors/500.html"), 500

    return app

app = create_app()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
