"""IPA study prototype. Localhost only; private recordings stay in user-data/."""
import argparse
import base64
import io
import json
import mimetypes
import math
import os
from pathlib import Path
import re
import secrets
import subprocess
import tempfile
import threading
import uuid
import zipfile
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlparse, unquote

import chimera_speech
import english_speech

ROOT = Path(__file__).resolve().parent


def default_store_dir():
    if ROOT.parent.name == 'modules' and (ROOT.parents[1] / 'hub').is_dir():
        return ROOT.parents[1] / 'user-data' / 'ipa'
    return ROOT / 'user-data'


MAX_BODY = 24 * 1024 * 1024
MAX_AUDIO = 12 * 1024 * 1024
TYPES = {'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav'}
LOCK = threading.RLock()
MANDARIN_LESSONS = {x['id']: x for x in json.loads((ROOT / 'static/mandarin.json').read_text(encoding='utf-8'))['lessons']}

EXERCISES = {
    group['id']: group
    for group in json.loads((ROOT / 'static/exercises.json').read_text(encoding='utf-8'))
}


def clean_lesson(lesson_id, phone):
    if not isinstance(lesson_id, str) or lesson_id not in MANDARIN_LESSONS or MANDARIN_LESSONS[lesson_id]['phone'] != phone:
        raise ValueError('普通话课程与目标音不匹配')
    return lesson_id


def now():
    return datetime.now(timezone.utc).isoformat()


def abx_attempt(body, *, restore=False):
    pair, voice = body.get('pair'), body.get('voice')
    target, choice = body.get('target'), body.get('choice')
    if (pair not in ('iy', 'yi', 'iu', 'ui', 'yu', 'uy') or voice not in ('male', 'female')
            or target not in tuple(pair) or choice not in tuple(pair)):
        raise ValueError('跨音色听辨记录无效')
    return {'kind': 'abx', 'id': str(uuid.UUID(str(body.get('id')))) if restore else str(uuid.uuid4()),
            'pair': pair, 'voice': voice, 'target': target, 'choice': choice, 'correct': choice == target,
            'created': str(body.get('created', now()))[:50] if restore else now()}


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    os.replace(tmp, path)


def valid_audio(raw, mime):
    return ((mime == 'audio/webm' and raw.startswith(b'\x1aE\xdf\xa3')) or
            (mime == 'audio/ogg' and raw.startswith(b'OggS')) or
            (mime == 'audio/wav' and raw.startswith(b'RIFF') and raw[8:12] == b'WAVE') or
            (mime == 'audio/mp4' and raw[4:8] == b'ftyp'))


def clean_segments(value, recording_id, sample_id, allow_pending=False):
    if not isinstance(value, dict):
        raise ValueError('选段设置格式无效')
    interval = value.get('interval', 0.3)
    if isinstance(interval, bool) or not isinstance(interval, (int, float)) or not math.isfinite(interval) or not 0 <= interval <= 10:
        raise ValueError('循环间隔应在 0—10 秒之间')
    result = {'interval': interval, 'reference': None, 'recording': None}
    for kind, expected in [('reference', sample_id), ('recording', recording_id)]:
        segment = value.get(kind)
        if segment is None:
            continue
        if not isinstance(segment, dict) or expected is None:
            raise ValueError('选段缺少有效音频关联')
        audio_id = segment.get('audio_id')
        if allow_pending and kind == 'recording' and audio_id == 'pending':
            audio_id = recording_id
        if audio_id != expected:
            raise ValueError('选段音频 ID 与练习不匹配')
        a, b = segment.get('start'), segment.get('end')
        if any(isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) for x in (a, b)) or not 0 <= a < b <= 86400 or b - a < 0.02 - 1e-8:
            raise ValueError('选段范围无效，至少 0.020 秒')
        result[kind] = {'audio_id': audio_id, 'start': a, 'end': b}
    return result


