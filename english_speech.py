"""English eSpeak engine adapted from english-speaking-typist (MIT, static/english/LICENSE.txt)."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from http import HTTPStatus
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple, Union


ROOT = Path(__file__).resolve().parent
PHONEMES_PATH = ROOT / "data/english-phonemes.json"
MAX_TEXT_CHARS = 256
DEFAULT_RATE = 145
MIN_RATE = 80
MAX_RATE = 250
CACHE_ROOT = Path(tempfile.gettempdir()) / "ipa-learning-desk-english-v1"


class ApiError(Exception):
    """An error safe to return to the browser."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def normalize_text(value: object) -> str:
    if not isinstance(value, str):
        raise ApiError(HTTPStatus.BAD_REQUEST, "text 必须是字符串")
    normalized = " ".join(value.strip().split())
    if not normalized:
        raise ApiError(HTTPStatus.BAD_REQUEST, "请输入英文内容")
    if len(normalized) > MAX_TEXT_CHARS:
        raise ApiError(
            HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
            "输入不能超过 {} 个字符".format(MAX_TEXT_CHARS),
        )
    return normalized


def normalize_rate(value: object) -> int:
    if value is None:
        return DEFAULT_RATE
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ApiError(HTTPStatus.BAD_REQUEST, "rate 必须是数字")
    rate = int(value)
    if not MIN_RATE <= rate <= MAX_RATE:
        raise ApiError(
            HTTPStatus.BAD_REQUEST,
            "rate 必须在 {} 到 {} 之间".format(MIN_RATE, MAX_RATE),
        )
    return rate


def find_espeak() -> Path:
    executable = shutil.which("espeak-ng")
    if executable:
        return Path(executable)
    if sys.platform == "win32":
        # Launchers may inherit an old PATH from Explorer or the desktop app.
        # Also support the stable user-level and official default install folders.
        folders = [("LOCALAPPDATA", "Programs/eSpeak NG"),
                   ("ProgramFiles", "eSpeak NG"),
                   ("ProgramFiles(x86)", "eSpeak NG")]
        for variable, relative in folders:
            base = os.environ.get(variable)
            if base:
                candidate = Path(base) / relative / "espeak-ng.exe"
                if candidate.is_file():
                    return candidate
        message = "找不到 eSpeak NG，请安装官方 Windows 版本后重试"
    elif sys.platform == "darwin":
        message = "找不到 eSpeak NG，请先运行 brew install espeak-ng"
    else:
        message = "找不到 eSpeak NG，请用本机包管理器安装 espeak-ng"
    raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, message)


def load_phonemes(path: Path = PHONEMES_PATH) -> Tuple[List[dict], Dict[str, dict]]:
    records = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(records, list):
        raise RuntimeError("phonemes.json 必须是数组")
    by_id = {record["id"]: record for record in records}
    if len(records) != 40 or len(by_id) != 40:
        raise RuntimeError("phonemes.json 必须包含 40 个唯一音素")
    return records, by_id


class SpeechService:
    """Safe eSpeak wrapper with a temp-directory WAV cache."""

    def __init__(self, executable: Optional[Path] = None) -> None:
        self.executable = executable or find_espeak()
        self.environment = os.environ.copy()
        if sys.platform == "win32":
            data_path = self.executable.parent / "espeak-ng-data"
            if data_path.is_dir():
                self.environment.setdefault("ESPEAK_DATA_PATH", str(data_path))
        self.phonemes, self.phonemes_by_id = load_phonemes()
        self.cache_root = CACHE_ROOT
        self.cache_root.mkdir(parents=True, exist_ok=True)
        self._cache_lock = threading.Lock()

    def version(self) -> str:
        completed = subprocess.run(
            [str(self.executable), "--version"],
            check=True,
            env=self.environment,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=5,
        )
        return completed.stdout.decode("utf-8", errors="replace").splitlines()[0]

    def _run(self, arguments: Iterable[str], text: str) -> bytes:
        completed = subprocess.run(
            [str(self.executable)] + list(arguments),
            input=text.encode("utf-8"),
            check=True,
            env=self.environment,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=10,
        )
        return completed.stdout

    def analyze(self, value: object) -> dict:
        text = normalize_text(value)
        ipa = self._run(["-q", "--ipa", "-v", "en-us"], text).decode(
            "utf-8", errors="replace"
        )
        espeak = self._run(["-q", "-x", "-v", "en-us"], text).decode(
            "utf-8", errors="replace"
        )
        return {
            "text": text,
            "ipa": " ".join(ipa.strip().split()),
            "espeak": " ".join(espeak.strip().split()),
        }

    def phoneme_expression(self, value: object) -> Tuple[List[str], str]:
        if not isinstance(value, list) or not value:
            raise ApiError(
                HTTPStatus.BAD_REQUEST,
                "phonemes 模式的 value 必须是非空音素 ID 数组",
            )
        if len(value) > 80:
            raise ApiError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "音素序列过长")

        ids: List[str] = []
        expressions: List[str] = []
        for item in value:
            if item == "BOUNDARY":
                ids.append(item)
                expressions.append(" ")
                continue
            if not isinstance(item, str) or item not in self.phonemes_by_id:
                raise ApiError(HTTPStatus.BAD_REQUEST, "包含未知音素 ID")
            ids.append(item)
            expressions.append(self.phonemes_by_id[item]["espeak"])

        expression = "".join(expressions).strip()
        if not expression:
            raise ApiError(HTTPStatus.BAD_REQUEST, "音素序列不能为空")
        return ids, expression

    def _cache_key(self, mode: str, value: Union[str, List[str]], rate: int) -> str:
        payload = json.dumps(
            {"mode": mode, "value": value, "rate": rate, "voice": "en-us"},
            ensure_ascii=False,
            sort_keys=True,
        ).encode("utf-8")
        return hashlib.sha256(payload).hexdigest()

    def synthesize(self, mode: object, value: object, rate_value: object) -> bytes:
        if mode not in {"text", "phonemes"}:
            raise ApiError(HTTPStatus.BAD_REQUEST, "mode 必须是 text 或 phonemes")
        rate = normalize_rate(rate_value)

        if mode == "text":
            normalized: Union[str, List[str]] = normalize_text(value)
            source_text = normalized
            arguments = ["-v", "en-us", "-s", str(rate), "--stdout"]
        else:
            ids, expression = self.phoneme_expression(value)
            normalized = ids
            # eSpeak's [[...]] direct-phoneme mode must not be followed by an
            # SSML closing tag: after leaving the brackets it would pronounce
            # </speak> literally as "slash speak". Feed the whitelisted direct
            # phonemes without XML markup instead.
            source_text = "[[{}]]".format(expression)
            arguments = ["-v", "en-us", "-s", str(rate), "--stdout"]

        cache_path = self.cache_root / (self._cache_key(mode, normalized, rate) + ".wav")
        with self._cache_lock:
            if cache_path.is_file():
                return cache_path.read_bytes()
            wav = self._run(arguments, str(source_text))
            if not wav.startswith(b"RIFF"):
                raise ApiError(HTTPStatus.BAD_GATEWAY, "eSpeak 没有返回有效 WAV")
            temporary = cache_path.with_suffix(".tmp")
            temporary.write_bytes(wav)
            os.replace(str(temporary), str(cache_path))
            return wav
