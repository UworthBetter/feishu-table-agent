import {
  buildDump,
  buildFourWheelBin,
  buildSedanVan,
  buildSweeper,
  buildTricycle,
  buildTwoWheel,
  buildWasher,
  type BuildModelOptions,
  type BuiltVehicleModel,
} from './models'

import { fitBody, loader, truckBody } from './variants'

export type BuilderKey = 'tricycle' | 'four_wheel_bin' | 'two_wheel' | 'sedan_van' | 'sweeper' | 'washer' | 'dump' | 'loader'

export interface Resolved3DModel {
  builderKey: BuilderKey
  archetypeLabel: string
  build: (opts: BuildModelOptions) => BuiltVehicleModel
}

const REGISTRY: Record<string, { builderKey: BuilderKey; archetypeLabel: string; variant?: string }> = {
  tricycle_dual_bin: { builderKey: 'tricycle', archetypeLabel: '电动三轮双桶保洁车', variant: 'dual_bin' },
  tricycle_four_bin: { builderKey: 'tricycle', archetypeLabel: '电动三轮四桶保洁车', variant: 'four_bin' },
  tricycle_dump: { builderKey: 'tricycle', archetypeLabel: '电动三轮自卸车', variant: 'dump' },
  tricycle_cargo: { builderKey: 'tricycle', archetypeLabel: '电动三轮清运车', variant: 'cargo' },

  four_wheel_eight_bin: { builderKey: 'four_wheel_bin', archetypeLabel: '电动四轮八桶清运车', variant: 'eight_bin' },
  four_wheel_cargo: { builderKey: 'four_wheel_bin', archetypeLabel: '电动四轮后挂清运车', variant: 'cargo' },
  four_wheel_dump: { builderKey: 'four_wheel_bin', archetypeLabel: '电动四轮自卸车', variant: 'dump' },
  patrol_car: { builderKey: 'four_wheel_bin', archetypeLabel: '四轮电动巡逻车', variant: 'patrol' },

  ebike_two_wheel: { builderKey: 'two_wheel', archetypeLabel: '两轮电瓶车', variant: 'ebike' },
  motorcycle: { builderKey: 'two_wheel', archetypeLabel: '两轮摩托车', variant: 'motorcycle' },

  sedan: { builderKey: 'sedan_van', archetypeLabel: '乘用轿车', variant: 'sedan' },
  sedan_mini: { builderKey: 'sedan_van', archetypeLabel: '微型电动车', variant: 'mini' },
  van: { builderKey: 'sedan_van', archetypeLabel: '小型普通/专用客车', variant: 'van' },
  bus_medium: { builderKey: 'sedan_van', archetypeLabel: '中型普通客车', variant: 'bus' },

  sweeper_truck: { builderKey: 'dump', archetypeLabel: '环卫扫路车' },
  sweeper_electric: { builderKey: 'sweeper', archetypeLabel: '电动扫路车' },
  wash_sweeper: { builderKey: 'dump', archetypeLabel: '洗扫车' },
  tricycle_cart: { builderKey: 'tricycle', archetypeLabel: '双桶拉桶车', variant: 'dual_bin' },
  tricycle_washer: { builderKey: 'tricycle', archetypeLabel: '小型高压清洗车', variant: 'tank' },
  tricycle_drain: { builderKey: 'tricycle', archetypeLabel: '小型管道疏通车', variant: 'tank' },
  tricycle_sprinkler: { builderKey: 'tricycle', archetypeLabel: '小型洒水车', variant: 'tank' },
  four_wheel_six_bin: { builderKey: 'four_wheel_bin', archetypeLabel: '四轮六桶车', variant: 'six_bin' },
  farm_dump: { builderKey: 'dump', archetypeLabel: '农用自卸车' },
  tow_truck: { builderKey: 'dump', archetypeLabel: '清障车' },
  maintenance_truck: { builderKey: 'dump', archetypeLabel: '养护车' },
  refuse_transfer: { builderKey: 'dump', archetypeLabel: '垃圾清运车' },
  food_waste: { builderKey: 'dump', archetypeLabel: '厨余垃圾车' },
  electric_compactor: { builderKey: 'dump', archetypeLabel: '新能源压缩式垃圾车' },
  box_truck_light: { builderKey: 'dump', archetypeLabel: '轻型普通货车' },
  van_special: { builderKey: 'sedan_van', archetypeLabel: '小型专用客车', variant: 'van' },
  sweeper_compact: { builderKey: 'sweeper', archetypeLabel: '紧凑型扫地机' },

  washer_truck: { builderKey: 'washer', archetypeLabel: '高压清洗/管道疏通车' },
  water_sprinkler: { builderKey: 'washer', archetypeLabel: '环卫洒水车' },

  dump_truck_light: { builderKey: 'dump', archetypeLabel: '轻型自卸货车' },
  dump_truck_medium: { builderKey: 'dump', archetypeLabel: '中型自卸货车' },
  dump_truck_heavy: { builderKey: 'dump', archetypeLabel: '重型自卸货车' },
  special_truck_light: { builderKey: 'dump', archetypeLabel: '轻型特殊结构货车' },
  special_truck_medium: { builderKey: 'dump', archetypeLabel: '中型特殊结构货车' },
  special_truck_heavy: { builderKey: 'dump', archetypeLabel: '重型特殊结构货车' },
  work_truck_light: { builderKey: 'dump', archetypeLabel: '轻型专项作业车' },
  work_truck_medium: { builderKey: 'dump', archetypeLabel: '中型专项作业车' },
  work_truck_heavy: { builderKey: 'dump', archetypeLabel: '重型专项作业车' },
  flatbed_truck_light: { builderKey: 'dump', archetypeLabel: '轻型栏板/普通货车' },
  pickup_truck: { builderKey: 'dump', archetypeLabel: '轻型多用途货车' },
  garbage_compactor: { builderKey: 'dump', archetypeLabel: '压缩式垃圾车' },
  wheel_loader: { builderKey: 'loader', archetypeLabel: '2 吨装载机' },
  wheel_loader_large: { builderKey: 'loader', archetypeLabel: '大 3 吨装载机', variant: 'large' },
}

