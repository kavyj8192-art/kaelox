"""Length-prefixed Unix Domain Socket IPC client connecting Python to kaelox-core Rust daemon."""

from __future__ import annotations

import json
import os
import socket
import struct
import uuid
from pathlib import Path
from typing import Any, Dict


class UdsIpcClient:
    def __init__(self, socket_path: str | Path | None = None) -> None:
        default_sock = Path(os.getenv("KAELOX_DATA_DIR", ".kaelox-data")) / "kaelox.sock"
        self.socket_path = str(socket_path or os.getenv("KAELOX_IPC_SOCKET", default_sock))

    def send(self, channel: str, payload: Dict[str, Any] | None = None, timeout: float = 2.0) -> Dict[str, Any]:
        envelope = {
            "channel": channel,
            "correlation_id": str(uuid.uuid4()),
            "payload": payload or {},
        }
        body = json.dumps(envelope).encode("utf-8")
        frame = struct.pack(">I", len(body)) + body

        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
            sock.settimeout(timeout)
            sock.connect(self.socket_path)
            sock.sendall(frame)

            header = self._recv_exact(sock, 4)
            (reply_len,) = struct.unpack(">I", header)
            reply_body = self._recv_exact(sock, reply_len)
            return json.loads(reply_body.decode("utf-8"))

    @staticmethod
    def _recv_exact(sock: socket.socket, n: int) -> bytes:
        buf = bytearray()
        while len(buf) < n:
            chunk = sock.recv(n - len(buf))
            if not chunk:
                raise ConnectionError("IPC socket closed unexpectedly")
            buf.extend(chunk)
        return bytes(buf)