class Store:
    def __init__(self, path):
        self.path = Path(path)
        self.path.mkdir(parents=True, exist_ok=True)
        (self.path / 'recordings').mkdir(exist_ok=True)
        self.file = self.path / 'state.json'
        if not self.file.exists():
            write_json(self.file, {'version': 1, 'recordings': [], 'attempts': []})

    def read(self):
        return json.loads(self.file.read_text(encoding='utf-8'))

    def recording(self, body, phones, samples):
        phone = body.get('phone')
        sample = body.get('sample')
        if phone not in phones or (sample is not None and (sample not in samples or samples[sample]['phone'] != phone)):
            raise ValueError('录音目标与示范不匹配')
        mime = str(body.get('mime', '')).split(';')[0]
        raw = base64.b64decode(body.get('audio', ''), validate=True)
        if mime not in TYPES or not 32 <= len(raw) <= MAX_AUDIO or not valid_audio(raw, mime):
            raise ValueError('音频格式无效或超过 12 MiB')
        rid = str(uuid.uuid4())
        item = {'id': rid, 'phone': phone, 'sample': sample, 'mime': mime,
                'file': rid + '.' + TYPES[mime], 'created': now(), 'note': ''}
        if 'segments' in body:
            item['segments'] = clean_segments(body['segments'], rid, sample, allow_pending=True)
        if 'lesson' in body:
            item['lesson'] = clean_lesson(body['lesson'], phone)
        with LOCK:
            (self.path / 'recordings' / item['file']).write_bytes(raw)
            state = self.read()
            state['recordings'].append(item)
            write_json(self.file, state)
        return item

    def segments(self, recording_id, value):
        with LOCK:
            state = self.read()
            item = next((x for x in state['recordings'] if x['id'] == recording_id), None)
            if item is None:
                raise ValueError('录音不存在')
            item['segments'] = clean_segments(value, item['id'], item.get('sample'))
            write_json(self.file, state)
            return {'ok': True}

    def export(self):
        with LOCK:
            buf = io.BytesIO()
            state = self.read()
            with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
                z.writestr('state.json', json.dumps(state, ensure_ascii=False))
                for item in state['recordings']:
                    z.write(self.path / 'recordings' / item['file'], 'recordings/' + item['file'])
            return buf.getvalue()

    def restore(self, raw, phones, samples):
        # Read only declared members; never extract paths from an archive.
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if len(z.infolist()) > 500 or sum(x.file_size for x in z.infolist()) > 64 * 1024 * 1024:
                raise ValueError('恢复包过大（最多 500 项、解压后 64 MiB）')
            names = z.namelist()
            if len(names) != len(set(names)) or 'state.json' not in names or z.getinfo('state.json').file_size > 2 * 1024 * 1024:
                raise ValueError('恢复包索引无效')
            state = json.loads(z.read('state.json'))
            if state.get('version') != 1 or not isinstance(state.get('recordings'), list) or not isinstance(state.get('attempts'), list):
                raise ValueError('不支持的恢复包')
            pending = []
            for entry in state['recordings']:
                if not isinstance(entry, dict):
                    raise ValueError('录音条目无效')
                mime = entry.get('mime')
                if mime not in TYPES or entry.get('phone') not in phones:
                    raise ValueError('录音格式或音标无效')
                sid = entry.get('sample')
                if sid is not None and (sid not in samples or samples[sid]['phone'] != entry['phone']):
                    raise ValueError('示范关联无效')
                rid = str(uuid.UUID(entry['id']))
                filename = rid + '.' + TYPES[mime]
                if entry.get('file') != filename:
                    raise ValueError('录音文件名无效')
                blob = z.read('recordings/' + filename)
                if not 32 <= len(blob) <= MAX_AUDIO or not valid_audio(blob, mime):
                    raise ValueError('恢复包音频无效')
                clean = {k: entry[k] for k in ('id', 'phone', 'sample', 'mime', 'file')}
                clean.update(created=str(entry.get('created', now()))[:50], note=str(entry.get('note', ''))[:2000])
                if 'lesson' in entry:
                    clean['lesson'] = clean_lesson(entry['lesson'], entry['phone'])
                if 'segments' in entry:
                    clean['segments'] = clean_segments(entry['segments'], rid, sid)
                pending.append((clean, blob))
            # Keep only well-shaped attempts; answers are never recalculated as speech scores.
            attempts = []
            for a in state['attempts']:
                if isinstance(a, dict) and a.get('kind') == 'abx':
                    attempts.append(abx_attempt(a, restore=True))
                    continue
                if not isinstance(a, dict) or a.get('sample') not in samples:
                    raise ValueError('练习记录无效')
                sid, choice = a['sample'], a.get('choice')
                attempt = {'id': str(uuid.UUID(a['id'])), 'sample': sid, 'choice': choice,
                           'created': str(a.get('created', now()))[:50]}
                if a.get('kind') == 'sample-choice':
                    group_id = a.get('group')
                    group = EXERCISES.get(group_id) if isinstance(group_id, str) else None
                    if not group or sid not in group['samples'] or choice not in group['samples']:
                        raise ValueError('练习记录无效')
                    attempt.update(kind='sample-choice', group=group['id'], correct=choice == sid)
                else:
                    if choice not in phones:
                        raise ValueError('练习记录无效')
                    attempt.update(kind='i-y-choice', correct=choice == samples[sid]['phone'])
                attempts.append(attempt)
        with LOCK:
            current = self.read()
            ids = {x['id'] for x in current['recordings']}
            added = 0
            for item, blob in pending:
                if item['id'] not in ids:
                    (self.path / 'recordings' / item['file']).write_bytes(blob)
                    current['recordings'].append(item)
                    ids.add(item['id'])
                    added += 1
            aids = {x['id'] for x in current['attempts']}
            for a in attempts:
                if a['id'] not in aids:
                    current['attempts'].append(a)
                    aids.add(a['id'])
            write_json(self.file, current)
        return {'added': added}


