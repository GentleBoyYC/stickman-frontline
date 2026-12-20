"""Export standalone public/prologue.html to 1920x1080 30fps H.264 MP4 using Playwright + FFmpeg.
Prefers Playwright Chromium; automatically falls back to system Chrome/Edge if bundled Chromium isn't installed.
"""
import argparse
import base64
import functools
import http.server
import math
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from urllib.parse import quote


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def launch_browser(pw):
    try:
        return pw.chromium.launch(headless=True)
    except Exception:
        for ch in ("chrome", "msedge"):
            try:
                return pw.chromium.launch(headless=True, channel=ch)
            except Exception:
                continue
        raise


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path, nargs="?", default=Path("public/prologue.html"))
    parser.add_argument("--output", type=Path, default=Path("output/greystone_rain_prologue.mp4"))
    parser.add_argument("--duration", type=float, default=62.0)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--width", type=int, default=1920)
    parser.add_argument("--height", type=int, default=1080)
    parser.add_argument("--snapshot-dir", type=Path, help="Optional dir to save QA PNG frames instead of full video")
    parser.add_argument("--snapshot-times", type=str, default="23.0,26.05,31.8", help="Comma-separated seconds for snapshots")
    args = parser.parse_args()

    source = args.html.resolve()
    if not source.is_file():
        parser.error(f"HTML file missing: {source}")

    from playwright.sync_api import sync_playwright

    handler = functools.partial(QuietHandler, directory=str(source.parent))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        with sync_playwright() as pw:
            browser = launch_browser(pw)
            page = browser.new_page(viewport={"width": args.width, "height": args.height}, device_scale_factor=1)
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(f"http://127.0.0.1:{server.server_port}/{quote(source.name)}?export=1", wait_until="load")
            page.evaluate("document.fonts.ready")
            if not page.evaluate("typeof window.renderAt === 'function'"):
                raise RuntimeError("Missing window.renderAt(t)")

            if args.snapshot_dir:
                snap_dir = args.snapshot_dir.resolve()
                snap_dir.mkdir(parents=True, exist_ok=True)
                for ts in [float(x.strip()) for x in args.snapshot_times.split(",") if x.strip()]:
                    page.evaluate("async t => { await window.renderAt(t); }", ts)
                    if errors:
                        raise RuntimeError(errors[0])
                    out = snap_dir / f"frame_{ts:.2f}s.png"
                    page.screenshot(path=str(out))
                    print(f"Saved snapshot: {out}", flush=True)
                browser.close()
                return

            ffmpeg = shutil.which("ffmpeg")
            if not ffmpeg:
                parser.error("FFmpeg missing from PATH")

            output = args.output.resolve()
            output.parent.mkdir(parents=True, exist_ok=True)
            if output.exists():
                output.unlink()

            frame_count = math.ceil(args.duration * args.fps)
            with tempfile.TemporaryDirectory(prefix=".render-", dir=output.parent) as temp:
                temp_path = Path(temp)
                cmd = [
                    ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
                    "-f", "image2pipe", "-vcodec", "mjpeg", "-framerate", str(args.fps), "-i", "pipe:0",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "fast",
                    "-t", str(frame_count / args.fps), "-movflags", "+faststart",
                    str(temp_path / "video.mp4"),
                ]
                with (temp_path / "ffmpeg.log").open("w+b") as log:
                    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=log)
                    try:
                        for frame in range(frame_count):
                            b64 = page.evaluate(
                                "async t => { await window.renderAt(t); const c = document.getElementById('stage'); return c.toDataURL('image/jpeg', 0.94).slice(23); }",
                                frame / args.fps,
                            )
                            if errors:
                                raise RuntimeError("Browser error: " + errors[0])
                            proc.stdin.write(base64.b64decode(b64))
                            if frame % (args.fps * 5) == 0 or frame == frame_count - 1:
                                print(f"Rendering {frame + 1}/{frame_count} frames", flush=True)
                        proc.stdin.close()
                        code = proc.wait(timeout=180)
                        if code:
                            log.seek(0)
                            raise RuntimeError(log.read().decode("utf-8", errors="replace"))
                    finally:
                        if proc.poll() is None:
                            proc.kill()
                            proc.wait()
                        if proc.stdin and not proc.stdin.closed:
                            proc.stdin.close()
                shutil.move(str(temp_path / "video.mp4"), str(output))
            browser.close()
            print(f"Exported MP4: {output}", flush=True)
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
