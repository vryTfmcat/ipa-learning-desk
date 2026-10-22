import json
import argparse
import os
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

root = Path(__file__).resolve().parent
url = 'http://127.0.0.1:8788/'


def ready():
    try:
        with urllib.request.urlopen(url + 'api/catalog', timeout=1) as response:
            value = json.load(response)
            return value.get('version') == 1 and any(p.get('id') == 'y' for p in value.get('phones', []))
    except Exception:
        return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    if ready():
        if not args.no_browser:
            webbrowser.open(url)
        print('IPA 学习台正在运行：' + url, flush=True)
        return
    runtime = root / 'user-data'
    runtime.mkdir(exist_ok=True)
    log_path = runtime / 'server.log'
    options = {'cwd': root, 'stdin': subprocess.DEVNULL, 'stderr': subprocess.STDOUT,
               'env': {**os.environ, 'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1'}}
    if os.name == 'nt':
        # Independent process: closing the launcher must not stop the study server.
        options['creationflags'] = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        options['start_new_session'] = True
    with log_path.open('ab') as log:
        child = subprocess.Popen([sys.executable, '-u', str(root / 'server.py')], stdout=log, **options)
    for _ in range(50):
        if ready():
            if not args.no_browser:
                webbrowser.open(url)
            print('IPA 学习台已在后台启动：' + url + '。关闭启动窗口不会停止服务。', flush=True)
            break
        if child.poll() is not None:
            raise SystemExit('服务未启动，诊断日志：' + str(log_path))
        time.sleep(.2)
    else:
        child.terminate()
        raise SystemExit('启动超时，请检查 Python 环境。')


if __name__ == '__main__':
    main()