class App(ThreadingHTTPServer):
    def __init__(self, port, store):
        self.store = Store(store)
        # A local in-memory handoff lets an already-open page save its draft after upgrade.
        self.token = os.environ.pop('IPA_STUDY_SESSION_TOKEN', None) or secrets.token_urlsafe(24)
        self.catalog = json.loads((ROOT / 'data/catalog.json').read_text(encoding='utf-8'))
        self.phones = {x['id']: x for x in self.catalog['phones']}
        self.samples = {x['id']: x for x in self.catalog['samples']}
        self.personal_examples = {}
        for lesson, row in MANDARIN_LESSONS.items():
            pinyin = row.get('personal_pinyin')
            if pinyin:
                file = self.store.path / 'mandarin-personal' / f'{pinyin}.wav'
                if file.is_file():
                    self.personal_examples[lesson] = file
        self.questions = {}
        self.quiz_decks = {}
        self.quiz_previous = {}
        self.speech = None
        self.engine = english_speech
        self.chimera_binary = chimera_speech.find_binary(ROOT)
        super().__init__(('127.0.0.1', port), Handler)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send(self, data, mime='application/json; charset=utf-8', status=200, attachment=None, headers=None):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; media-src 'self' blob:; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'")
        if attachment:
            self.send_header('Content-Disposition', 'attachment; filename="' + attachment + '"')
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def host_ok(self):
        return self.headers.get('Host') == '127.0.0.1:' + str(self.server.server_port)

    def do_GET(self):
        if not self.host_ok():
            return self.send({'error': '请从本机 127.0.0.1 地址访问'}, status=403)
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        app = self.server
        if path == '/api/catalog':
            return self.send({**app.catalog, 'token': app.token, 'personalLessons': list(app.personal_examples)})
        if path == '/api/state':
            with LOCK:
                return self.send(app.store.read())
        if path == '/api/health':
            return self.send({'ok': True, 'features': ['segments-v1', 'mandarin-v1', 'english-typing-v1', 'abx-v1'], 'engine': app.engine is not None, 'engine_error': None})
        if path == '/api/chimera/status':
            return self.send({'available': app.chimera_binary is not None})
        if path == '/api/phonemes':
            return self.send(app.engine.load_phonemes()[0] if app.engine else [])
        if path == '/api/export':
            return self.send(app.store.export(), 'application/zip', attachment='ipa-study-backup.zip')
        if path == '/api/question':
            mode = parse_qs(parsed.query).get('mode', ['legacy'])[0]
            qid = str(uuid.uuid4())
            result = {'id': qid, 'audio': '/api/question-audio/' + qid}
            with LOCK:
                if mode == 'legacy':
                    sid = secrets.choice(EXERCISES['i-y']['samples'])
                    group = None
                else:
                    groups = [group for group in EXERCISES.values()
                              if mode in ('all', group['category'], group['id'])]
                    if not groups:
                        return self.send({'error': '没有这组听辨题'}, status=400)
                    deck = app.quiz_decks.get(mode)
                    if not deck:
                        deck = [(group['id'], sid) for group in groups for sid in group['samples']]
                        secrets.SystemRandom().shuffle(deck)
                        if deck[-1] == app.quiz_previous.get(mode):
                            deck[-1], deck[0] = deck[0], deck[-1]
                        app.quiz_decks[mode] = deck
                    group_id, sid = deck.pop()
                    app.quiz_previous[mode] = (group_id, sid)
                    group = EXERCISES[group_id]
                    options = list(group['samples'])
                    secrets.SystemRandom().shuffle(options)
                    result.update(group=group_id, options=options)
                if len(app.questions) >= 1000:
                    app.questions.pop(next(iter(app.questions)))
                app.questions[qid] = (sid, group)
            return self.send(result)
        if path.startswith('/api/question-audio/'):
            question = app.questions.get(path.rsplit('/', 1)[-1])
            if not question:
                return self.send({'error': '题目已失效，请换一题'}, status=404)
            sid, _ = question
            file = ROOT / app.samples[sid]['file']
            return self.send(file.read_bytes(), mimetypes.guess_type(file)[0] or 'application/octet-stream')
        if path.startswith('/api/mandarin-personal/'):
            example = app.personal_examples.get(path.rsplit('/', 1)[-1])
            if example is None or not example.is_file():
                return self.send({'error': '本机没有这条拼音录音'}, status=404)
            return self.send(example.read_bytes(), 'audio/wav')
        if path.startswith('/recordings/'):
            name = path.rsplit('/', 1)[-1]
            with LOCK:
                item = next((x for x in app.store.read()['recordings'] if x['file'] == name), None)
            if not item:
                return self.send({'error': '录音不存在'}, status=404)
            recording = app.store.path / 'recordings' / name
            if not recording.is_file():
                return self.send({'error': '录音文件缺失，请从导出包恢复'}, status=404)
            return self.send(recording.read_bytes(), item['mime'])
        base = ROOT / ('media' if path.startswith('/media/') else 'static')
        relative = path[len('/media/'):] if path.startswith('/media/') else path.lstrip('/') or 'index.html'
        target = (base / relative).resolve()
        if not target.is_relative_to(base.resolve()) or not target.is_file():
            return self.send({'error': '文件不存在'}, status=404)
        mime = mimetypes.guess_type(str(target))[0] or 'application/octet-stream'
        return self.send(target.read_bytes(), mime)

    def english_request(self, path, body):
        app = self.server
        try:
            with LOCK:
                if app.speech is None:
                    app.speech = app.engine.SpeechService()
                if path == '/api/english/analyze':
                    return self.send(app.speech.analyze(body.get('text')))
                mode = body.get('mode')
                if mode not in ('text', 'phonemes'):
                    raise ValueError('请求的发音类型无效')
                wav = app.speech.synthesize(mode, body.get('value'), body.get('rate'))
            return self.send(wav, 'audio/wav')
        except app.engine.ApiError as exc:
            return self.send({'error': exc.message}, status=exc.status)

    def do_POST(self):
        app = self.server
        if not self.host_ok() or self.headers.get('X-IPA-Token') != app.token:
            return self.send({'error': '本机请求校验失败，请刷新页面'}, status=403)
        origin = self.headers.get('Origin')
        if origin and origin != 'http://127.0.0.1:' + str(app.server_port):
            return self.send({'error': '拒绝站外请求'}, status=403)
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= MAX_BODY:
                raise ValueError('请求体为空或过大')
            raw = self.rfile.read(length)
            path = urlparse(self.path).path
            if path == '/api/import':
                return self.send(app.store.restore(raw, app.phones, app.samples))
            body = json.loads(raw)
            if not isinstance(body, dict):
                raise ValueError('请求格式无效')
            if path == '/api/recordings':
                return self.send(app.store.recording(body, app.phones, app.samples))
            if path == '/api/segments':
                return self.send(app.store.segments(body.get('id'), body.get('segments')))
            if path == '/api/chimera/speech':
                wav, warnings, marks = chimera_speech.render(app.chimera_binary, body.get('ipa'), body.get('voice'))
                return self.send(wav, 'audio/wav', headers={
                    'X-Chimera-Warnings': quote(warnings, safe=''),
                    'X-Chimera-Marks': quote(marks, safe=''),
                })
            if path == '/api/mandarin-speech':
                lesson_id = body.get('lesson')
                if not isinstance(lesson_id, str) or lesson_id not in MANDARIN_LESSONS:
                    raise ValueError('请选择已有普通话课程')
                if os.name != 'nt':
                    return self.send({'error': '本例字合成需要 Windows 已安装的普通话 SAPI 音色；仍可查看课程与录音'}, status=503)
                with tempfile.TemporaryDirectory(prefix='ipa-mandarin-') as folder:
                    target = Path(folder) / 'example.wav'
                    done = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                        '-File', str(ROOT / 'synthesize_mandarin.ps1'), '-OutputPath', str(target)],
                        input=MANDARIN_LESSONS[lesson_id]['tts_text'].encode('utf-8'), capture_output=True, timeout=20,
                        creationflags=subprocess.CREATE_NO_WINDOW)
                    if done.returncode or not target.is_file():
                        return self.send({'error': '普通话合成不可用，请检查 Windows 中文 SAPI 音色；课程和录音仍可使用'}, status=503)
                    wav = target.read_bytes()
                if not valid_audio(wav, 'audio/wav'):
                    raise ValueError('普通话合成未生成有效音频')
                return self.send(wav, 'audio/wav')
            if path == '/api/note':
                note = body.get('note')
                if not isinstance(note, str) or len(note) > 2000:
                    raise ValueError('备注最多 2000 字')
                with LOCK:
                    state = app.store.read()
                    item = next((x for x in state['recordings'] if x['id'] == body.get('id')), None)
                    if not item:
                        raise ValueError('录音不存在')
                    item['note'] = note
                    write_json(app.store.file, state)
                return self.send({'ok': True})
            if path == '/api/abx':
                item = abx_attempt(body)
                with LOCK:
                    state = app.store.read()
                    state['attempts'].append(item)
                    write_json(app.store.file, state)
                return self.send(item)
            if path == '/api/answer':
                choice = body.get('choice')
                qid = body.get('id')
                if not isinstance(qid, str):
                    raise ValueError('题目 ID 无效')
                with LOCK:
                    question = app.questions.get(qid)
                    if not question:
                        raise ValueError('此题已提交或已失效')
                    sid, group = question
                    allowed = group['samples'] if group else ('i', 'y')
                    if choice not in allowed:
                        raise ValueError('请选择本题的一个选项')
                    item = {'id': str(uuid.uuid4()), 'sample': sid, 'choice': choice, 'created': now()}
                    if group:
                        item.update(kind='sample-choice', group=group['id'], correct=choice == sid)
                    else:
                        item.update(kind='i-y-choice', correct=choice == app.samples[sid]['phone'])
                    state = app.store.read()
                    state['attempts'].append(item)
                    write_json(app.store.file, state)
                    app.questions.pop(qid)
                return self.send(item)
            if path in ('/api/english/analyze', '/api/english/speech'):
                return self.english_request(path, body)
            if path == '/api/speech':
                if not app.engine:
                    return self.send({'error': '音素机源码不可用；真人试听和录音仍可使用'}, status=503)
                ids = body.get('ids')
                if not isinstance(ids, list) or not 1 <= len(ids) <= 30:
                    raise ValueError('选择 1—30 个英语音素')
                with LOCK:
                    if app.speech is None:
                        app.speech = app.engine.SpeechService()
                    wav = app.speech.synthesize('phonemes', ids, 145)
                return self.send(wav, 'audio/wav')
            return self.send({'error': '接口不存在'}, status=404)
        except chimera_speech.ChimeraError as exc:
            self.send({'error': str(exc)}, status=exc.status)
        except (ValueError, KeyError, TypeError, zipfile.BadZipFile) as exc:
            self.send({'error': str(exc)}, status=400)
        except Exception as exc:
            self.send({'error': '处理失败：' + str(exc)[:180]}, status=503)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8788)
    parser.add_argument('--store', type=Path, default=default_store_dir())
    args = parser.parse_args()
    app = App(args.port, args.store)
    print('IPA 学习台 http://127.0.0.1:' + str(app.server_port), flush=True)
    try:
        app.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        app.server_close()
