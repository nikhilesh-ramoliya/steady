#!/usr/bin/env python3
"""Tiny static dev server for Steady (stdlib only).

Same as `python3 -m http.server`, but with a larger listen backlog. The stock
server queues only 5 connections, so a browser loading ~40 ES modules in
parallel on a cold start can get "connection reset" errors and a blank page.

Usage:  python3 tools/serve.py [port]      (default 8080, serves the app folder)
"""
import functools
import http.server
import os
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".webmanifest": "application/manifest+json",
        ".svg": "image/svg+xml",
    }

    def end_headers(self):
        # Let the service worker do the caching; avoid stale files while developing.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    handler = functools.partial(Handler, directory=root)
    with Server(("", port), handler) as httpd:
        print(f"Steady: http://localhost:{port}/  (Ctrl+C to stop)")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
