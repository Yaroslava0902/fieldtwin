"""Точка входу: uvicorn app:app --port 8000"""

from agrozone.app import create_app

app = create_app()
