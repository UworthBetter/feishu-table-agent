import json
from playwright.sync_api import sync_playwright
ARGS = ['--headless=new','--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']
errors=[]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=ARGS)
    pg = b.new_page(viewport={'width':1920,'height':1080})
    pg.on('console', lambda m: m.type in ('error','warning') and errors.append(m.type+': '+m.text))
    pg.on('pageerror', lambda e: errors.append('pageerror: '+str(e)))
    pg.goto('http://127.0.0.1:8765/index.html', wait_until='load')
    pg.wait_for_function('window.__demo'); pg.evaluate('window.__demo.ready')
    W = "await new Promise(r=>setTimeout(r,1500));"
    pg.evaluate("async()=>{const d=window.__demo; await d.selectVehicle('suU90657'); await d.setShellMode('xray'); await d.setExplode(0);" + W + "}")
    pg.screenshot(path='screenshots/01_suU90657_assembled.png')
    pg.evaluate("async()=>{const d=window.__demo; await d.selectVehicle('suU90657'); await d.setShellMode('solid'); await d.setExplode(0.9); await d.clickAssembly('动力与油液三滤');" + W + "}")
    pg.screenshot(path='screenshots/02_suU90657_exploded_part.png')
    pg.evaluate("async()=>{const d=window.__demo; await d.selectVehicle('fen07'); await d.setShellMode('solid'); await d.setExplode(1);" + W + "}")
    pg.screenshot(path='screenshots/03_fen07_sweeper_photo.png')
    # UI interaction test via real clicks
    pg.evaluate("async()=>{const d=window.__demo; await d.selectVehicle('suEYG508'); await d.setExplode(0);}")
    pg.get_by_text('一键爆炸拆解').first.click(); pg.wait_for_timeout(2500)
    print('slider after explode btn:', pg.evaluate("document.querySelector('input[type=range]')?.value"))
    pg.screenshot(path='screenshots/verify_ui_click_explode_suEYG508.png')
    b.close()
print('errors', errors)
