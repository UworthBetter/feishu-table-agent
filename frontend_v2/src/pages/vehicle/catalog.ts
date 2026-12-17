import type { VehiclePartRow, RepairOrder, VehicleLifecycleResponse } from '../../api/types'
import { ASSEMBLIES, classifyPart, OTHER, type AssemblyName } from './three/classify'
import { EVENT_TEXT, APPROVAL_TEXT } from './model'

// Geometry families are illustrative. No synthetic child parts or price/spec matching here.
const shapes = [
  [/油缸底座|固定底座/, 'mount'],
  [/插销|销轴|销子|定位销/, 'pin'],
  [
    /挡泥|泥板|保险杠|内衬|提架|踏铲板|后盖|侧板|支撑脚|上盖滑道|刮板|锁把|支架|盖板|卡盘|风罩|铲齿|边齿|座包|座椅|坐垫/,
    'panel',
  ],
  [/同步器|同步齿环|差速器|前后外盘|离合器整件/, 'gear'],
  [/减震弹簧|回位弹簧|翻桶弹簧/, 'spring'],
  [
    /充电枪|充电口|充电头|车座锁|电源锁|空调控制面板|控制电器箱|加速器|电子断电器|传感器|物联网屏/,
    'controller',
  ],
  [/启动电动泵|节温器|方向器总成|方向油壶/, 'pump'],
  [/刹车制动器|^刹车$|手刹$|^前后碟刹$/, 'brake'],
  [/操纵杆|方向座|调成臂|连杆|拔叉|前刷臂|涨臂|挂档操纵|档位手丙球/, 'shaft'],
  [/装载机.*瓦|上盖垫|接口垫|全车垫|机缸垫|油底壳垫|防油垫|座圈|凸轮瓦|斯特封|铜卡/, 'seal'],
  [/摇窗机|摇装机|升降机/, 'motor'],
  [/真空胎|直空胎/, 'tire'],
  [/风叶/, 'fan'],
  [/外置LED/, 'light'],
  [/平方线/, 'hose'],
  [/螺丝|螺帽|螺母|铆钉|骑马丝|螺栓/, 'bolt'],
  [
    /油封|垫片|垫子|密封|挡圈|防尘圈|气缸垫|纸垫|衬垫|卡簧|垫圈|皮圈|卡箍|水封|绷带|抱箍|卡扣|止推片|护胎皮|钢丸|衬套|铜套|皮碗|风水圈|活塞环/,
    'seal',
  ],
  [/轴承/, 'bearing'],
  [/气门嘴|接头|活接|喷嘴|喷头|油嘴|火花塞|弯头|管嘴|水枪|气门专用/, 'nozzle'],
  [/轮毂|钢圈|铝轮|万向轮|脚轮/, 'rim'],
  [/内胎/, 'tube'],
  [/轮胎|外胎|真空胎|直空胎|钢丝胎|刚丝胎/, 'tire'],
  [/滤|油水分离|干燥筒|干燥器/, 'filter'],
  [/刹车片|碟刹|刹车皮|刹车块|刹块|脚刹块|刹车锅|刹车总成|刹车蹄/, 'brake'],
  [
    /皮带盘|涨紧轮|滑轮|惰轮|飞轮|压盘|离合器?片|盘总成|摩擦片|钢片|离合钢|离合总成|离合器总成|链轮|齿圈|齿轮(?!箱|泵|油)|主齿/,
    'gear',
  ],
  [
    /控制器|控制板|电脑板|控制系统|电控|显示|仪表|遥控|断路器|开关|接触器|传感器|继电器|转换器|保险丝|定位仪|闪光器|编码器|控制保险|插头|充电器|控制单元/,
    'controller',
  ],
  [/电机|马达|起动机|启动机|发电机/, 'motor'],
  [/电池|电瓶/, 'battery'],
  [/皮带|链条|背带/, 'belt'],
  [/灯|喇叭/, 'light'],
  [/管|线束|电线|线总成|拉线|拉丝|刹车线|刹线|电源线|钢丝绳|充电线|枪头线|铜线|软轴/, 'hose'],
  [/泵|阀|取力器|空调压缩|增压机|齿轮箱|变速箱|方向机|减速器|化油器|差速包|动力单元|助力器/, 'pump'],
  [/滚刷|地滚刷|前主刷/, 'roller'],
  [/扫盘|扫刷|扫把|边刷/, 'brush'],
  [/油缸|气缸|减震|液压缸|柱塞|支撑杆|缸套|活塞|气筒/, 'ram'],
  [/弹簧|弹黄/, 'spring'],
  [/后视镜|反光镜|倒车镜|方镜|下视镜/, 'mirror'],
  [/雨刮|雨刷/, 'wiper'],
  [
    /尾板|玻璃|铁板|钢板|板材|盖板|底座|支架|板门|翻转架|车门|挡泥|泥板|踏板|板簧|底板|挡皮|驾驶室|侧围|轮眉|翼子板|门板|铰链|合页|锁板|锁块|搭扣|机盖|拉手|护皮|斗齿|锁钩|扁铁|角铁|座包|座椅|坐垫|皮条/,
    'panel',
  ],
  [/散热|水箱|油箱|蒸发器|蒸发箱/, 'radiator'],
  [/风扇|叶轮|风页|风机/, 'fan'],
  [
    /半轴|传动轴|一轴|二轴|曲轴|后桥|前桥|轴总成|十字|转向|球头|横拉杆|直拉杆|拉力杆|销|拨叉|刹车杆|联轴器|轴盖|摇臂|弯臂|推拉杆|凸轮轴|支撑臂|伸缩叉|把手|转把|刹车把|扶手|支撑架/,
    'shaft',
  ],
  [/发动机|缸盖|柴油机/, 'engine'],
] as const
export type Shape = (typeof shapes)[number][1]
export interface Part {
  name: string
  shape: Shape | null
  assembly: AssemblyName
  rows: VehiclePartRow[]
}
export const labels = ['车身与附件', '动力与滤芯', '车轮与轮胎', '传动与制动', '灯具与雨刮', '电气与作业']
export const labelOf = (asm: AssemblyName) => labels[ASSEMBLIES.indexOf(asm)]

