// 配件 → 拆解总成 归类规则（复用自 vehicle_3d_demo/src/classify.js 并补齐非机动车常见件）
export const ASSEMBLIES = [
  '车身外壳',
  '动力与油液三滤',
  '四轮与轮胎',
  '离合/传动底盘',
  '灯具与雨刮',
  '电气/作业总成',
] as const

export type AssemblyName = (typeof ASSEMBLIES)[number]

export const OTHER = '其他/未归类'

export const ASSEMBLY_COLORS: Record<AssemblyName, string> = {
  车身外壳: '#4fc3ff',
  动力与油液三滤: '#ff9f43',
  四轮与轮胎: '#9be15d',
  '离合/传动底盘': '#b98cff',
  灯具与雨刮: '#ffd84d',
  '电气/作业总成': '#2ee6c5',
}

interface ClassifyRule {
  assembly: AssemblyName
  test: (name: string, spec: string) => boolean
}

export const RULES: ClassifyRule[] = [
  // 1. 轮胎、内胎、补胎、气门嘴、轮毂轴承与轮油封
  { assembly: '四轮与轮胎', test: (n) => /轮胎|内胎|外胎|补胎|气门嘴|垫带|轮毂|钢圈|轮轴承|轮\/?油封|^后轴承$/.test(n) },
  // 2. 灯具、雨刮、喇叭
  { assembly: '灯具与雨刮', test: (n) => /灯|雨刮|喇叭/.test(n) },
  // 3. 车身外壳：车厢、栏板、车门、后视镜、座椅、挡泥
  { assembly: '车身外壳', test: (n) => /栏板|方管|扁铁|车门|车厢|驾驶室|玻璃|镜|座椅|拉手|门锁|挡泥|车篷/.test(n) },
  // 4. 上装作业：高压水泵 / 抽水 / 喷头 / 管路 / 取力器 / 自卸液压
  {
    assembly: '电气/作业总成',
    test: (n, s) =>
      /高压|抽水|取力器|喷头|洒水|叶轮|水封|进出垫子|钢丝管|卡箍|阀门|齿轮泵|专用调压阀/.test(n) ||
      (/水管/.test(n) && !/发动机/.test(n)) ||
      (/水泵/.test(n) && /中联/.test(s)),
  },
  // 5. 电气（优先于“转向”等传动关键字）
  { assembly: '电气/作业总成', test: (n) => /保险丝|电瓶|电池|充电器|控制器|传感器|GPS|定位仪|线束/.test(n) },
  // 6. 离合 / 变速箱 / 传动轴 / 车桥 / 转向 / 制动 / 底盘保养
  {
    assembly: '离合/传动底盘',
    test: (n) =>
      /变速箱|速箱|离合|压盘|分离轴承|传动轴|十字|齿轮|档|挡|一轴|二轴|主齿|止推片|卡簧|六角件|导向轴承|飞轮|驱动|后桥|钢板|转向|横拉杆|方向机|刹车|刹把|刹线|制动|碟刹|鼓刹|打气泵|黄油|链条|链轮|轴承/.test(
        n,
      ),
  },
  // 7. 发动机本体、油液、三滤、冷却与皮带
  {
    assembly: '动力与油液三滤',
    test: (n) =>
      /机油|防冻液|冷却液|玻璃水|滤|油水分离|发动机|水箱|节温器|水泵|皮带|涨紧轮|惰轮|风扇|散热|油底壳|上盖垫|热器垫|防油垫|排气管|尿素|油封/.test(
        n,
      ),
  },
  // 8. 其余电气件：起动机、发电机、空调、电机、开关、阀
  { assembly: '电气/作业总成', test: (n) => /起动机|发电机|启动|电机|开关|空调|气控阀|摇装机/.test(n) },
]

export function classifyPart(name: string, spec = ''): AssemblyName | typeof OTHER {
  for (const r of RULES) {
    if (r.test(name, spec)) return r.assembly
  }
  return OTHER
}

/** 将后端 part_wear_by_zone 的区域名映射为 3D 拆解总成 */
export function zoneToAssembly(zone: string, isMotor: boolean): AssemblyName | null {
  if (zone === '轮胎/轮毂') return '四轮与轮胎'
  if (zone === '制动系统' || zone === '传动/轴承/转向') return '离合/传动底盘'
  if (zone === '灯光/电路') return '灯具与雨刮'
  if (zone === '车身/雨刮/后视镜') return '车身外壳'
  if (zone === '动力/电池/充电') return isMotor ? '动力与油液三滤' : '电气/作业总成'
  if (zone === '保养/油液/滤芯') return '动力与油液三滤'
  return null
}
