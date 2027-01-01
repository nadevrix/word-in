# The friends' voices, made on this computer with Kokoro (Apache 2.0).  nice uv run -q --with kokoro-onnx --with soundfile python tools/voices.py
import json, os, subprocess, numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
K = os.path.expanduser('~/apps/kokoro'); k = Kokoro(K + '/kokoro-v1.0.onnx', K + '/voices-v1.0.bin')
s = json.load(open('tools/script.json')); out = {}
for l in s['lines']:
    p = s['people'].get(l['who'], {'voice': 'af_heart', 'speed': 1.1})
    w, sr = k.create(l['text'], voice=p['voice'], speed=p['speed'], lang='en-us'); w = np.trim_zeros(np.where(np.abs(w) < .002, 0, w))
    sf.write('/tmp/v.wav', w, sr); subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', '/tmp/v.wav', '-b:a', '64k', f"public/voices/{l['id']}.mp3"], check=True)
    # how open the mouth is, 25 times a second
    n = sr // 25; e = [float(np.sqrt(np.mean(w[i:i + n] ** 2))) for i in range(0, len(w), n)]; top = max(e) or 1
    out[l['id']] = {'who': l['who'], 'text': l['text'], 'long': round(len(w) / sr, 2), 'mouth': [round(min(1, x / top * 1.15), 2) for x in e]}
json.dump(out, open('public/voices/lines.json', 'w')); print({i: v['long'] for i, v in out.items()})
