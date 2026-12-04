import os
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

os.environ["VERCEL"] = "1"

from app import create_app

_raw_app = create_app()


class SafeWSGIHandler:
    def __init__(self, wsgi_app):
        self.wsgi_app = wsgi_app

    def __call__(self, environ, start_response):
        try:
            original_path = environ.get("HTTP_X_FORWARDED_URI") or environ.get("HTTP_X_VERCEL_MATCHED_PATH")
            if original_path:
                environ["PATH_INFO"] = original_path.split("?")[0]
            elif environ.get("PATH_INFO") in ("/api/index", "/api/index.py", "/api"):
                environ["PATH_INFO"] = "/"
            return self.wsgi_app(environ, start_response)
        except Exception:
            import traceback
            print("WSGI Serverless Exception:", traceback.format_exc(), file=sys.stderr)
            start_response("302 Found", [("Location", "/login")])
            return []


app = SafeWSGIHandler(_raw_app)
handler = app

if __name__ == "__main__":
    _raw_app.run()
