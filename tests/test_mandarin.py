import json
from pathlib import Path
import unittest
ROOT = Path(__file__).resolve().parents[1]

class MandarinCurriculum(unittest.TestCase):
    def test_lesson_identity_mapping_and_scope(self):
        data = json.loads((ROOT/'static/mandarin.json').read_text(encoding='utf-8'))
        rows = data['lessons']
        phones = {x['id'] for x in json.loads((ROOT/'data/catalog.json').read_text(encoding='utf-8'))['phones']}
        self.assertEqual(len(rows),31)
        self.assertEqual(len({x['id'] for x in rows}),31)
        self.assertEqual(sum(x['group']=='声母' for x in rows),21)
        self.assertEqual(sum(x['group']=='元音入门' for x in rows),6)
        self.assertEqual(sum(x['group']=='声调' for x in rows),4)
        for row in rows:
            self.assertIn(row['phone'], phones)
            self.assertTrue(row['checks'] and row['source'] and row['scope'])
            self.assertTrue(1 <= len(row['tts_text']) <= 40)
            if row['group']=='声调':self.assertIs(row['reference'],False)
        by_id={x['id']:x for x in rows}
        self.assertEqual(by_id['zh-b']['ipa'],'p')
        self.assertEqual(by_id['zh-p']['ipa'],'pʰ')
        self.assertEqual(by_id['zh-yu']['ipa'],'y')
        self.assertEqual(by_id['zh-i']['ipa'],'i')
