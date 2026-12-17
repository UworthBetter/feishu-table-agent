// 从 data/sample_parts.json 生成前端数据 src/data/vehicles.json
// 价格 / 规格 / 单位 逐字取自原始文件，不做任何修改或补全。
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyPart, ASSEMBLIES, OTHER } from '../src/classify.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = JSON.parse(readFileSync(resolve(root, 'data/sample_parts.json'), 'utf8'));
const rows = src.rows;

const CAT_GENERAL = '通用';
const CAT_LIGHT_DUMP = '轻型自卸货车';
const CAT_WASHER = '重型载货专项作业车\n（高压清洗车）';
const CAT_HEAVY_SWEEPER = '重型载货专项作业车\n（扫路车）';

function pick(cat) {
  return rows.filter((r) => r['车辆大类'] === cat);
}

function toPart(r) {
  const price = r['价格'];
  return {
    row: r._row,
    category: r['车辆大类'],
    name: r['物资名称'],
    spec: r['规格型号'] ?? '',
    unit: r['单位'] ?? '',
    price: price === null || price === undefined || price === '' ? null : price,
    nameFilled: !!r._name_filled,
    assembly: classifyPart(r['物资名称'], r['规格型号'] ?? ''),
  };
}

function buildParts(cats) {
  const parts = cats.flatMap((c) => pick(c)).map(toPart);
  const dist = Object.fromEntries([...ASSEMBLIES, OTHER].map((a) => [a, 0]));
  for (const p of parts) dist[p.assembly]++;
  return { parts, dist };
}

const general = pick(CAT_GENERAL);
const lightDump = pick(CAT_LIGHT_DUMP);
const washer = pick(CAT_WASHER);

const v1 = buildParts([CAT_LIGHT_DUMP, CAT_GENERAL]);
const v2 = buildParts([CAT_WASHER, CAT_GENERAL]);

const rowRange = (list) => `${Math.min(...list.map((r) => r._row))}–${Math.max(...list.map((r) => r._row))}`;

const vehicles = [
  {
    id: 'suU90657',
    plate: '苏U90657',
    type: '轻型自卸货车',
    model: 'dump',
    info: [
      ['车辆类型', '轻型自卸货车'],
      ['财务编号', 'CJ-Y-10009'],
      ['资产原值', '135,115.05 元'],
      ['折旧状态', '已满折旧'],
      ['候选轮胎规格', '185R15'],
    ],
    partsSource: `配件价目表（合并）· 车辆大类「${CAT_LIGHT_DUMP}」${lightDump.length} 条（原表第 ${rowRange(lightDump)} 行）+「通用」${general.length} 条`,
    hasParts: true,
    ...v1,
  },
  {
    id: 'suEYG508',
    plate: '苏EYG508',
    type: '重型载货专项作业车（高压清洗车）',
    model: 'washer',
    info: [
      ['车辆类型', '重型载货专项作业车'],
      ['专项用途', '高压清洗车'],
    ],
    partsSource: `配件价目表（合并）· 车辆大类「重型载货专项作业车（高压清洗车）」${washer.length} 条（原表第 ${rowRange(washer)} 行）+「通用」${general.length} 条`,
    hasParts: true,
    ...v2,
  },
  {
    id: 'fen07',
    plate: '粉07',
    type: '扫路车（非机动车）',
    model: 'sweeper',
    info: [
      ['车辆类型', '扫路车'],
      ['资产编号', 'CD-JX-00009'],
      ['资产原值', '145,299.15 元'],
      ['启用日期', '2017-10-29'],
      ['所在项目', '钢村嘉园'],
      ['使用状态', '在用'],
    ],
    photo: './assets/saoluche_CD-JX-00009.jpg',
    photoCaption: '粉07 扫路车 CD-JX-00009 资产实拍图',
    refPhoto: './assets/baojieche_CD-Y-10064.jpg',
    refPhotoCaption: '同类非机动车实拍：电动三轮双桶保洁车 CD-Y-10064（仅作参考）',
    partsSource: '暂无非机动车专属配件价目表（待导入或手动填报）',
    hasParts: false,
    noPartsNote: `配件表中「重型载货专项作业车（扫路车）」大类（${pick(CAT_HEAVY_SWEEPER).length} 条）为机动车重型扫路车价目，未确认适用于粉07，未作套用。`,
    parts: [],
    dist: Object.fromEntries([...ASSEMBLIES, OTHER].map((a) => [a, 0])),
  },
];

// 校验：条数守恒 + 字段逐字一致
const expect = { suU90657: lightDump.length + general.length, suEYG508: washer.length + general.length };
for (const v of vehicles.filter((v) => v.hasParts)) {
  const sum = Object.values(v.dist).reduce((a, b) => a + b, 0);
  if (sum !== expect[v.id] || v.parts.length !== expect[v.id]) throw new Error(`${v.id} 条数不一致: ${sum} vs ${expect[v.id]}`);
  for (const p of v.parts) {
    const r = rows.find((x) => x._row === p.row);
    if (r['价格'] !== p.price && !(p.price === null && (r['价格'] == null || r['价格'] === ''))) throw new Error(`价格不一致 row ${p.row}`);
    if (r['物资名称'] !== p.name || (r['规格型号'] ?? '') !== p.spec || (r['单位'] ?? '') !== p.unit) throw new Error(`字段不一致 row ${p.row}`);
  }
}

const out = {
  generatedAt: new Date().toISOString(),
  source: '真实配件价目表 real_vehicle_table_lite.xlsx「合并」表（data/sample_parts.json）',
  assemblies: ASSEMBLIES,
  other: OTHER,
  vehicles,
};

mkdirSync(resolve(root, 'src/data'), { recursive: true });
writeFileSync(resolve(root, 'src/data/vehicles.json'), JSON.stringify(out, null, 2));
mkdirSync(resolve(root, 'public/assets'), { recursive: true });
for (const f of ['saoluche_CD-JX-00009.jpg', 'baojieche_CD-Y-10064.jpg']) {
  copyFileSync(resolve(root, 'data', f), resolve(root, 'public/assets', f));
}

for (const v of vehicles) {
  console.log(`${v.plate}: ${v.parts.length} 条`);
  for (const [k, n] of Object.entries(v.dist)) console.log(`  ${k.padEnd(10, '　')} ${n}`);
}
