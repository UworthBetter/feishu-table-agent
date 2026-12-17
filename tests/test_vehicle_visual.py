"""V2 vehicle lifecycle and source-only diagram checks. No changes to live DB."""
import sqlite3

import pytest
from fastapi.testclient import TestClient

from src.fleet_v2 import api, vehicle_visual as visual
from src.fleet_v2.etl_init import run_etl, MOTOR_WORKBOOK, reconcile_three_tables


@pytest.fixture(scope='module')
def fleet(tmp_path_factory):
    if reconcile_three_tables is None or not MOTOR_WORKBOOK.is_file():
        pytest.skip('Full ETL and local source workbooks required for fleet integration')
    db = tmp_path_factory.mktemp('vehicle-3d') / 'fleet.db'
    stats = run_etl(db)
    assert stats['vehicles']['total'] == 388
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(visual, 'ORIGINAL', MOTOR_WORKBOOK)
        patch.setenv('FLEET_V2_DB', str(db))
        with TestClient(api.app) as client:
            yield db, client


def load(fleet, code):
    res = fleet[1].get(f'/api/v2/vehicles/{code}/lifecycle')
    assert res.status_code == 200
    data = res.json()
    assert data['vehicle']['vehicle_id'] == code
    return data


def test_source_and_vehicle_identity(fleet):
    assert fleet[1].get('/api/v2/vehicles/45/lifecycle').status_code == 404
    a = load(fleet, '黄45')
    b = load(fleet, '浅蓝45')
    assert a['visual']['key'] == 'tricycle_dual_bin'
    assert b['visual']['key'] == 'four_wheel_eight_bin'
    assert {r['vehicle_category'] for r in a['visual']['rows']} == {'三轮车'}
    assert {r['vehicle_category'] for r in b['visual']['rows']} == {'八桶车'}
    assert b['depreciation_progress']['start_date'] == b['vehicle']['start_date']
    assert not b['repair_timeline']
    assert b['vehicle']['purchase_date'] is None
    row = next(r for r in b['visual']['rows'] if r['source_row'] == 346)
    assert (row['part_name'], row['unit_price_fen']) == ('尾板油缸', 49500)
    assert not any(r['part_name'] == '油缸漏油修理' for r in b['visual']['rows'])


def test_subtypes_and_no_synthetic_children(fleet):
    get = lambda vid: load(fleet, vid)['visual']
    a = get('苏U90657')
    assert {r['spec'] for r in a['rows'] if r['part_name']=='轮胎'} == {'185R15'}
    assert not any(('轮毂' in r['part_name'] or '螺母' in r['part_name']) for r in a['rows'])
    assert a['front'] == a['rear'] == ''
    assert get('苏E380NU')['key'] == 'farm_dump'
    assert '185R15' not in {r['spec'] for r in get('苏E380NU')['rows']}
    wash = get('苏EYG508')
    assert wash['key'] == 'washer_truck'
    assert {r['vehicle_category'] for r in wash['rows']} == {'重型载货专项作业车','重型载货专项作业车（高压清洗车）'}
    assert not {144,351} & {r['source_row'] for r in wash['rows']}
    assert get('苏EGN512')['key'] == 'sweeper_truck'
    assert get('苏E31768D')['key'] == 'electric_compactor'
    assert get('绿04')['key'] == 'four_wheel_six_bin'
    assert get('绿04')['rows'] == []
    assert get('黄137')['rows'] == []
    assert '高压冲洗车发动机总泵头' in {r['part_name'] for r in get('黄70')['rows']}
    assert '高压冲洗车发动机总泵头' not in {r['part_name'] for r in get('黄45')['rows']}


def test_all_registered_models_and_source_evidence(fleet):
    conn = sqlite3.connect(fleet[0])
    conn.row_factory = sqlite3.Row
    try:
        for v in conn.execute('SELECT * FROM vehicles'):
            info = visual.vehicle_visual(conn, v, v['assigned_supplier'])
            assert info['key'] != 'unknown'
            assert info['message'] or info['rows']
            for r in info['rows']:
                assert r['source_row'] and r['part_name'] and r['quality_flag'] != 'ocr_price_anomaly'
                assert not any(s in r['part_name'] for s in ['保养','补胎','修理','年审','维修'])
        v = conn.execute("SELECT * FROM vehicles WHERE id='苏U90657'").fetchone()
        conn.execute("UPDATE catalog_items SET part_name='未经核实的清单外件' WHERE source_type='motor' AND source_row=10")
        assert not any(r['source_row']==10 for r in visual.vehicle_visual(conn,v,'')['rows'])
        conn.rollback()
    finally:
        conn.close()



def test_merged_source_and_price_verification(tmp_path, monkeypatch):
    from openpyxl import Workbook

    book = Workbook()
    sheet = book.active
    sheet.title = "合并"
    sheet.append(["车辆大类", "物资名称", "规格型号", "单位", "价格"])
    sheet.append(["测试车辆", "轮胎", "185R15", "条", 100])
    sheet.append([None, "反光镜", "测试", "件", 50])
    sheet.merge_cells("A2:A3")
    book.create_sheet("26车辆保险到期明细")
    source = tmp_path / "test.xlsx"
    book.save(source)
    monkeypatch.setattr(visual, "ORIGINAL", source)
    rows, _ = visual._read(source, source.stat().st_mtime_ns, True)
    assert rows[2][:5] == ("测试车辆", "轮胎", "185R15", "条", 10000)
    assert rows[3][:5] == ("测试车辆", "反光镜", "测试", "件", 5000)
