"""
DESI PRIVAT - Auth Blueprint & Access Control
Mengelola login, logout, session aman, proteksi CSRF,
serta pembatasan hak akses berbasis role (Admin, Pemilik, Mentor, Orang Tua).
"""
import secrets
from functools import wraps
from flask import (
    Blueprint, render_template, request, redirect,
    url_for, session, flash, abort, g
)
from werkzeug.security import check_password_hash
from services.database_service import query_db, execute_db
from services.audit_service import log_audit

auth_bp = Blueprint("auth", __name__)

def generate_csrf_token():
    """Membuat atau mengambil token CSRF dari session."""
    if "_csrf_token" not in session:
        session["_csrf_token"] = secrets.token_hex(24)
    return session["_csrf_token"]

def validate_csrf():
    """Memvalidasi token CSRF pada permintaan form POST."""
    token = request.form.get("csrf_token") or request.headers.get("X-CSRF-Token")
    expected = session.get("_csrf_token")
    if not token or not expected or not secrets.compare_digest(str(token), str(expected)):
        abort(400, description="Token CSRF tidak valid atau telah kedaluwarsa. Silakan muat ulang halaman.")

def login_required(f):
    """Dekorator untuk memastikan pengguna telah login dan akun masih valid di database."""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if "user_id" not in session:
            flash("Silakan masuk terlebih dahulu untuk mengakses halaman ini.", "warning")
            return redirect(url_for("auth.login", next=request.url))

        # Validasi apakah user di session benar-benar masih ada dan aktif di database
        user = query_db("SELECT id, is_active FROM users WHERE id = ?", (session["user_id"],), one=True)
        if not user or not user["is_active"]:
            session.clear()
            flash("Sesi login Anda telah kedaluwarsa atau akun tidak ditemukan. Silakan masuk kembali.", "warning")
            return redirect(url_for("auth.login"))

        return f(*args, **kwargs)
    return decorated_function

def role_required(*allowed_roles):
    """Dekorator otorisasi ketat di sisi backend berdasarkan role pengguna."""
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
    """Mengarahkan pengguna ke dashboard yang sesuai dengan rolenya."""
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
    )

@auth_bp.route("/login", methods=["GET", "POST"])
def login():
    if "user_id" in session:
        return redirect(url_for("auth.index"))

    if request.method == "POST":
        # Validasi CSRF
        validate_csrf()

        username = request.form.get("username", "").strip()
        password = request.form.get("password", "").strip()

        if not username or not password:
            flash("Mohon masukkan ID pengguna dan password.", "danger")
            return render_template("login.html")

        # Ambil user dari database (case-insensitive)
        user = query_db("SELECT * FROM users WHERE LOWER(username) = LOWER(?)", (username,), one=True)

        if not user:
            flash("ID Pengguna atau password salah. Silakan periksa kembali.", "danger")
            return render_template("login.html")

        # Cek kata sandi menggunakan hash yang aman
        if not check_password_hash(user["password_hash"], password):
            flash("ID Pengguna atau password salah. Silakan periksa kembali.", "danger")
            return render_template("login.html")

        if user["role"] not in ("admin", "owner", "mentor", "parent"):
            flash("Akses sistem tidak dikenali. Silakan hubungi pengelola DESI PRIVAT.", "warning")
            return render_template("login.html")

        if not user["is_active"]:
            flash("Akun Anda telah dinonaktifkan oleh administrator. Silakan hubungi pengelola DESI PRIVAT.", "danger")
            return render_template("login.html")

        # Inisialisasi session aman
        session.clear()
        session["user_id"] = user["id"]
        session["username"] = user["username"]
        session["role"] = user["role"]
        session["full_name"] = user["full_name"]
        session["_csrf_token"] = secrets.token_hex(24)

        # Ambil referensi entitas spesifik sesuai role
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

        flash(f"Selamat datang kembali, {user['full_name']}!", "success")
        next_url = request.args.get("next")
        if next_url and next_url.startswith("/") and not next_url.startswith("//") and "\\" not in next_url:
            return redirect(next_url)
        return redirect(url_for("auth.index"))

    return render_template("login.html")

@auth_bp.route("/logout", methods=["GET", "POST"])
def logout():
    """Mengakhiri sesi pengguna."""
    u_id = session.get("user_id")
    u_name = session.get("username")
    if u_id:
        log_audit(u_id, u_name, "LOGOUT", "users", u_id, f"Pengguna {u_name} keluar dari sistem.", request.remote_addr)
    session.clear()
    flash("Anda telah berhasil keluar dari sistem DESI PRIVAT.", "info")
    return redirect(url_for("auth.login"))
