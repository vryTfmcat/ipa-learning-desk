import json
import argparse
import os
import socket
import subprocess
import sys
import time
import webbrowser
from urllib.request import ProxyHandler, build_opener
from pathlib import Path

root = Path(__file__).resolve().parent
port = 18788 if sys.platform == 'darwin' else 8788
url = f'http://127.0.0.1:{port}/'
page_url = url + '#mandarin' if sys.platform == 'darwin' else url
http = build_opener(ProxyHandler({}))


def ready():
    try:
        with http.open(url, timeout=1) as page:
            if sys.platform == 'darwin' and '<title>个人 Unicode 音素机</title>' not in page.read().decode('utf-8'):
                return False
        with http.open(url + 'api/catalog', timeout=1) as response:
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
            webbrowser.open(page_url)
        print('IPA 学习台正在运行：' + url, flush=True)
        return
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=1):
            raise SystemExit(f'端口 {port} 已占用，无法验证为 IPA 学习台：{url}')
    except ConnectionRefusedError:
        pass
    if root.parent.name == 'modules' and (root.parents[1] / 'hub').is_dir():
        runtime = root.parents[1] / 'user-data' / 'ipa'
    else:
        runtime = root / 'user-data'
    runtime.mkdir(parents=True, exist_ok=True)
    log_path = runtime / 'server.log'
    options = {'cwd': root, 'stdin': subprocess.DEVNULL, 'stderr': subprocess.STDOUT,
               'env': {**os.environ, 'PYTHONUTF8': '1', 'PYTHONDONTWRITEBYTECODE': '1'}}
    if os.name == 'nt':
        # Independent process: closing the launcher must not stop the study server.
        options['creationflags'] = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        options['start_new_session'] = True
    with log_path.open('ab') as log:
        child = subprocess.Popen([sys.executable, '-u', str(root / 'server.py'), '--port', str(port), '--store', str(runtime)], stdout=log, **options)
    for _ in range(50):
        if ready():
            if not args.no_browser:
                webbrowser.open(page_url)
            print('IPA 学习台已在后台启动：' + url + '。关闭启动窗口不会停止服务。', flush=True)
            break
        if child.poll() is not None:
            raise SystemExit('服务未启动，诊断日志：' + str(log_path))
        time.sleep(.2)
    else:
        child.terminate()
        raise SystemExit('启动超时，诊断日志：' + str(log_path))


if __name__ == '__main__':
    main()
