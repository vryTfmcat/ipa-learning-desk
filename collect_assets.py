"""Download the two individually licensed, unmodified Commons vowel files with provenance."""
import hashlib
import html
import json
from pathlib import Path
import re
import urllib.request

ROOT = Path(__file__).resolve().parent
ITEMS = [
    ('commons-i-01', 'i', 'Close_front_unrounded_vowel.ogg', 'Denelson83', '[i]'),
    ('commons-y-01', 'y', 'Close_front_rounded_vowel.ogg', 'Denelson83', '[y]'),
]


def get(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'PersonalIPAStudyPrototype/0.1 (educational local source verification)'})
    with urllib.request.urlopen(request, timeout=40) as response:
        return response.read()


def main():
    samples = []
    for sid, phone, filename, author, text in ITEMS:
        page = 'https://commons.wikimedia.org/wiki/File:' + filename
        document = get(page).decode('utf-8')
        section = re.search(r'<div class="fullMedia">(.*?)</div>', document, re.S)
        match = re.search(r'href="(https://upload.wikimedia.org/[^\"]+' + re.escape(filename) + r'(?:\?[^\"]*)?)"', section.group(1) if section else '')
        if not match:
            raise RuntimeError('未找到原文件：' + filename)
        if 'creativecommons.org/licenses/by-sa/3.0' not in document:
            raise RuntimeError('文件页许可变化，请重新核查：' + filename)
        url = html.unescape(match.group(1)).split('?')[0]
        raw = get(url)
        if not raw.startswith(b'OggS'):
            raise RuntimeError('下载内容不是 Ogg：' + filename)
        target = ROOT / 'media' / (sid + '.ogg')
        target.write_bytes(raw)
        revision = re.search(r'oldid=(\d+)', document)
        samples.append({'id': sid, 'phone': phone, 'file': 'media/' + target.name, 'source': page,
                        'original': url, 'author': author, 'transcription': text, 'license': 'CC BY-SA 3.0',
                        'license_url': 'https://creativecommons.org/licenses/by-sa/3.0/',
                        'revision': revision.group(1) if revision else None,
                        'sha256': hashlib.sha256(raw).hexdigest(), 'bytes': len(raw),
                        'retrieved': '2026-10-20', 'changes': '原文件，未裁剪或转码',
                        'review': '来源页标注已核对；未经专家听音审定'})
        print(sid, len(raw), 'bytes')
    catalog = json.loads((ROOT / 'data/catalog.json').read_text(encoding='utf-8'))
    updated_ids={s['id'] for s in samples}
    catalog['samples'] = [s for s in catalog['samples'] if s['id'] not in updated_ids]+samples
    (ROOT / 'data/catalog.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
