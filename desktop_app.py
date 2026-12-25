import os
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import webview


HOST = "127.0.0.1"
PORT = 5173


def application_dist() -> Path:
    bundle_root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    dist = bundle_root / "dist"
    index = dist / "index.html"
    if not index.is_file():
        raise FileNotFoundError(f"Built application not found: {index}")
    return dist


def main() -> None:
    if sys.platform.startswith("linux"):
        os.environ["WEBKIT_DISABLE_DMABUF_RENDERER"] = "1"

    bundle_root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    icon_directory = (
        bundle_root / "assets"
        if getattr(sys, "frozen", False)
        else bundle_root / "build" / "icons"
    )
    icon = icon_directory / ("app.ico" if sys.platform == "win32" else "app.png")
    if not icon.is_file():
        raise FileNotFoundError(f"Built application icon not found: {icon}")

    handler = partial(
        SimpleHTTPRequestHandler,
        directory=str(application_dist()),
    )
    server = ThreadingHTTPServer((HOST, PORT), handler)
    server_thread = threading.Thread(target=server.serve_forever, daemon=True)
    server_thread.start()

    try:
        webview.create_window(
            "LPC Spritesheet Character Generator",
            f"http://{HOST}:{PORT}/",
        )
        webview.start(
            gui="edgechromium" if sys.platform == "win32" else "gtk",
            icon=str(icon),
            private_mode=False,
        )
    finally:
        server.shutdown()
        server.server_close()
        server_thread.join(timeout=5)


if __name__ == "__main__":
    main()
