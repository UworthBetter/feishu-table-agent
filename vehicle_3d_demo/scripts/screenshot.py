"""用 headless Chrome（SwiftShader WebGL）对 dist/ 截图验证。
用法：先 `cd dist && python3 -m http.server 8765`，再 `python3 scripts/screenshot.py [url]`
"""
import sys, os, json
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8765/index.html'
OUT = os.path.join(os.path.dirname(__file__), '..', 'screenshots')
os.makedirs(OUT, exist_ok=True)
ARGS = ['--headless=new', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl',
        '--ignore-gpu-blocklist', '--window-size=1920,1080', '--enable-unsafe-swiftshader']

SHOTS = [
    ('01_suU90657_assembled', "await d.selectVehicle('suU90657'); await d.setShellMode('solid'); await d.setExplode(0);"),
    ('02_suU90657_exploded', "await d.selectVehicle('suU90657'); await d.setExplode(1);"),
    ('03_suU90657_xray_power', "await d.selectVehicle('suU90657'); await d.setShellMode('xray'); await d.setExplode(0.35); await d.clickAssembly('动力与油液三滤');"),
    ('04_suEYG508_exploded', "await d.selectVehicle('suEYG508'); await d.setShellMode('solid'); await d.setExplode(1);"),
    ('05_suEYG508_work', "await d.selectVehicle('suEYG508'); await d.setExplode(1); await d.clickAssembly('电气/作业总成');"),
    ('06_suEYG508_xray', "await d.selectVehicle('suEYG508'); await d.setShellMode('xray'); await d.setExplode(0);"),
    ('07_fen07_assembled', "await d.selectVehicle('fen07'); await d.setShellMode('solid'); await d.setExplode(0);"),
    ('08_fen07_exploded', "await d.selectVehicle('fen07'); await d.setExplode(1); await d.clickAssembly('电气/作业总成');"),
    ('02_suU90657_exploded_part', "await d.selectVehicle('suU90657'); await d.setExplode(0.9); await d.clickAssembly('动力与油液三滤');"),
    ('03_fen07_sweeper_photo', "await d.selectVehicle('fen07'); await d.setExplode(1);"),
]
ASM = ['车身外壳', '动力与油液三滤', '四轮与轮胎', '离合/传动底盘', '灯具与雨刮', '电气/作业总成']
for vid in ['suU90657', 'suEYG508', 'fen07']:
    for i, a in enumerate(ASM):
        SHOTS.append((f'focus_{vid}_{i}', f"await d.selectVehicle('{vid}'); await d.setExplode(0.9); await d.clickAssembly('{a}');"))

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=ARGS)
    pg = b.new_page(viewport={'width': 1920, 'height': 1080})
    pg.on('console', lambda m: m.type in ('error', 'warning') and errors.append(f'[{m.type}] {m.text}'))
    pg.on('pageerror', lambda e: errors.append(f'[pageerror] {e}'))
    pg.goto(URL, wait_until='load')
    pg.wait_for_function('window.__demo')
    pg.evaluate('window.__demo.ready')
    only = sys.argv[2].split(',') if len(sys.argv) > 2 else None
    for name, js in SHOTS:
        if only and not any(o in name for o in only):
            continue
        pg.evaluate(f"async () => {{ const d = window.__demo; await d.setShellMode('solid'); {js} await new Promise(r => setTimeout(r, 300)); }}")
        path = os.path.join(OUT, name + '.png')
        pg.screenshot(path=path)
        # 采样画布像素，确认不是黑屏
        stat = pg.evaluate("""() => { const c = document.querySelector('#three'); const g = document.createElement('canvas');
          g.width = 160; g.height = 90; const x = g.getContext('2d'); x.drawImage(c, 0, 0, 160, 90);
          const d = x.getImageData(0, 0, 160, 90).data; let lit = 0, sum = 0;
          for (let i = 0; i < d.length; i += 4) { const l = d[i] + d[i+1] + d[i+2]; sum += l; if (d[i+3] > 0 && l > 90) lit++; }
          return { litRatio: lit / (160*90), avg: sum / (160*90*3) }; }""")
        print(name, json.dumps(stat))
    # 报修单预览
    pg.evaluate("async () => { const d = window.__demo; await d.selectVehicle('suU90657'); await d.setExplode(1); await d.clickAssembly('四轮与轮胎'); document.querySelector('#toRepair').click(); }")
    pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(OUT, '09_repair_preview.png'))
    print('state', pg.evaluate('window.__demo.state'))
    b.close()

print('console errors/warnings:', len(errors))
for e in errors:
    print('  ', e)
