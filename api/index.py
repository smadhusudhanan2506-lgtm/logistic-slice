import os
import sys

# Ensure `backend/app` is importable as `app.*`
BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend"))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.main import app, init_database  # noqa: E402

# Defensive warm-start initialization for serverless runtimes without full lifespan dispatch
init_database()
