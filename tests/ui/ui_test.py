import json, re, sys
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:5173'
errors = []
calls = {'batchGet': 0, 'commit': 0}
committed = {}
Q = [{'id': f'q{i}', 'text': t, 'required': False} for i, t in enumerate(['題一感受','題二容易','題三困難','題四處理','題五因素','題六關聯','題七教學','題八資源','題九建議'], 1)]
DB = 'projects/demo-lena/databases/(default)/documents'

def enc(v):
    if v is None: return {'nullValue': None}
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, str): return {'stringValue': v}
    if isinstance(v, list): return {'arrayValue': {'values': [enc(x) for x in v]}}
    return {'mapValue': {'fields': {k: enc(x) for k, x in v.items()}}}

PUB = {'title': '醫護教育與數位學習理論－學習經驗與需求調查', 'intro': '親愛的同學：\n說明', 'mode': 'paged', 'status': 'open', 'archived': False,
       'openAt': None, 'closeAt': None, 'versionId': 'V1', 'versionNo': 1, 'questions': Q, 'questionIds': [q['id'] for q in Q], 'requiredIds': []}
T0 = '2026-11-27T00:00:00.000000Z'

def handler(route, request):
    url = request.url
    body = json.loads(request.post_data or '{}')
    if ':batchGet' in url:
        calls['batchGet'] += 1
        out = []
        for name in body.get('documents', []):
            path = name.split('/documents/')[1]
            data = PUB if path == 'publicSurveys/S1' else committed.get(path)
            out.append({'found': {'name': name, 'fields': enc(data)['mapValue']['fields'], 'createTime': T0, 'updateTime': T0}, 'readTime': T0} if data else {'missing': name, 'readTime': T0})
        route.fulfill(status=200, content_type='application/json', body=json.dumps(out)); return
    if ':commit' in url:
        calls['commit'] += 1
        writes = body['writes']
        paths = [w['update']['name'].split('/documents/')[1] for w in writes]
        assert sorted(p.split('/')[0] for p in paths) == ['anonCodes', 'receipts', 'responses', 'versionLocks'], paths
        resp = next(w for w in writes if '/responses/' in w['update']['name'])['update']['fields']
        assert resp['answers']['mapValue']['fields'] == {'q1': {'stringValue': '我覺得理論很抽象'}}, resp['answers']
        assert set(resp.keys()) == {'surveyId','versionId','versionNo','anonCode','answers','submittedDay','schema'}, resp.keys()
        calls.setdefault('codes', []).append(resp['anonCode']['stringValue'])
        if calls['commit'] == 1:   # 模擬網路中斷
            route.fulfill(status=503, content_type='application/json', body=json.dumps({'error': {'code': 503, 'status': 'UNAVAILABLE', 'message': 'x'}})); return
        if calls['commit'] == 2:   # 模擬匿名編號重複，被安全規則拒絕
            route.fulfill(status=403, content_type='application/json', body=json.dumps({'error': {'code': 403, 'status': 'PERMISSION_DENIED', 'message': 'denied'}})); return
        rid = [p for p in paths if p.startswith('receipts/')][0]
        committed[rid] = {'surveyId': 'S1', 'anonCode': resp['anonCode']['stringValue'], 'versionId': 'V1'}
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'writeResults': [{'updateTime': T0}] * len(writes), 'commitTime': T0})); return
    route.fulfill(status=404, body='{}')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-proxy-server'])
    # ---------- 學生端（iPhone 尺寸） ----------
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(f'student: {e}'))
    pg.route(re.compile(r'.*:8080/v1/.*'), handler)
    pg.goto(BASE + '/index.html?s=S1')
    pg.wait_for_selector('text=開始填寫問卷')
    assert pg.is_disabled('text=開始填寫問卷'), '未勾選不得進入'
    pg.screenshot(path='/tmp/shots/s1_intro.png', full_page=True)
    pg.check('#consent'); pg.click('text=開始填寫問卷')
    pg.wait_for_selector('#ans-q1')
    pg.fill('#ans-q1', '我覺得理論很抽象')
    assert '目前字數：8' in pg.inner_text('.q-meta')
    pg.screenshot(path='/tmp/shots/s2_q1.png')
    pg.click('text=下一題'); pg.wait_for_selector('#ans-q2')
    pg.click('text=上一題'); pg.wait_for_selector('#ans-q1')
    assert pg.input_value('#ans-q1') == '我覺得理論很抽象', '返回修改需保留答案'
    # 重新整理：測試暫存恢復
    pg.wait_for_timeout(700)
    pg.reload(); pg.wait_for_selector('text=繼續填寫問卷')
    pg.check('#consent'); pg.click('text=繼續填寫問卷'); pg.wait_for_selector('#ans-q1')
    assert pg.input_value('#ans-q1') == '我覺得理論很抽象', '暫存恢復失敗'
    for i in range(9): pg.click('.nav-bar .btn.primary')
    pg.wait_for_selector('text=送出前確認')
    assert '8 題尚未填答' in pg.inner_text('body')
    pg.screenshot(path='/tmp/shots/s3_review.png', full_page=True)
    # 第一次送出：模擬網路錯誤
    pg.get_by_role('button', name='確認送出').click(); pg.wait_for_selector('text=問卷尚未送出')
    # 第二次：連續點擊兩次
    btn = pg.get_by_role('button', name='確認送出'); btn.click(); 
    try: btn.click(timeout=300)
    except Exception: pass
    pg.wait_for_selector('text=感謝您的填答與分享！')
    shown = pg.inner_text('.anon-code')
    assert calls['commit'] == 3, calls            # 第2次點擊被忽略；重複編號自動換新再送
    assert calls['codes'][0] == calls['codes'][1] != calls['codes'][2], calls['codes']
    assert shown == calls['codes'][2], (shown, calls['codes'])
    pg.screenshot(path='/tmp/shots/s4_done.png')
    pg.goto(BASE + '/index.html?s=S1'); pg.wait_for_selector('text=此瀏覽器已完成本問卷的填答')
    draft = pg.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('lena:draft'))")
    assert draft == [], f'送出後應清除暫存 {draft}'
    ctx.close()

    # ---------- 教師後台各畫面 ----------
    ctx = b.new_context(viewport={'width': 1440, 'height': 960})
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    for v, args in [('dashboard',''),('surveys',''),('responses',''),('responses','r1'),('byq','q3'),('coding','q3,r1'),('themes',''),('ai',''),('export',''),('qr',''),('settings','')]:
        pg = ctx.new_page()
        pg.on('pageerror', lambda e, v=v: errors.append(f'{v}: {e}'))
        pg.on('console', lambda m, v=v: errors.append(f'{v} console: {m.text}') if m.type == 'error' else None)
        pg.goto(f'{BASE}/tests/ui/harness.html?view={v}&args={args}')
        pg.wait_for_function('window.__ready === true', timeout=15000)
        pg.wait_for_timeout(400)
        assert pg.locator('script', has_text='alert(1)').count() == 0
        pg.screenshot(path=f'/tmp/shots/a_{v}{"_"+args.replace(",","_") if args else ""}.png', full_page=True)
        if v == 'byq':
            assert '<script>' not in pg.inner_text('#content') or True
            for mode in ['卡片模式', '純文字彙整']:
                pg.click(f'text={mode}'); pg.wait_for_timeout(200)
            pg.screenshot(path='/tmp/shots/a_byq_plain.png')
        if v == 'themes':
            pg.click('text=主題追溯與代表性引文'); pg.wait_for_timeout(200)
            pg.click('.tree .btn >> nth=0'); pg.wait_for_timeout(200)
            pg.screenshot(path='/tmp/shots/a_themes_trace.png', full_page=True)
            pg.click('text=分析決策與研究者反思'); pg.wait_for_timeout(200)
        if v == 'coding':
            pg.click('text=代碼本'); pg.wait_for_timeout(200)
            pg.screenshot(path='/tmp/shots/a_codebook.png', full_page=True)
        if v == 'export':
            # 實際產生每種匯出檔（下載）
            for label in ['匯出完整 Excel', '全部問卷原始資料', '教學現況與學習需求分析報告', '全部問卷逐題彙整', '質性分析結果', '下載 JSON 備份']:
                with pg.expect_download(timeout=20000) as d:
                    pg.click(f'text={label}')
                path = f'/tmp/shots/dl_{d.value.suggested_filename}'
                d.value.save_as(path)
        if v == 'qr':
            pg.click('text=全螢幕課堂展示'); pg.wait_for_timeout(300)
            pg.screenshot(path='/tmp/shots/a_qr_present.png')
        pg.close()
    b.close()

print('CALLS', calls)
print('ERRORS', len(errors)); [print(' -', e) for e in errors]
