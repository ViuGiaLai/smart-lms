"""Cấu hình pytest: cho phép import package `app` của backend khi chạy `pytest tests/`."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from sqlalchemy.engine import make_url

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def pytest_configure(config):
    # These suites commit data across multiple API requests. Never fall back
    # to the application's .env even when the test flag was set by mistake.
    if os.getenv("LMS_QA_DATABASE") != "1":
        return
    target = os.environ.get("DATABASE_URL")
    if target:
        url = make_url(target)
        if (url.host in {"localhost", "127.0.0.1", "::1"}
                and (url.database or "").endswith(("_qa", "_test"))
                and not url.query):
            return
    raise pytest.UsageError("Kiểm thử ghi dữ liệu cần DATABASE_URL cục bộ riêng với tên DB kết thúc bằng _qa hoặc _test.")
