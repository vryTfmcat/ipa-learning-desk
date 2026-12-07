import hashlib
import json
from pathlib import Path
import unittest

ROOT=Path(__file__).resolve().parents[1]


class InventoryChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog=json.loads((ROOT/'data/catalog.json').read_text(encoding='utf-8'))
        cls.phones=cls.catalog['phones']

    def test_official_vowel_and_core_consonant_coverage(self):
        symbols={p['ipa'] for p in self.phones}
        vowels=set('i y ɨ ʉ ɯ u ɪ ʏ ʊ e ø ɘ ɵ ɤ o ə ɛ œ ɜ ɞ ʌ ɔ æ ɐ a ɶ ɑ ɒ'.split())
        consonants=set('p b t d ʈ ɖ c ɟ k ɡ q ɢ ʔ m ɱ n ɳ ɲ ŋ ɴ ʙ r ʀ ⱱ ɾ ɽ ɸ β f v θ ð s z ʃ ʒ ʂ ʐ ç ʝ x ɣ χ ʁ ħ ʕ h ɦ ɬ ɮ ʋ ɹ ɻ j ɰ l ɭ ʎ ʟ'.split())
        self.assertFalse((vowels|consonants)-symbols)
        self.assertTrue({'t͡ɕ','ʈ͡ʂʰ','iː','eɪ','ɚ','ˈ','˥','˩˥','◌̃'}.issubset(symbols))

    def test_identity_and_engine_references(self):
        ids=[p['id'] for p in self.phones]
        self.assertEqual(len(ids),len(set(ids)))
        self.assertTrue({'i','y','s','sh','p','b','u','a'}.issubset(ids))
        engine={p['id'] for p in json.loads((ROOT/'data/english-phonemes.json').read_text(encoding='utf-8'))}
        for p in self.phones:
            if p.get('legacy'):self.assertIn(p['legacy'],engine)
            if p['kind']=='附加符':self.assertNotIn('◌',p['raw'])
            if p['kind']=='超音段':self.assertNotIn('◌',p['raw'])

    def test_every_collected_file_has_matching_hash_and_license(self):
        ids={p['id'] for p in self.phones}
        lessons={row['id']:row for row in json.loads((ROOT/'static/mandarin.json').read_text())['lessons']}
        for s in self.catalog['samples']:
            self.assertIn(s['phone'],ids)
            raw=(ROOT/s['file']).read_bytes()
            if s.get('lessons'):
                self.assertEqual(Path(s['file']).suffix, '.mp3')
                self.assertTrue(raw.startswith(b'ID3') or (raw[0] == 0xff and raw[1] & 0xe0 == 0xe0))
                self.assertTrue(s['source'].startswith('https://github.com/hugolpz/audio-cmn/'))
                for lesson in s['lessons']:
                    self.assertEqual(lessons[lesson]['phone'],s['phone'])
            else:
                self.assertTrue(raw.startswith(b'OggS'))
                self.assertTrue(s['source'].startswith('https://commons.wikimedia.org/'))
            self.assertEqual(len(raw),s['bytes'])
            self.assertEqual(hashlib.sha256(raw).hexdigest(),s['sha256'])
            if s.get('source_sha1'):self.assertEqual(hashlib.sha1(raw).hexdigest(),s['source_sha1'])
            self.assertTrue(s['license'] and s['author'])


if __name__=='__main__':unittest.main()