export function catalog(rows: VehiclePartRow[]) {
  const parts = new Map<string, Part>()
  for (const row of rows) {
    const name = row.part_name
    let part = parts.get(name)
    if (!part) {
      const shape = /修理包|大修包|材料|装饰拆卸/.test(name)
        ? null
        : (shapes.find(([rx]) => rx.test(name))?.[1] ?? null)
      const cls = classifyPart(name, row.spec)
      const ix = /轮毂|轮胎|外胎|内胎|真空胎|直空胎|钢圈|气门嘴|护胎皮|轮轴承|轮\/油封/.test(name)
        ? 2
        : /扫盘|滚刷|边刷|扫刷|尾板|翻桶|液压|高压|水枪|吸盘|作业|油缸|喷头|电瓶|电池|充电|主刷/.test(name)
          ? 5
          : /^(主电机|电机|发动机|起动机|起动马达)|滤芯|油水分离|活塞|气缸盖/.test(name)
            ? 1
            : /雨刷|雨刮|灯|喇叭/.test(name)
              ? 4
              : /镜|铰链|座包|坐垫|板门|门板|车厢|驾驶室/.test(name)
                ? 0
                : /刹|制动|传动|离合|拉杆|减震|半轴|车桥|前桥|后桥/.test(name)
                  ? 3
                  : cls !== OTHER
                    ? ASSEMBLIES.indexOf(cls)
                    : shape === 'panel'
                      ? 0
                      : shape && ['gear', 'shaft', 'bearing', 'spring', 'bolt', 'belt'].includes(shape)
                        ? 3
                        : 5
      part = { name, shape, assembly: ASSEMBLIES[ix], rows: [] }
      parts.set(name, part)
    }
    part.rows.push(row)
  }
  for (const part of parts.values()) part.rows.sort((a, b) => Number(b.preferred) - Number(a.preferred))
  return [...parts.values()]
}

export interface Milestone {
  id: string
  date: string
  type: '资产变更' | '维修工单' | '合规计划' | '当前'
  title: string
  detail: string
  order?: RepairOrder
}
export function milestones(data: VehicleLifecycleResponse) {
  const v = data.vehicle
  const items: Milestone[] = []
  const add = (
    id: string,
    date: string | null | undefined,
    title: string,
    detail: string,
    type: Milestone['type'] = '资产变更',
    order?: RepairOrder,
  ) => {
    if (date) items.push({ id, date: date.slice(0, 10), title, detail, type, order })
  }
  add('buy', v.purchase_date, '购置', '车辆档案')
  add('start', v.start_date, '投入使用', '启用日期')
  add('insured', v.insurance_start_date, '保险起保', '保单记录')
  add('scrap', v.actual_scrap_date, '实际报废', '车辆档案')
  if (!v.actual_scrap_date && v.status !== 'scrapped') {
    add('inspection', v.inspection_due_date, '年检到期', '登记期限', '合规计划')
    add('insurance', v.insurance_due_date, '保险到期', '登记期限', '合规计划')
    add('planned', v.effective_planned_scrap_date, '计划报废', '待核实 · 可能按寿命推算', '合规计划')
  }
  for (const e of data.asset_events) {
    add(
      'asset' + e.id,
      e.created_at,
      EVENT_TEXT[e.event_type] ?? '档案变更',
      [e.from_org_name, e.to_org_name].filter(Boolean).join(' → ') || e.note || '变更记录',
    )
  }
  for (const o of data.repair_timeline) {
    add(
      'order' + o.id,
      o.created_at,
      o.lines.map((l) => l.raw_part_name).join('、') || '维修工单',
      APPROVAL_TEXT[o.approval_status] ?? o.approval_status,
      '维修工单',
      o,
    )
  }
  add(
    'now',
    data.observed_on,
    '当前档案',
    v.status === 'scrapped' ? '报废 / 停用' : v.project_name || '项目待补',
    '当前',
  )
  return items.sort((a, b) => a.date.localeCompare(b.date))
}

// A historical order must reference the exact source row in this vehicle's catalog.
export function orderParts(order: RepairOrder, parts: Part[]) {
  return parts.filter((part) =>
    part.rows.some((r) =>
      order.lines.some(
        (l) =>
          l.catalog_item_id === r.id &&
          l.match_source !== 'anomaly_blocked' &&
          (!l.raw_spec || l.raw_spec === r.spec) &&
          (!l.catalog_meta || l.catalog_meta.part_name === r.part_name),
      ),
    ),
  )
}
export function wheelPosition(order?: RepairOrder) {
  const found = new Set(
    order?.lines.flatMap((l) => l.raw_part_name.match(/(?:左|右)?(?:前|后)(?=轮|胎)/g) ?? []),
  )
  return found.size === 1 ? [...found][0] : null
}

// Only constrain wheel positions explicitly named by the source, never infer a specification.
export function fitsWheel(part: Part, slot?: string | null) {
  if (!slot || part.assembly !== ASSEMBLIES[2]) return true
  const axle = part.name.match(/(前|后)(?=轮|外胎|内胎|真空胎|直空胎|桥|[)）])/)
  return !axle || slot.includes(axle[0])
}
