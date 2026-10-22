import json
from pathlib import Path

root=Path(__file__).resolve().parent
catalog=json.loads((root/'data/catalog.json').read_text(encoding='utf-8'))
phones={p['id']:p for p in catalog['phones']}
lines=['# 第三方资源与许可','',
       '2026-10-21：每条参考按下面列出的单文件许可使用，未裁剪或转码。原文件、来源说明、取得途径、日期、版本/时间戳和哈希见 `data/catalog.json`。',
       '经 IPA Chart 公共副本取得的文件，已逐一核对 SHA-1 与 Commons 当前原件一致；不一致的副本未收入。',
       '许可链接适用于对应音频，不把它们重新标为 MIT，也不暗示原作者认可本工具。修改或再次分发时保留署名与来源，并满足相应许可条件。',
       '', '| 目标 | 作者 | 单文件来源 | 许可 |','| --- | --- | --- | --- |']
for s in catalog['samples']:
    lines.append(f"| [{phones[s['phone']]['ipa']}] | {s['author'].replace('|','/')} | [{s.get('title') or s['id']}]({s['source']}) | [{s['license']}]({s['license_url']}) |")
lines += ['', '来源标注和数字文件已经核查；未经语音学专家实听审定。部分参考含元音语境，不等于纯孤立音；完整内容描述保存在每条媒体说明中。',
          '', '## 可选本机合成', '',
          '调用个人已有“英语发声打字机”的 SpeechService（原项目 MIT，全文见原项目 LICENSE），不复制完整应用。eSpeak NG 自身许可见 https://github.com/espeak-ng/espeak-ng/blob/master/COPYING ，本项目不打包引擎。',
          '', '## 知识分类与外部链接', '',
          '分类事实对照 IPA 官方表；中文说明为本项目学习摘要。没有复制交互表界面。Seeing Speech 和 IPA 交互表仅为外链，不复制其影像。自己的录音不附加参考音频的第三方许可。']
(root/'ATTRIBUTION.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
