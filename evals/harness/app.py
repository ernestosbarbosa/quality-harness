"""A app sob teste: o eval sobe a API de verdade (TypeScript) num processo
filho e chama POST /triage. Assim o prompt vive num lugar só, no código da
app; o eval nunca o reimplementa."""

from __future__ import annotations

import json
import os
import socket
import subprocess
import time
import urllib.error
import urllib.request
from dataclasses import dataclass

from .golden import ROOT


@dataclass(frozen=True)
class TriageCall:
    status: int
    body: dict
    latency_ms: int


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


class TriageApp:
    def __init__(self, env: dict[str, str], timeout_s: float = 30.0) -> None:
        self.port = free_port()
        self.base = f"http://127.0.0.1:{self.port}"
        self.env = env
        self.timeout_s = timeout_s
        self.process: subprocess.Popen | None = None

    def start(self) -> None:
        env = {**os.environ, **self.env, "PORT": str(self.port)}
        self.process = subprocess.Popen(
            ["npx", "tsx", "src/index.ts"],
            cwd=ROOT,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        deadline = time.monotonic() + self.timeout_s
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                output = self.process.stdout.read() if self.process.stdout else ""
                raise RuntimeError(f"a app saiu antes de responder (código {self.process.returncode}):\n{output}")
            try:
                with urllib.request.urlopen(f"{self.base}/health", timeout=1) as response:
                    if response.status == 200:
                        return
            except (urllib.error.URLError, ConnectionError, TimeoutError):
                time.sleep(0.25)
        self.stop()
        raise RuntimeError(f"a app não respondeu em {self.timeout_s:.0f} s em {self.base}/health")

    def stop(self) -> None:
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
        self.process = None

    def triage(self, report: dict, known_reports: list[dict] | None = None) -> TriageCall:
        payload = json.dumps({"report": report, "knownReports": known_reports or []}).encode("utf-8")
        request = urllib.request.Request(
            f"{self.base}/triage",
            data=payload,
            headers={"content-type": "application/json"},
            method="POST",
        )
        started = time.monotonic()
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                status, raw = response.status, response.read()
        except urllib.error.HTTPError as error:
            status, raw = error.code, error.read()
        latency_ms = int((time.monotonic() - started) * 1000)
        try:
            body = json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError:
            body = {"error": "resposta não é JSON", "raw": raw.decode("utf-8", errors="replace")}
        return TriageCall(status=status, body=body, latency_ms=latency_ms)

    def __enter__(self) -> TriageApp:
        self.start()
        return self

    def __exit__(self, *_: object) -> None:
        self.stop()
