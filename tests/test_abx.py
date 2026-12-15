from pathlib import Path
import io
import json
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import Store, abx_attempt


class AbxHistory(unittest.TestCase):
    def test_roundtrip_and_validation(self):
        body = dict(pair='iy', target='i', choice='y', voice='female')
        attempt = abx_attempt(body)
        attempt['correct'] = True
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w') as z:
            z.writestr('state.json', json.dumps(dict(version=1, attempts=[attempt], recordings=[])))
        with tempfile.TemporaryDirectory() as tmp:
            a, b = (Store(Path(tmp) / name) for name in ('a', 'b'))
            a.restore(buf.getvalue(), {}, {})
            for _ in range(2):
                b.restore(a.export(), {}, {})
            self.assertEqual(b.read()['attempts'], [{**attempt, 'correct': False}])
        for invalid in [dict(choice='u'), dict(voice='unknown'), dict(target='iy'), dict(pair='ii')]:
            with self.assertRaises(ValueError):
                abx_attempt({**body, **invalid})
