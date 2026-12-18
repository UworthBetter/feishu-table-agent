"""只读单车模型与清单。清单定位不参与核价，不生成在装或维修事实。"""
from __future__ import annotations

import logging
import re
import sqlite3
from functools import lru_cache
from pathlib import Path
from zipfile import BadZipFile

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException

from . import ROOT
from .etl_init import FINANCE_WORKBOOK, MODEL_3D_MAP, MOTOR_WORKBOOK, _clean, _compact_cat, _yuan_to_fen

ORIGINAL = ROOT / "docs/data/8.10车辆信息表+配件清单表（含价格版）.xlsx"
CONTRACT = ROOT / "data/pdf_catalogs.xlsx"

# Only an exact plate + type from the register may refine a body.
_REMARKS = {
    "高压清洗车": "washer_truck", "清洒车": "water_sprinkler",
    "扫路车": "sweeper_truck", "洗扫车": "wash_sweeper", "环卫扫路车": "sweeper_truck",
    "扫地车": "sweeper_truck", "后装式垃圾压缩车": "garbage_compactor",
    "新能源压缩式垃圾车": "electric_compactor", "垃圾转运车": "refuse_transfer",
    "其他垃圾清运车": "refuse_transfer", "厨余垃圾车": "food_waste",
    "清障车": "tow_truck", "农用车": "farm_dump", "养护车": "maintenance_truck",
}
_TYPES = {
    **MODEL_3D_MAP, "四轮六桶车": "four_wheel_six_bin", "电动扫地车": "sweeper_compact",
    "扫路车": "sweeper_electric", "高压清洗车": "tricycle_washer",
    "管道疏通车": "tricycle_drain", "洒水车": "tricycle_sprinkler",
    "装载机/大3吨": "wheel_loader_large", "电动双桶拉桶车": "tricycle_cart",
    "小型专用客车": "van_special", "轻型普通货车": "box_truck_light",
}
_BASE = "重型载货专项作业车"
_WASHER_PARTS = {"高压冲洗车发动机总泵头", "高压皮管", "高压接头(铜接头)", "泵头总成", "水枪"}
_SPECIAL = {_BASE + s for s in ("（扫路车）", "（高压清洗车）", "（加装雾泡机）")}
_SERVICE = re.compile(
    r"验车|年审|保养|补胎|调换|维修|修理|检修|救援|拆装|打胶|清理|翻新|电焊|整形|喷漆|"
    r"调节栏杆|调换|加固|切割|修电|整修|^修|^加.*油|^拖车$|打黄油|调整|钣金|截短|拆解|"
    r"机油$|^机油/|机油/主机|齿轮油|防冻液|液压油$|刹车油$|黄油$|冷冻油|冷媒|清洗剂|自补液|红胶|材料费|"
    r"打磨|优化升级|拆卸|切胎定位|化油器清洗|焊材|防凝剂|尾气净化液|启动液|^扫地车$"
)


@lru_cache(maxsize=1)
def _washer_assets(stamp: int):
    """A batch asset code alone never establishes that a vehicle is a tricycle."""
    result = {}
    book = load_workbook(FINANCE_WORKBOOK, read_only=True, data_only=True)
    try:
        for n, row in enumerate(book.active.values, 1):
            code, name, sticker = map(_clean, row[1:4])
            if sticker and code and "三轮" in name and re.search("清洗|冲洗", name):
                result.setdefault((code, sticker), []).append((n, name))
        return result
    finally:
        book.close()


def _source_rows(sheet, columns):
    """Standalone Fleet V2 needs just two named sheets and the Excel source row numbers."""
    merged = {}
    for region in sheet.merged_cells.ranges:
        value = sheet.cell(region.min_row, region.min_col).value
        for r in range(region.min_row, region.max_row + 1):
            for c in range(region.min_col, min(columns, region.max_col) + 1):
                merged[r, c] = value
    for index, cells in enumerate(sheet.iter_rows(min_row=2, max_col=columns), 2):
        if not any(cell.value is not None for cell in cells):
            continue
        values = []
        for col, cell in enumerate(cells, 1):
            value = merged.get((index, col), cell.value)
            if type(value) is int and re.fullmatch(r"0{2,}", cell.number_format or ""):
                value = str(value).zfill(len(cell.number_format))
            values.append(value)
        yield index, values


