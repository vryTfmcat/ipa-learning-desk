"""Bounded local adapter for CHIMERA's native IPA renderer."""
from pathlib import Path
import os
import re
import shutil
import subprocess
import tempfile
import threading
import unicodedata

VOICES = ('male', 'female', 'child')
_RENDER_SLOT = threading.BoundedSemaphore(1)
_MARK = re.compile(r'\S+@\d+\.\d+')


class ChimeraError(Exception):
    def __init__(self, message, status):
        super().__init__(message)
        self.status = status


def find_binary(root):
    override = os.environ.get('CHIMERA_BIN')
    if override:
        candidates = [override]
    else:
        name = 'chimera.exe' if os.name == 'nt' else 'chimera'
        candidates = [root.parent / 'Chimera' / 'target' / 'release' / name, shutil.which(name)]
    for candidate in candidates:
        if candidate:
            path = Path(candidate).expanduser().resolve()
            if path.is_file() and os.access(path, os.X_OK):
                return path
    return None


def render(binary, ipa, voice):
    if not isinstance(ipa, str) or len(ipa) > 96:
        raise ValueError('IPA 输入最多 96 个字符')
    ipa = unicodedata.normalize('NFC', ' '.join(ipa.split()))
    if (not ipa.strip('/') or not any(char.isalpha() for char in ipa) or
            ipa.startswith('-') or any(unicodedata.category(char).startswith('C') for char in ipa) or
            ipa.count('/') > 7):
        raise ValueError('请输入 IPA 音标，可用 / 分隔最多 8 段')
    if voice not in VOICES:
        raise ValueError('请选择可用的发声预设')
    if binary is None:
        raise ChimeraError('本机未找到 Chimera。请构建上游程序或设置 CHIMERA_BIN，再重启学习台。', 503)
    if not _RENDER_SLOT.acquire(blocking=False):
        raise ChimeraError('Chimera 正在合成上一条，请稍后重试。', 429)
    try:
        with tempfile.TemporaryDirectory(prefix='ipa-chimera-') as folder:
            output = Path(folder) / 'speech.wav'
            try:
                run = subprocess.run(
                    [str(binary), 'render', 'speech', str(output), ipa, voice],
                    cwd=folder, capture_output=True, encoding='utf-8', errors='replace', timeout=20,
                )
            except subprocess.TimeoutExpired as exc:
                raise ChimeraError('Chimera 合成超时，请缩短输入后再试。', 504) from exc
            except OSError as exc:
                raise ChimeraError('本机无法启动 Chimera，请检查可执行文件。', 503) from exc
            if run.returncode or not output.is_file():
                raise ChimeraError('Chimera 未能生成 WAV。请检查 IPA 输入或本机引擎。', 502)
            marks = _MARK.findall(run.stdout)
            warnings = [line.removeprefix('warning: ').strip()
                        for line in run.stderr.splitlines() if line.startswith('warning: ')]
            if not marks:
                detail = ' · '.join(warnings)
                raise ChimeraError(('没有可合成的音段。' + detail)[:500], 422)
            if output.stat().st_size > 4 * 1024 * 1024:
                raise ChimeraError('生成的 WAV 超过 4 MiB，请缩短输入。', 422)
            wav = output.read_bytes()
            if len(wav) < 44 or wav[:4] != b'RIFF' or wav[8:12] != b'WAVE':
                raise ChimeraError('Chimera 返回了无效的 WAV。', 502)
            return wav, ' · '.join(warnings)[:500], ' '.join(marks)[:750]
    finally:
        _RENDER_SLOT.release()
