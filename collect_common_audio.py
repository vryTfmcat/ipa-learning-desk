"""Collect individually licensed originals through Commons imageinfo.
No site mirroring. Metadata, author, license and unmodified-file hashes retained.
Stop immediately on rate limiting; reruns skip collected samples.
"""
import argparse
import hashlib
import html
import json
from pathlib import Path
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import requests

ROOT = Path(__file__).resolve().parent


def get(url):
    res=requests.get(url,headers={'User-Agent':'PersonalIPAStudy/0.2 (local educational app; individually licensed originals)'},timeout=30)
    res.raise_for_status()
    return res.content


def text(value):
    return html.unescape(re.sub('<[^>]+>', '', value or '')).strip()


def save(catalog):
    target = ROOT / 'data/catalog.json'
    tmp = target.with_suffix('.tmp')
    tmp.write_text(json.dumps(catalog,ensure_ascii=False,indent=2),encoding='utf-8')
    tmp.replace(target)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--max-files',type=int,default=60)
    parser.add_argument('--verified-mirror',action='store_true',help='use the public IPA Chart copy only when its SHA1 equals Commons current original')
    args=parser.parse_args()
    catalog=json.loads((ROOT/'data/catalog.json').read_text(encoding='utf-8'))
    have={s['phone'] for s in catalog['samples']}
    targets={p['ipa']:p for p in catalog['phones'] if p.get('common') and p['kind'] in ('元音','辅音') and p['id'] not in have}
    # This site's symbols-to-file mapping is only a discovery aid; licensing comes from Commons.
    document=get('https://www.ipachart.com/').decode('utf-8')
    found=[]
    for filename, inner in re.findall(r'<(?:td|span)\b[^>]*onclick="ipa\(\x27([^\x27]+)\x27\);?"[^>]*>(.*?)</(?:td|span)>',document,re.S):
        symbol=text(inner)
        if symbol in targets:
            found.append((targets[symbol], 'File:'+filename.replace('_',' ')+'.ogg'))
    # Deduplicate while keeping the UI inventory order stable.
    found=list({p['id']:(p,title) for p,title in found}.values())
    metadata={}
    for offset in range(0,len(found),40):
        chunk=found[offset:offset+40]
        query=urllib.parse.urlencode({'action':'query','format':'json','prop':'imageinfo|revisions','rvprop':'content','rvslots':'main','iiprop':'url|extmetadata|timestamp|sha1|size',
             'iiextmetadatalanguage':'en','redirects':'1','titles':'|'.join(t for p,t in chunk)})
        result=json.loads(get('https://commons.wikimedia.org/w/api.php?'+query))['query']
        pages={p['title']:p for p in result['pages'].values()}
        aliases={r['from']:r['to'] for r in result.get('redirects',[])}
        for p,title in chunk:
            resolved=aliases.get(title,title)
            page=pages.get(resolved)
            if page and page.get('imageinfo'):
                metadata[p['id']]=page['imageinfo'][0]
                revision=page.get('revisions',[{}])[0]
                metadata[p['id']]['page_wikitext']=revision.get('slots',{}).get('main',{}).get('*','')
    added=0
    for p,title in found:
        if added>=args.max_files:break
        info=metadata.get(p['id'])
        if not info:
            print('NO METADATA',p['ipa'],flush=True);continue
        ext=info.get('extmetadata',{})
        field=lambda k:text(ext.get(k,{}).get('value',''))
        license=field('LicenseShortName')
        if license not in ('CC BY-SA 3.0','CC BY-SA 4.0','CC BY 3.0','CC BY 4.0','CC0','Public domain'):
            print('SKIP LICENSE',p['ipa'],license,flush=True);continue
        author=field('Artist')
        if not author:
            match=re.search(r'Recorded by\s+\[\[(?:[a-z]+:)?user:[^\]|]+\|([^\]]+)\]\]',info.get('page_wikitext',''),re.I)
            if match:author=match.group(1).strip()
        if not author:
            print('SKIP AUTHOR',p['ipa'],flush=True);continue
        url=info['url'].split('?')[0]
        if urllib.parse.urlparse(url).hostname!='upload.wikimedia.org':continue
        acquisition=url
        if args.verified_mirror:
            acquisition='https://www.ipachart.com/ogg/'+urllib.parse.quote(title[5:-4].replace(' ','_'))+'.ogg'
        try:
            raw=get(acquisition)
        except requests.HTTPError as exc:
            if exc.response.status_code==429:
                print('RATE LIMITED: stopped without retries; already collected files retained',flush=True);break
            print('UNAVAILABLE',p['ipa'],exc.response.status_code,flush=True);continue
        except requests.RequestException:
            print('NETWORK UNAVAILABLE',p['ipa'],flush=True);continue
        if not raw.startswith(b'OggS') or len(raw)>4*1024*1024:
            print('SKIP FORMAT',p['ipa'],flush=True);continue
        if args.verified_mirror and hashlib.sha1(raw).hexdigest()!=info.get('sha1'):
            print('SKIP MIRROR VERSION MISMATCH',p['ipa'],flush=True);continue
        sid='commons-'+p['id']+'-01'
        filename=sid+'.ogg'
        (ROOT/'media'/filename).write_bytes(raw)
        description=field('ImageDescription')
        if not description:
            wiki=info.get('page_wikitext','')
            description=re.sub(r'\[\[(?:Category|File):[^\]]+\]\]|\{\{.*?\}\}','',wiki,flags=re.I|re.S)
            description=re.sub(r'\[\[[^\]|]*\|([^\]]+)\]\]',r'\1',description)
            description=re.sub(r'\[\[([^\]]+)\]\]',r'\1',description).strip()
        catalog['samples'].append({'id':sid,'phone':p['id'],'file':'media/'+filename,
            'source':info['descriptionurl'],'original':url,'acquisition':acquisition,'author':author,
            'title':field('ObjectName'),'transcription':'目标 ['+p['ipa']+']（完整语境见来源说明）',
            'description':description,'license':license,'license_url':field('LicenseUrl'),
            'source_timestamp':info.get('timestamp'),'source_sha1':info.get('sha1'),'sha256':hashlib.sha256(raw).hexdigest(),
            'bytes':len(raw),'retrieved':'2026-10-21','changes':'原文件，未裁剪或转码',
            'review':'符号与原文件说明/许可元数据已核对；未经专家实听审定；不自动加入听辨题库'})
        save(catalog);added+=1
        print('ADDED',p['ipa'],len(raw),license,flush=True)
        time.sleep(.6)
    print('TOTAL SAMPLES',len(catalog['samples']), 'ADDED',added,flush=True)


if __name__=='__main__':main()
