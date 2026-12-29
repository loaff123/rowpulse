"""Run the same interaction tests on a staged project subpath and the published site."""
import argparse
import subprocess
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import sys
import tempfile
from threading import Thread
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parent))
from release import WEB, ROOT, get
from reference import check as verify


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def check(browser,url,w,h,out):
    errors=[]
    seen=set()

    def open_page():
        page=browser.new_page(viewport=dict(width=w,height=h),has_touch=w<=390)
        page.set_default_timeout(10000)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text) if m.type in ('warning','error') else None)
        page.on('requestfailed',lambda r:errors.append(r.url) if r.failure!='net::ERR_ABORTED' else None)
        page.on('response',lambda r:seen.add(r.url) if r.ok or r.status==304 else errors.append(str(r.status)))
        return page,page.locator

    page,L=open_page()

    def click(id):
        L('#'+id).click()

    def layout():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors

    rig=json.loads(get('examples/rig.json'))
    def download(id):
        with page.expect_download() as d:
            click(id)
        return d.value.path().read_bytes()

    def validate(job,exp):
        case=download('file')
        assert json.loads(case)==job
        data=download('json')
        report=json.loads(data)
        assert report['job']==job and verify(report)
        with tempfile.TemporaryDirectory() as d:
            inp=Path(d)/'input.json'
            inp.write_bytes(case)
            for op,actual in [('plan',data),('csv',download('csv'))]:
                args=[str(exp)] if op=='csv' else []
                assert actual==subprocess.check_output(['node','cli.mjs',op,str(inp),*args],cwd=ROOT)
        layout()

    def ready():
        expect(L('#title')).to_have_text('Rolling shutter banding')
        expect(L('#stats')).to_contain_text('3100 µs')
        expect(L('#list button')).to_have_count(12)
        expect(L('#leftValue')).to_contain_text('69.09%')
        expect(L('#rightValue')).to_contain_text('1.61%')
        expect(L('#proof tbody tr')).to_have_count(3)
        layout()

    def snap(lang):
        page.evaluate('scrollTo(0,0)')
        page.mouse.move(0,0)
        page.screenshot(path=out/f'{lang}-{w}.png',full_page=True)

    page.goto(url,wait_until='networkidle')
    ready()
    snap('en')
    validate(rig,500)
    if w<=950:
        L('#compare').select_option('4000')
        expect(L('#leftValue')).to_contain_text('6.86%')
        L('#compare').select_option('500')
    canvas=L('#a')
    before=canvas.evaluate('e=>e.toDataURL()')
    L('#shift').press('End')
    expect(L('#phaseValue')).to_have_text('+10000 µs')
    assert before!=canvas.evaluate('e=>e.toDataURL()')
    L('#probe').press('End')
    expect(L('#probeValue')).to_contain_text('239')
    click('restore')
    assert before==canvas.evaluate('e=>e.toDataURL()')
    L('button[value="3000"]').press('Enter')
    expect(L('#leftValue')).to_contain_text('1.97%')
    L('#shift').press('ArrowRight')
    validate(rig,3000)
    L('button[value="500"]').press('Space')
    click('lang')
    expect(L('html')).to_have_attribute('lang','zh-Hans')
    expect(L('#title')).to_have_text('卷帘快门条纹')
    layout()
    snap('zh')
    click('help')
    expect(L('#guide')).to_be_visible()
    page.keyboard.press('Escape')
    click('lang')
    L('#sample').select_option('sensor')
    expect(L('#rightValue')).to_contain_text('0.00%')
    validate(json.loads(get('examples/sensor.json')),2500)
    click('edit')
    L('#height').fill('0')
    click('apply')
    expect(L('#invalid')).to_be_visible()
    L('#load').set_input_files(ROOT/'evidence/damaged.json')
    expect(L('#invalid')).to_contain_text('Invalid input')
    L('#load').set_input_files(ROOT/'examples/rig.json')
    expect(L('#height')).to_have_value('240')
    L('#limit').fill('0')
    click('apply')
    expect(L('#stats')).to_contain_text('None')
    validate(dict(rig,limit=0),500)
    click('edit')
    tiny=dict(height=2,line=[1,1],lights=[[100000,50000,1]],exposures=[99999],limit=0)
    L('#load').set_input_files(dict(name='sorted.json',mimeType='application/json',buffer=json.dumps(tiny,sort_keys=True).encode()))
    expect(L('#height')).to_have_value('2')
    click('apply')
    expect(L('#leftValue')).to_contain_text('＜0.01%')
    data=download('json')
    assert json.loads(data)['rows'][0]['spread']==1
    with tempfile.TemporaryDirectory() as temp:
        f=Path(temp)/'sorted.json'
        f.write_text(json.dumps(tiny,sort_keys=True))
        assert data==subprocess.check_output(['node','cli.mjs','plan',str(f)],cwd=ROOT)
    layout()
    click('edit')
    L('#lights').fill('100,0,1')
    click('apply')
    expect(L('#intro')).to_contain_text('All lights off')
    click('edit')
    big=json.loads(get('evidence/benchmark.json'))['stress'][1]['job']
    L('#load').set_input_files(dict(name='big.json',mimeType='application/json',buffer=json.dumps(big).encode()))
    expect(L('#height')).to_have_value('4096')
    click('apply')
    expect(L('#list button')).to_have_count(48)
    assert len(download('csv').splitlines())==4097
    layout()
    click('lang')
    layout()
    page.reload(wait_until='networkidle')
    ready()
    assert all(url+f in seen for f in WEB if f not in ('.nojekyll','LICENSE','index.html'))
    assert all(u.startswith(url) for u in seen),seen
    assert not errors,errors
    page.close()
    print('PASS',w,h,'EN ZH, keyboard, probe, offset, reset, two examples, imports, downloads, independent check, stress, reload, console',flush=True)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('output',type=Path)
    ap.add_argument('--live',action='store_true')
    args=ap.parse_args()
    args.output.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        if args.live:
            url='https://loaff123.github.io/rowpulse/'
        else:
            stage=Path(temp)/'rowpulse'
            stage.mkdir()
            for f in WEB:
                (stage/f).parent.mkdir(exist_ok=True,parents=True)
                shutil.copyfile(ROOT/f,stage/f)
            srv=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Quiet(*a,directory=temp))
            Thread(target=srv.serve_forever,daemon=True).start()
            url=f'http://127.0.0.1:{srv.server_port}/rowpulse/'
        for f in WEB:
            if f!='.nojekyll':
                with urlopen(url+('' if f=='index.html' else f),timeout=25) as r:
                    assert r.read()==get(f),f
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        if not args.live:
            p=browser.new_page()
            p.route('**/examples/rig.json',lambda route:route.fulfill(status=200,body='broken'))
            p.goto(url)
            expect(p.locator("#error")).to_contain_text("Examples unavailable")
            expect(p.locator('#edit')).to_be_disabled()

            p.unroute('**/examples/rig.json')
            p.reload()
            expect(p.locator('#stats')).to_contain_text('3100 µs')
            p.close()
        print(url,browser.version,flush=True)
        for w,h in [(1366,900),(390,844),(320,720),(768,1024)]:
            check(browser,url,w,h,args.output)
        browser.close()
        if not args.live:
            srv.shutdown()
            srv.server_close()


if __name__=='__main__':
    main()
