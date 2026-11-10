#!/bin/env python3
"""TEST ONLY — checks the authenticated-but-not-participant state renders the
explicit NoAccessPanel (no silent /home redirect) on the test server."""
import time
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    ctx = b.new_context(viewport={"width": 1280, "height": 940})
    pg = ctx.new_page()
    pg.goto("http://localhost:3101/", timeout=60000)
    pg.wait_for_load_state("domcontentloaded")
    pg.locator("input[type=email]").fill("third@example.com")
    pg.get_by_role("button", name="Sign in", exact=True).click(timeout=20000)
    for _ in range(50):
        if any(c["name"] == "next-auth.session-token" for c in pg.context.cookies()):
            break
        time.sleep(0.3)
    print("third@ (non-participant) session:", any(c["name"] == "next-auth.session-token" for c in pg.context.cookies()))
    pg.goto("http://localhost:3101/projects", timeout=60000)
    time.sleep(3)
    print("url stays on /projects:", pg.url.endswith("/projects"))
    print("panel explicite:", pg.get_by_text("This board is private.").count() == 1)
    print("nomme la session:", pg.get_by_text("third@example.com").count() >= 1)
    print("bouton switch:", pg.get_by_role("button", name="Sign out & switch account").count() == 1)
    pg.screenshot(path="docs/v2/projects/evidence/no-access-panel.png")
    b.close()
    print("PANEL CHECK DONE")