@lru_cache(maxsize=3)
def _read(path: Path, stamp: int, motor: bool):
    """Cache workbook evidence only. Never share a vehicle, order or DB price across modes."""
    evidence, notes = {}, {}
    if motor:
        book = load_workbook(path, data_only=False, keep_links=False)
        try:
            for _, row in _source_rows(book["26车辆保险到期明细"], 6):
                if row[2] and row[2] != "/":
                    notes.setdefault((_clean(row[2]), _clean(row[1])), set()).add(_clean(row[5]))
            for index, row in _source_rows(book["合并"], 5):
                cat, name, spec, unit, price = row
                evidence[index] = (_compact_cat(cat), _clean(name), _clean(spec), _clean(unit),
                                   _yuan_to_fen(price), "MOTOR-TENDER-8.10", "机动车招标目录", "")
        finally:
            book.close()
    else:
        book = load_workbook(path, read_only=True, data_only=True)
        try:
            rows = book["统一清单"].values
            header = next(rows)
            for index, values in enumerate(rows, 2):
                r = dict(zip(header, values))
                evidence[index] = tuple(_clean(r[k]) for k in ("车辆大类", "物资名称", "规格型号", "单位")) + (
                    _yuan_to_fen(r["价格"]), _clean(r["归档编号"]), _clean(r["供应商"]), _clean(r["品牌"]))
        finally:
            book.close()
    return evidence, notes


def vehicle_visual(conn: sqlite3.Connection, v: sqlite3.Row, supplier: str) -> dict:
    kind = v["vehicle_type"]
    cat = _compact_cat(v["contract_category"])
    motor = bool(v["is_motor"]) and cat != "摩托车"
    path = (ORIGINAL if ORIGINAL.is_file() else MOTOR_WORKBOOK) if motor else CONTRACT
    out = {"key": _TYPES.get(kind, "unknown"), "remark": "", "sheet": "合并" if motor else "统一清单",
           "workbook": path.name, "rows": [], "message": "", "front": v["front_spec"], "rear": v["rear_spec"]}
    washer = False
    try:
        evidence, notes = _read(path, path.stat().st_mtime_ns, motor)
        if (not motor and kind == "高压清洗车" and cat == "其他车辆" and v["sticker_code"]
                and FINANCE_WORKBOOK.is_file()):
            matches = _washer_assets(FINANCE_WORKBOOK.stat().st_mtime_ns).get((v["asset_code"], v["sticker_code"]), [])
            if len(matches) == 1:
                n, name = matches[0]
                washer = True
                cat = "三轮车"
                out["remark"] = name
                out["basis"] = f"车辆清单第 {n} 行核对贴码及资产编码，仅展示三轮清洗设备候选"
    except (OSError, KeyError, ValueError, BadZipFile, InvalidFileException, StopIteration, IndexError):
        logging.getLogger(__name__).exception("Cannot verify vehicle workbook %s", path.name)
        out["message"] = "源表暂不可读，已暂停配件拆解"
        return out

    remarks = notes.get((v["plate"], kind), set())
    if len(remarks) == 1:
        remark = next(iter(remarks))
        out.update(remark=remark, key=_REMARKS.get(remark, out["key"]))
    if len(remarks) > 1 or not cat or cat in {"其他车辆", "通用", "保养"} or out["key"] == "unknown":
        out["message"] = "未找到明确的车型专属清单，仅展示整车"
        return out
    categories = [cat, _BASE] if cat in _SPECIAL else [cat]
    source = "motor" if motor else "nonmotor"
    rows = conn.execute(
        """SELECT * FROM catalog_items WHERE source_type=? AND vehicle_category IN (?,?)
           ORDER BY source_row, id""", (source, categories[0], categories[-1]))
    seen = set()
    for r in rows:
        index = r["source_row"]
        if index in seen or index not in evidence or r["quality_flag"] == "ocr_price_anomaly":
            continue
        ref = evidence[index]
        # New/manual/catalog-edited rows may not silently become source-backed geometry.
        if ref != tuple(r[key] for key in ("vehicle_category", "part_name", "spec", "unit", "unit_price_fen",
                                           "contract_no", "supplier", "brand")):
            continue
        name = r["part_name"]
        if not name or _SERVICE.search(name) or "四桶车" in name and kind != "电动三轮四桶车":
            continue
        if cat == "三轮车" and (name in _WASHER_PARTS) != washer:
            continue
        seen.add(index)
        out["rows"].append({**{k: r[k] for k in (
            "id", "source_row", "part_name", "spec", "brand", "unit", "unit_price_fen", "supplier",
            "vehicle_category", "contract_no", "quality_flag", "raw_flags", "page_no")},
            "preferred": r["supplier"] == supplier})
    if not out["rows"]:
        out["message"] = "当前车型没有通过源表核对的配件"
    return out
