/**
 * 一键填入的真实报修样例：均取自项目内真实来源（API 契约联调原文 / 智能体内核用例），不做任何改写。
 */
export interface RepairSample {
  label: string
  source: string
  text: string
}

export const REPAIR_SAMPLES: RepairSample[] = [
  {
    label: '永联环卫 · 50号八桶车雨刮',
    source: 'API_SPEC 联调原文',
    text: '永联环卫，50 号四轮八桶车\n①雨刮臂断了，雨刮片坏了。换雨刮臂一套。\n②换 550 型 雨刮片一个 。',
  },
  {
    label: '兆丰片区 · L32 反光镜',
    source: 'agent.py 内核用例',
    text: '兆丰片区L32号三轮车换一个反光镜。',
  },
]
