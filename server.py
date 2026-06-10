#!/usr/bin/env python3
from __future__ import annotations

import argparse
import base64
from datetime import datetime, timedelta, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import ssl
from typing import Any
from urllib import error, parse, request

import certifi


ROOT = Path(__file__).resolve().parent
DIST = ROOT / "viewer" / "dist"
DEFAULT_LOKI_URL = "https://loki-beetrap.interplaylab.io"


def load_dotenv(path: Path) -> None:
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip("\"'")
        os.environ.setdefault(key.strip(), value)


def normalize_record(
    timestamp_ns: str,
    stream: dict[str, Any],
    line: str,
) -> dict[str, Any]:
    try:
        parsed = json.loads(line)
        record = parsed if isinstance(parsed, dict) else {"message": line}
    except json.JSONDecodeError:
        record = {"message": line}

    timestamp = datetime.fromtimestamp(
        int(timestamp_ns) / 1_000_000_000,
        tz=timezone.utc,
    )
    return {
        "timestamp_ns": timestamp_ns,
        "timestamp": timestamp.isoformat(),
        "app": record.get("app") or stream.get("app") or "beetrap",
        "source": record.get("source") or stream.get("source") or "unknown",
        "event_type": record.get("event_type") or "unknown",
        "game_session_id": (
            record.get("game_session_id")
            or stream.get("game_session_id")
            or stream.get("session_id")
        ),
        "agent_session_id": record.get("agent_session_id"),
        "interaction_id": record.get("interaction_id"),
        "participant_id": (
            record.get("participant_id")
            or stream.get("participant_id")
            or stream.get("user")
        ),
        "message": record.get("message") or "",
        "data": record.get("data"),
        "raw": record,
    }


class LogViewerHandler(SimpleHTTPRequestHandler):
    server_version = "BeeTrapLogViewer/1.0"

    def __init__(self, *args: Any, **kwargs: Any):
        super().__init__(*args, directory=str(DIST), **kwargs)

    def do_GET(self) -> None:
        path = parse.urlparse(self.path).path
        if path == "/api/health":
            self._write_json(
                HTTPStatus.OK,
                {
                    "status": "ok",
                    "configured": bool(os.getenv("LOKI_PASSWORD")),
                    "loki_url": os.getenv("LOKI_URL", DEFAULT_LOKI_URL),
                },
            )
            return
        if path == "/api/logs":
            self._handle_logs()
            return
        if path != "/" and not (DIST / path.lstrip("/")).is_file():
            self.path = "/"
        super().do_GET()

    def _handle_logs(self) -> None:
        password = os.getenv("LOKI_PASSWORD")
        if not password:
            self._write_json(
                HTTPStatus.SERVICE_UNAVAILABLE,
                {"error": "LOKI_PASSWORD is not configured"},
            )
            return

        query_params = parse.parse_qs(parse.urlparse(self.path).query)
        hours = bounded_int(query_params.get("hours", ["24"])[0], 1, 24 * 30)
        limit = bounded_int(query_params.get("limit", ["1000"])[0], 1, 5000)
        logql = query_params.get("query", ['{app="beetrap"}'])[0]
        end = datetime.now(timezone.utc)
        start = end - timedelta(hours=hours)
        params = parse.urlencode(
            {
                "query": logql,
                "start": str(int(start.timestamp() * 1_000_000_000)),
                "end": str(int(end.timestamp() * 1_000_000_000)),
                "limit": str(limit),
                "direction": "backward",
            }
        )
        base_url = os.getenv("LOKI_URL", DEFAULT_LOKI_URL).rstrip("/")
        username = os.getenv("LOKI_USER", "beetrap")
        credentials = base64.b64encode(
            f"{username}:{password}".encode("utf-8")
        ).decode("ascii")
        http_request = request.Request(
            f"{base_url}/loki/api/v1/query_range?{params}",
            headers={
                "Authorization": f"Basic {credentials}",
                "Accept": "application/json",
                "User-Agent": "BeeTrapLogViewer/1.0",
            },
        )

        context = ssl.create_default_context(
            cafile=os.getenv("SSL_CERT_FILE") or certifi.where()
        )
        try:
            with request.urlopen(http_request, timeout=15, context=context) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            self._write_json(
                HTTPStatus.BAD_GATEWAY,
                {"error": f"Loki returned HTTP {exc.code}", "detail": detail},
            )
            return
        except (error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            self._write_json(
                HTTPStatus.BAD_GATEWAY,
                {"error": "Could not query Loki", "detail": str(exc)},
            )
            return

        records: list[dict[str, Any]] = []
        for result in payload.get("data", {}).get("result", []):
            stream = result.get("stream", {})
            for timestamp_ns, line in result.get("values", []):
                records.append(normalize_record(timestamp_ns, stream, line))
        records.sort(key=lambda item: int(item["timestamp_ns"]), reverse=True)
        self._write_json(
            HTTPStatus.OK,
            {
                "records": records,
                "count": len(records),
                "range": {"start": start.isoformat(), "end": end.isoformat()},
            },
        )

    def _write_json(self, status: HTTPStatus, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format_string: str, *args: Any) -> None:
        print(f"[viewer] {self.address_string()} {format_string % args}")


def bounded_int(value: str, minimum: int, maximum: int) -> int:
    try:
        return min(max(int(value), minimum), maximum)
    except ValueError:
        return minimum


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the BeeTrap browser log viewer.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4310)
    parser.add_argument("--env-file", type=Path)
    args = parser.parse_args()

    load_dotenv(args.env_file or ROOT / ".env")
    if not os.getenv("LOKI_PASSWORD"):
        load_dotenv(ROOT.parent / "BeeCuriousService" / ".env")
    if not DIST.is_dir():
        raise SystemExit("Viewer build not found. Run: cd viewer && npm run build")

    server = ThreadingHTTPServer((args.host, args.port), LogViewerHandler)
    print(f"BeeTrap Log Viewer: http://{args.host}:{args.port}")
    print(
        "Loki: "
        + ("configured" if os.getenv("LOKI_PASSWORD") else "not configured")
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping viewer")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
