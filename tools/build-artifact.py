# index.html を Claude の Artifact 用（head/body なし・CSS インライン）に変換する
import re, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
out = pathlib.Path(sys.argv[1])
html = (root / 'index.html').read_text()
css = (root / 'css/style.css').read_text()
head = re.search(r'<head>(.*)</head>', html, re.S).group(1)
body = re.search(r'<body>(.*)</body>', html, re.S).group(1)
title = re.search(r'<title>.*?</title>', head).group(0)
desc = re.search(r'<meta name="description"[^>]*>', head).group(0)
importmap = re.search(r'<script type="importmap">.*?</script>', head, re.S).group(0)
page = f'''{title}
{desc}
<style>
{css}
</style>
{importmap}
{body.strip()}
'''
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(page)
print('wrote', out, len(page))