export function resolve3DModel(modelKey: string | null | undefined, isMotor?: boolean): Resolved3DModel {
  const key = (modelKey ?? '').trim()
  const entry =
    REGISTRY[key] ??
    (key.includes('tricycle')
      ? { builderKey: 'tricycle' as const, archetypeLabel: '电动三轮车', variant: 'dual_bin' }
      : key.includes('four_wheel')
        ? { builderKey: 'four_wheel_bin' as const, archetypeLabel: '电动四轮车', variant: 'eight_bin' }
        : key.includes('sweeper')
          ? { builderKey: 'sweeper' as const, archetypeLabel: '环卫扫路车' }
          : key.includes('washer') || key.includes('sprinkler')
            ? { builderKey: 'washer' as const, archetypeLabel: '清洗作业车' }
            : key.includes('sedan') || key.includes('van') || key.includes('bus')
              ? { builderKey: 'sedan_van' as const, archetypeLabel: '乘用/客运车辆' }
              : isMotor === false
                ? { builderKey: 'tricycle' as const, archetypeLabel: '非机动车通用模型', variant: 'dual_bin' }
                : { builderKey: 'dump' as const, archetypeLabel: '工程作业货车' })

  const { builderKey, archetypeLabel, variant } = entry
  const build = (opts: BuildModelOptions) => {
    const merged: BuildModelOptions = { ...opts, variant: opts.variant ?? variant }
    switch (builderKey) {
      case 'tricycle':
        return fitBody(buildTricycle(merged), key)
      case 'four_wheel_bin':
        return fitBody(buildFourWheelBin(merged), key)
      case 'two_wheel':
        return buildTwoWheel(merged)
      case 'sedan_van':
        return fitBody(buildSedanVan(merged), key)
      case 'sweeper':
        return fitBody(buildSweeper(merged), key)
      case 'washer':
        return fitBody(buildWasher(merged), key)
      case 'dump':
        return truckBody(buildDump(merged),key)
      case 'loader':
        return loader(merged)
    }
  }

  return { builderKey, archetypeLabel, build }
}
