import base64
import io
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
import wave
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import Store


def wav_fixture():
    out = io.BytesIO()
    with wave.open(out, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
        w.writeframes(struct.pack('<3200h', *range(3200)))
    return out.getvalue()


class RecordingPersistence(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = Store(Path(self.tmp.name) / 'source')
        self.samples = {'sample-i': {'phone': 'i'}}
        self.body = {'phone': 'i', 'sample': 'sample-i', 'mime': 'audio/wav', 'audio': base64.b64encode(wav_fixture()).decode()}

    def tearDown(self):
        self.tmp.cleanup()

    def test_record_reopen_and_restore_without_duplicates(self):
        item = self.store.recording(self.body, {'i'}, self.samples)
        reopened = Store(self.store.path)
        self.assertEqual(reopened.read()['recordings'][0]['sample'], 'sample-i')
        other = Store(Path(self.tmp.name) / 'restore')
        bundle = reopened.export()
        self.assertEqual(other.restore(bundle, {'i'}, self.samples)['added'], 1)
        self.assertEqual(other.restore(bundle, {'i'}, self.samples)['added'], 0)
        self.assertEqual((other.path / 'recordings' / item['file']).read_bytes(), wav_fixture())

    def test_target_mismatch_and_fake_format_rejected(self):
        with self.assertRaises(ValueError):
            self.store.recording({**self.body, 'phone': 'y'}, {'i', 'y'}, self.samples)
        with self.assertRaises(ValueError):
            self.store.recording({**self.body, 'mime': 'audio/webm'}, {'i'}, self.samples)
        self.assertEqual(self.store.read()['recordings'], [])

    def test_malicious_restore_never_extracts_paths(self):
        item = self.store.recording(self.body, {'i'}, self.samples)
        state = self.store.read()
        state['recordings'][0]['file'] = '../../escape.wav'
        out = io.BytesIO()
        with zipfile.ZipFile(out, 'w') as z:
            z.writestr('state.json', json.dumps(state))
            z.writestr('../../escape.wav', wav_fixture())
        other = Store(Path(self.tmp.name) / 'restore')
        with self.assertRaises(ValueError):
            other.restore(out.getvalue(), {'i'}, self.samples)
        self.assertEqual(other.read()['recordings'], [])
        self.assertFalse((Path(self.tmp.name) / 'escape.wav').exists())

    def test_segments_persist_restore_and_preserve_original(self):
        item = self.store.recording({**self.body, 'segments': {'interval': 0.4,
            'reference': {'audio_id': 'sample-i', 'start': 0, 'end': 0.2},
            'recording': {'audio_id': 'pending', 'start': 0.03, 'end': 0.1}}}, {'i'}, self.samples)
        self.assertEqual(item['segments']['recording']['audio_id'], item['id'])
        audio = self.store.path / 'recordings' / item['file']
        before = audio.read_bytes()
        self.store.segments(item['id'], {'reference': None, 'recording': None, 'interval': 0})
        self.assertEqual(audio.read_bytes(), before)
        self.assertEqual(Store(self.store.path).read()['recordings'][0]['segments']['interval'], 0)
        other = Store(Path(self.tmp.name) / 'segments-restore')
        other.restore(self.store.export(), {'i'}, self.samples)
        self.assertEqual(other.read()['recordings'][0]['segments'], self.store.read()['recordings'][0]['segments'])

    def test_invalid_segments_do_not_change_state_or_audio(self):
        item = self.store.recording(self.body, {'i'}, self.samples)
        before = self.store.file.read_bytes()
        for a, b in [(0, 0), (-1, 1), (0, 0.001), (float('nan'), 1), (0, float('inf')), (False, 1), (0, 86401)]:
            with self.assertRaises(ValueError):
                self.store.segments(item['id'], {'recording': {'audio_id': item['id'], 'start': a, 'end': b}})
        with self.assertRaises(ValueError):
            self.store.segments(item['id'], {'recording': {'audio_id': 'other-id', 'start': 0, 'end': 1}})
        with self.assertRaises(ValueError):
            self.store.segments(item['id'], {'interval': -1})
        self.assertEqual(before, self.store.file.read_bytes())

    def test_invalid_restore_segments_are_atomic(self):
        item = self.store.recording(self.body, {'i'}, self.samples)
        state = self.store.read()
        state['recordings'][0]['segments'] = {'reference': {'audio_id': 'wrong', 'start': 0, 'end': 1}}
        out = io.BytesIO()
        with zipfile.ZipFile(out, 'w') as z:
            z.writestr('state.json', json.dumps(state))
            z.writestr('recordings/' + item['file'], wav_fixture())
        other = Store(Path(self.tmp.name) / 'invalid-segments-restore')
        with self.assertRaises(ValueError):
            other.restore(out.getvalue(), {'i'}, self.samples)
        self.assertEqual(other.read()['recordings'], [])


    def test_mandarin_lesson_round_trip_and_legacy_compatibility(self):
        old = self.store.recording(self.body, {'i'}, self.samples)
        item = self.store.recording({**self.body, 'lesson': 'zh-i'}, {'i'}, self.samples)
        self.assertNotIn('lesson', old)
        other = Store(Path(self.tmp.name) / 'lesson-restore')
        other.restore(self.store.export(), {'i'}, self.samples)
        self.assertEqual(other.read()['recordings'][1]['lesson'], 'zh-i')
        self.assertNotIn('lesson', other.read()['recordings'][0])

    def test_invalid_lesson_cannot_be_saved(self):
        for lesson in ['unknown', 'zh-yu', None, {}]:
            with self.assertRaises(ValueError):
                self.store.recording({**self.body, 'lesson': lesson}, {'i'}, self.samples)
        self.assertEqual(self.store.read()['recordings'], [])


if __name__ == '__main__':
    unittest.main()
