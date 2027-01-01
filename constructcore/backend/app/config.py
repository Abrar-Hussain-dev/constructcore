import os
from pathlib import Path

from dotenv import load_dotenv

# Read backend/.env (if present) so settings survive new terminals. Real environment variables win over the file.
load_dotenv(Path(__file__).resolve().parent.parent / ".env", override=False)

# SQLite by default so the project runs with zero setup.
# docker-compose / production set DATABASE_URL to PostgreSQL.
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./constructcore.db")
SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-me")
ACCESS_TOKEN_MINUTES = int(os.getenv("ACCESS_TOKEN_MINUTES", "480"))
SEED_DEMO = os.getenv("SEED_DEMO", "1") == "1"
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")
UPLOAD_DIR = os.getenv("UPLOAD_DIR", "./uploads")
MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "5"))

DEFAULT_SECRET_KEY = "dev-only-change-me"
