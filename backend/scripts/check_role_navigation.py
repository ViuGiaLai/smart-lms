"""Check local Chrome navigation with temporary LMS accounts; run from backend."""
import asyncio
import json
import os
import subprocess
import tempfile
from pathlib import Path
from uuid import uuid4

import httpx
import websockets
from sqlalchemy import delete

from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.models.user import User, UserRole

ROOT = "http://127.0.0.1:3000"
HOMES = {"student": "/dashboard", "instructor": "/instructor-dashboard", "admin": "/admin-dashboard"}


class Tab:
    def __init__(self, socket):
        self.socket = socket
        self.serial = 0

    async def call(self, method, **params):
        self.serial += 1
        await self.socket.send(json.dumps({"id": self.serial, "method": method, "params": params}))
        while True:
            message = json.loads(await asyncio.wait_for(self.socket.recv(), timeout=25))
            if message.get("id") == self.serial:
                if "error" in message:
                    raise RuntimeError(method + " failed")
                return message["result"]

    async def evaluate(self, expression):
        result = await self.call("Runtime.evaluate", expression=expression, returnByValue=True)
        return result["result"].get("value")

    async def navigate(self, path):
        nav = await self.call("Page.navigate", url=ROOT + path)
        if nav.get("errorText"):
            raise RuntimeError(nav["errorText"])
        for _ in range(60):
            await asyncio.sleep(0.15)
            if await self.evaluate("document.readyState === 'complete' && location.origin === " + json.dumps(ROOT)):
                return
        raise TimeoutError(path)


async def check_role(tab, role, run_id):
    email = f"nav-{run_id}-{role}@example.invalid"
    async with AsyncSessionLocal.begin() as db:
        user = User(name="Navigation QA", email=email, role=UserRole(role), hashed_password="disabled")
        db.add(user)
        await db.flush()
        user_id = user.id
    try:
        token = create_access_token({"sub": str(user_id), "role": role})
        context = json.dumps({"id": str(user_id), "name": "Navigation QA", "fullName": "Navigation QA",
                              "email": email, "role": role, "isActive": True, "avatarUrl": None})
        await tab.navigate("/")
        await tab.evaluate("localStorage.clear();localStorage.setItem('accessToken'," + json.dumps(token)
                           + ");localStorage.setItem('currentUser'," + json.dumps(context)
                           + ");document.cookie=" + json.dumps("accessToken=" + token + "; path=/; SameSite=Lax"))
        await tab.navigate(HOMES[role])
        links = []
        for _ in range(50):
            links = await tab.evaluate("""Array.from(document.querySelectorAll('#workspace-navigation a[href]'),
                                       a => a.getAttribute('href')).filter(h => h.startsWith('/'))""")
            if links:
                break
            await asyncio.sleep(0.2)
        if not links:
            raise AssertionError(role + " sidebar did not load")
        failures = []
        for href in sorted(set(links)):
            await tab.navigate(href)
            await asyncio.sleep(0.3)
            state = await tab.evaluate("""({path:location.pathname, text404:document.title.startsWith('404'),
                overflow:document.documentElement.scrollWidth > window.innerWidth + 2})""")
            if state["text404"] or state["path"] != href.split("?")[0].split("#")[0] or state["overflow"]:
                failures.append((href, state))
        print(role, len(set(links)), "links", failures or "OK", flush=True)
        return failures
    finally:
        async with AsyncSessionLocal.begin() as db:
            await db.execute(delete(User).where(User.id == user_id, User.email == email))


async def main():
    chrome = Path(os.environ.get("PROGRAMFILES", "")) / "Google/Chrome/Application/chrome.exe"
    with tempfile.TemporaryDirectory(prefix="lms-nav-", ignore_cleanup_errors=True) as profile:
        process = subprocess.Popen([str(chrome), "--headless=new", "--disable-extensions", "--remote-debugging-port=0",
                                    "--user-data-dir=" + profile, "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            port_file = Path(profile) / "DevToolsActivePort"
            for _ in range(100):
                if port_file.exists():
                    break
                await asyncio.sleep(0.1)
            port = port_file.read_text().splitlines()[0]
            async with httpx.AsyncClient() as client:
                pages = (await client.get(f"http://127.0.0.1:{port}/json/list")).json()
            async with websockets.connect(next(p["webSocketDebuggerUrl"] for p in pages if p["type"] == "page"), max_size=8000000) as ws:
                tab = Tab(ws)
                failures = []
                for width in (1280, 390):
                    await tab.call("Emulation.setDeviceMetricsOverride", width=width, height=844, deviceScaleFactor=1, mobile=False)
                    for role in HOMES:
                        failures.extend(await check_role(tab, role, uuid4().hex))
                if failures:
                    raise SystemExit(1)
        finally:
            process.terminate()
            process.wait(timeout=15)


if __name__ == "__main__":
    asyncio.run(main())
