/**
 * Fleet V2 API 类型定义 —— 严格对齐 `src/fleet_v2/API_SPEC.md` 与 `src/fleet_v2/api.py`。
 * 金额：`*_fen` 为整数分、`*_yuan` 为元；未知值为 `null`（绝不以 0 代替）。
 * 日期：ISO `YYYY-MM-DD`，时间戳含 `+08:00`。
 */

export type ISODate = string
export type ISODateTime = string
export type Fen = number
export type Yuan = number
export type TrafficLight = 'green' | 'yellow' | 'red'
export type VehicleStatus = 'active' | 'scrapped'
export type ApprovalStatus = 'auto_approved' | 'pending' | 'approved' | 'rejected'
export type DepreciationBucket = '未知' | '折旧中' | '已满折旧' | '折旧临期' | '账外无折旧' | (string & {})

/* ------------------------------------------------------------------ */
/* 1. Dashboard                                                        */
/* ------------------------------------------------------------------ */

export interface DashboardQuery {
  dept?: string
  /** 项目名或 org_id */
  project?: string
  start_date?: ISODate
  end_date?: ISODate
  q?: string
  as_of?: ISODate
}

export interface OrgOption {
  id: string
  division: string | null
  dept: string | null
  project_name: string
  status: string
}

export interface DashboardKpis {
  total_vehicles: number
  active_vehicles: number
  scrapped_vehicles: number
  motor_vehicles: number
  nonmotor_vehicles: number
  total_original_value_yuan: Yuan
  total_residual_value_yuan: Yuan
  lifetime_repair_fen: Fen
  lifetime_repair_yuan: Yuan | null
  annual_repair_fen: Fen
  annual_repair_yuan: Yuan | null
  range_repair_fen: Fen
  range_repair_yuan: Yuan | null
  year_avg_repair_fen: Fen | null
  year_avg_repair_yuan?: Yuan | null
  month_avg_repair_fen: Fen | null
  month_avg_repair_yuan?: Yuan | null
  max_single_order_fen: Fen | null
  max_single_order_yuan?: Yuan | null
  order_count: number
  pending_approvals: number
  reminders_total: number
}

export interface DeptDistributionItem {
  dept: string
  vehicle_count: number
  active_count: number
  total_original_value_yuan: Yuan
  repair_fen: Fen
  order_count: number
}

export interface ProjectDistributionItem {
  org_id: string
  dept: string
  project_name: string
  status: string
  vehicle_count: number
  active_count: number
  repair_fen: Fen
  order_count: number
}

export interface MonthlyTrendItem {
  month: string // YYYY-MM
  order_count: number
  total_fen: Fen
  catalog_fen: Fen
  overprice_fen: Fen
  total_yuan: Yuan | null
  catalog_yuan: Yuan | null
}

export interface LifecycleDistribution {
  active: number
  scrapped: number
  inspection_due: number
  insurance_due: number
  planned_scrap_due: number
}

export type ReminderKind = 'inspection' | 'insurance' | 'planned_scrap'

export interface ReminderItem {
  vehicle_id: string
  vehicle_type: string | null
  dept: string
  project_name: string
  kind: ReminderKind
  code: string
  due_date: ISODate
  days_left: number
  threshold_days: number
  level: TrafficLight
  message: string
}

export interface DashboardReminders {
  inspection: ReminderItem[]
  insurance: ReminderItem[]
  planned_scrap: ReminderItem[]
  total: number
  all: ReminderItem[]
}

/** 客户标准 16 列（A–P）+ 展示元数据 */
export interface Detail16ColRow {
  code: string
  name: string | null
  model: string | null
  purchased: ISODate | null
  inspection: ISODate | null
  planned_retirement: ISODate | null
  retired: ISODate | null
  insurance_start: ISODate | null
  premium_fen: Fen | null
  claimed: boolean | null
  claim_paid_fen: Fen | null
  lifetime_fen: Fen | null
  annual_fen: Fen | null
  year_avg_fen: Fen | null
  month_avg_fen: Fen | null
  max_order_fen: Fen | null
  dept: string
  project_name: string
  org_id: string
  status: VehicleStatus | string
  depreciation_status: DepreciationBucket
  insurance_due_date: ISODate | null
  model_3d_key: string | null
  reminders_count: number
}

export interface DashboardResponse {
  as_of: ISODate
  filters: { dept: string | null; project: string | null; start_date: string | null; end_date: string | null; q: string | null }
  filter_options: { departments: string[]; projects: OrgOption[] }
  kpis: DashboardKpis
  dept_distribution: DeptDistributionItem[]
  project_distribution: ProjectDistributionItem[]
  monthly_trend: MonthlyTrendItem[]
  depreciation_distribution: Record<DepreciationBucket, number>
  lifecycle_distribution: LifecycleDistribution
  reminders: DashboardReminders
  detail_16col: Detail16ColRow[]
}

/* ------------------------------------------------------------------ */
/* 2. Orders（智能体分析留痕）                                          */
/* ------------------------------------------------------------------ */

export interface OrdersQuery {
  vehicle_id?: string
  org_id?: string
  traffic_light?: TrafficLight
  approval_status?: ApprovalStatus
  start_date?: ISODate
  end_date?: ISODate
  limit?: number
  offset?: number
}

export interface LifecycleWarning {
  level: TrafficLight
  code: string
  message: string
}

export interface AgentTraceStep {
  round: number
  tool: string
  args: Record<string, unknown>
  duration_ms?: number
  llm_ms?: number
  result_count?: number
  status?: string
  [extra: string]: unknown
}

export interface CatalogMeta {
  supplier?: string
  contract_no?: string
  page_no?: number
  vehicle_category?: string
  part_name?: string
  spec?: string
  brand?: string
  quality_flag?: string
  [extra: string]: unknown
}

export interface OrderLine {
  line_no: number
  raw_part_name: string
  raw_spec: string | null
  quantity: number | null
  catalog_item_id: number | null
  match_source: string | null
  catalog_unit_fen: Fen | null
  catalog_unit_yuan: Yuan | null
  catalog_subtotal_fen: Fen | null
  overprice_fen: Fen | null
  catalog_meta: CatalogMeta | null
  [extra: string]: unknown
}

export interface RepairOrder {
  id: string
  vehicle_id: string | null
  org_id_snapshot: string | null
  org_name_snapshot: string | null
  raw_text: string
  reported_project: string | null
  reported_shop: string | null
  symptom: string | null
  declared_total_fen: Fen | null
  computed_total_fen: Fen | null
  catalog_total_fen: Fen | null
  catalog_total_yuan: Yuan | null
  overprice_fen: Fen | null
  traffic_light: TrafficLight
  approval_status: ApprovalStatus
  lifecycle_warnings: LifecycleWarning[]
  agent_trace: AgentTraceStep[]
  created_at: ISODateTime
  lines: OrderLine[]
  [extra: string]: unknown
}

export interface OrdersResponse {
  total: number
  counts_by_light: Partial<Record<TrafficLight, number>>
  counts_by_approval: Partial<Record<ApprovalStatus, number>>
  orders: RepairOrder[]
}

export interface IntakeRequest {
  raw_text: string
  save?: boolean
  allow_web_search?: boolean
}

export interface IntakeResponse extends Partial<RepairOrder> {
  order_id: string | null
  saved: boolean
  vehicle: Record<string, unknown> | null
  elapsed_ms: number
  [extra: string]: unknown
}

export interface ApproveRequest {
  decision: 'approved' | 'rejected'
  reviewer?: string
  note?: string
}

export interface ApproveResponse {
  ok: boolean
  order_id: string
  previous_status: ApprovalStatus
  approval_status: ApprovalStatus
  reviewed_at: ISODateTime
  order: RepairOrder
}

/* ------------------------------------------------------------------ */
/* 3. Panorama（全车队全景图）                                          */
/* ------------------------------------------------------------------ */

export interface PanoramaQuery {
  dept?: string
  project?: string
  status?: VehicleStatus
}

export type HealthCounts = Partial<Record<TrafficLight, number>>

export interface PanoramaVehicle {
  vehicle_id: string
  sticker_code: string | null
  plate: string | null
  is_motor: boolean
  vehicle_type: string | null
  contract_category: string | null
  assigned_supplier: string | null
  status: VehicleStatus | string
  depreciation_status: DepreciationBucket
  depreciation_ratio: number | null
  planned_scrap_date: ISODate | null
  model_3d_key: string | null
  health_light: TrafficLight
  health_reasons: string[]
  order_count: number
  reminders_count: number
}

export interface PanoramaProject {
  org_id: string
  project_name: string
  status: string
  merged_into_id: string | null
  aliases: string[]
  vehicle_count: number
  health_counts: HealthCounts
  vehicles: PanoramaVehicle[]
}

export interface PanoramaDept {
  dept: string
  vehicle_count: number
  health_counts: HealthCounts
  projects: PanoramaProject[]
}

export interface PanoramaDivision {
  division: string
  vehicle_count: number
  health_counts: HealthCounts
  departments: PanoramaDept[]
}

export interface PanoramaResponse {
  as_of: ISODate
  summary: { total_orgs: number; total_vehicles: number; health_counts: HealthCounts }
  tree: PanoramaDivision[]
  reconciliation: {
    summary: Record<string, number>
    asset_qty_discrepancies: { asset_code: string; t1_name: string; t1_qty: number; t2_qty: number; diff: number }[]
    motor_only_in_insurance: string[]
    motor_only_in_finance: string[]
    [extra: string]: unknown
  }
}

/* ------------------------------------------------------------------ */
/* 4. Vehicle lifecycle（单车 3D 全生命周期）                           */
/* ------------------------------------------------------------------ */

export interface DepreciationProgress {
  unit_original_value: Yuan | null
  residual_value: Yuan | null
  expected_life_months: number | null
  depreciated_months: number | null
  remaining_months: number | null
  ratio: number | null
  status: DepreciationBucket
  start_date: ISODate | null
  purchase_date: ISODate | null
  planned_scrap_date: ISODate | null
  actual_scrap_date: ISODate | null
}

export interface PartWearZone {
  zone: string
  repair_count: number
  total_qty: number
  total_spend_fen: Fen
  total_spend_yuan: Yuan | null
  last_repaired_at: ISODate | null
  top_parts: { part_name: string; count: number }[]
}

export interface MaintenanceSuggestion {
  priority: 'high' | 'medium' | 'low' | (string & {})
  type: string
  message: string
}

export interface VehicleAssetEvent {
  id: number
  event_type: string
  from_org_id: string | null
  from_org_name: string
  to_org_id: string | null
  to_org_name: string
  payload: Record<string, unknown>
  note: string
  created_at: ISODateTime
}

export interface VehicleLifecycleCard {
  vehicle_id: string
  sticker_code: string | null
  sticker_color: string | null
  sticker_num: number | null
  plate: string | null
  is_motor: boolean
  vehicle_type: string | null
  model: string | null
  contract_category: string | null
  assigned_supplier: string | null
  status: VehicleStatus | string
  org_id: string | null
  division?: string | null
  dept: string | null
  project_name: string | null
  org_status: string | null
  asset_code?: string
  asset_type?: string
  unit_original_value: Yuan | null
  expected_life_months: number | null
  depreciated_months: number | null
  residual_value: Yuan | null
  start_date: ISODate | null
  purchase_date: ISODate | null
  inspection_due_date: ISODate | null
  planned_scrap_date: ISODate | null
  actual_scrap_date: ISODate | null
  insurance_start_date: ISODate | null
  insurance_due_date: ISODate | null
  insurance_premium_fen: Fen | null
  claimed_this_year: boolean | null
  annual_claim_fen: Fen | null
  model_3d_key: string | null
  depreciation_ratio: number | null
  depreciation_status: DepreciationBucket
  effective_planned_scrap_date: ISODate | null
  reminders: {
    kind: ReminderKind
    code: string
    due_date: ISODate
    days_left: number
    threshold_days: number
    level: TrafficLight
    message: string
  }[]
  recent_12m_repair_fen: Fen
  repair_to_value_ratio: number | null
  lifecycle_warnings: LifecycleWarning[]
  [extra: string]: unknown
}

export interface VehiclePartRow {
  id: number
  source_row: number
  part_name: string
  spec: string
  unit: string
  brand: string
  supplier: string
  contract_no: string
  vehicle_category: string
  preferred: boolean
  quality_flag: string
  raw_flags: string
  page_no: number | null
  unit_price_fen: number | null
}

export interface VehicleLifecycleResponse {
  observed_on?: string
  visual?: {
    key: string
    remark: string
    workbook: string
    sheet: string
    basis?: string
    message: string
    front: string
    rear: string
    rows: VehiclePartRow[]
  }
  vehicle: VehicleLifecycleCard
  depreciation_progress: DepreciationProgress
  asset_events: VehicleAssetEvent[]
  repair_timeline: RepairOrder[]
  part_wear_by_zone: PartWearZone[]
  maintenance_suggestions: MaintenanceSuggestion[]
}

/* ------------------------------------------------------------------ */
/* 5. Agent chat & change drafts                                       */
/* ------------------------------------------------------------------ */

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface AgentChatRequest {
  message: string
  history?: ChatMessage[]
  allow_web_search?: boolean
}

export interface PendingDraft {
  draft_id: string
  action: string
  status: string
  preview: {
    action: string
    before: Record<string, unknown> | null
    after: Record<string, unknown> | null
    impact_summary: string
    [extra: string]: unknown
  }
  created_at: ISODateTime
}

export interface AgentChatResponse {
  reply: string
  pending_drafts: PendingDraft[]
  agent_trace: AgentTraceStep[]
  elapsed_ms: number
}

export type ChangeAction =
  | 'create_org'
  | 'rename_org'
  | 'merge_org'
  | 'dissolve_org'
  | 'transfer_vehicle'
  | 'buy_vehicle'
  | 'scrap_vehicle'
  | 'update_vehicle'
  | 'update_rule'

export interface PreviewChangeRequest {
  action: ChangeAction | (string & {})
  params: Record<string, unknown>
}

export interface PreviewChangeResponse {
  ok: boolean
  draft: PendingDraft
}

export interface CommitChangeResponse {
  ok: boolean
  committed: boolean
  draft_id: string
  action: string
  event_ids: number[]
  summary: string
}

/* ------------------------------------------------------------------ */
/* 6. Catalog / external suppliers / rules / excel                     */
/* ------------------------------------------------------------------ */

export type QualityFlag = 'ok' | 'ocr_price_anomaly' | 'unit_missing'

export interface CatalogQuery {
  q?: string
  source_type?: 'motor' | 'nonmotor'
  supplier?: string
  vehicle_category?: string
  quality_flag?: QualityFlag
  in_scope?: boolean
  limit?: number
  offset?: number
}

export interface CatalogItem {
  id: number
  source_type: 'motor' | 'nonmotor'
  supplier: string
  contract_no: string | null
  source_row: number | null
  page_no: number | null
  vehicle_category: string | null
  part_name: string
  spec: string | null
  brand: string | null
  unit: string | null
  unit_price_fen: Fen | null
  unit_price_yuan: Yuan | null
  quality_flag: QualityFlag
  in_scope: boolean
  ocr_conf: number | null
  updated_at?: string
  /** 曾被人工新增或修订 */
  manual_edited?: boolean
  /** 被核价明细引用的次数（graph / 单条接口返回） */
  ref_count?: number
}

export interface CatalogGraphResponse {
  total: number
  quality_counts: Partial<Record<QualityFlag, number>>
  /** 非机动车车型大类 → 主责供应商 */
  supplier_routing: Record<string, string>
  motor_supplier: string
  items: CatalogItem[]
}

export interface CatalogItemReference {
  order_id: string
  vehicle_id: string | null
  created_at: string
  traffic_light: TrafficLight
  raw_part_name: string
  raw_spec: string | null
  quantity: number | null
  declared_unit_fen: Fen | null
  catalog_unit_fen: Fen | null
  overprice_fen: Fen | null
}

export interface CatalogAuditLog {
  id: number
  item_id: number
  action: 'create' | 'update'
  before: Record<string, unknown> | null
  after: Record<string, unknown>
  note: string
  created_at: string
}

export interface CatalogItemDetailResponse {
  item: CatalogItem
  references: CatalogItemReference[]
  audit_logs: CatalogAuditLog[]
}

export interface CatalogItemCreateRequest {
  source_type: 'motor' | 'nonmotor'
  supplier?: string
  vehicle_category: string
  part_name: string
  spec?: string
  brand?: string
  unit?: string
  unit_price_yuan?: number | null
  in_scope?: boolean | null
  price_verified?: boolean
  note?: string
}

export interface CatalogItemUpdateRequest {
  supplier?: string
  vehicle_category?: string
  part_name?: string
  spec?: string
  brand?: string
  unit?: string
  unit_price_yuan?: number | null
  in_scope?: boolean | null
  price_verified?: boolean
  note?: string
}

export interface CatalogItemMutationResponse {
  ok: boolean
  item: CatalogItem
  changed?: string[]
  before?: Record<string, unknown>
  fts_indexed?: boolean | null
}

export interface CatalogResponse {
  total: number
  suppliers: string[]
  categories: string[]
  quality_counts: Partial<Record<QualityFlag, number>>
  items: CatalogItem[]
}

export interface ExternalSuppliersQuery {
  q?: string
  vehicle_type?: string
  limit?: number
}

export interface ExternalSupplierItem {
  id: number
  part_name: string
  spec: string
  vehicle_type: string
  supplier_name: string
  price_fen: Fen | null
  price_yuan: Yuan | null
  source_url: string
  snippet: string
  fetched_at: ISODateTime
}

export interface ExternalSuppliersResponse {
  total: number
  items: ExternalSupplierItem[]
}

export interface RuleItem {
  key: string
  value: unknown
  description?: string
  updated_at?: ISODateTime
  [extra: string]: unknown
}

export interface RuleAuditLog {
  id: number
  rule_key: string
  old_value: unknown
  new_value: unknown
  note: string | null
  created_at: ISODateTime
}

export interface RulesResponse {
  rules: RuleItem[]
  rules_map: Record<string, unknown>
  audit_logs: RuleAuditLog[]
}

export type RulesUpdateRequest =
  | { key: string; value: unknown; note?: string }
  | { updates: { key: string; value: unknown }[]; note?: string }

export interface RulesUpdateResponse extends RulesResponse {
  ok: boolean
  applied: { key: string; before: unknown; after: unknown }[]
}

export type ExcelFormat = 'standard_16col' | 'full'

export interface ExcelExportQuery {
  format?: ExcelFormat
  dept?: string
  project?: string
  as_of?: ISODate
}

export interface ExcelExportResult {
  blob: Blob
  filename: string
  format: string | null
  vehicles: number | null
}

export interface ExcelImportQuery {
  format?: 'auto' | ExcelFormat
  dry_run?: boolean
  note?: string
}

export interface ExcelImportResponse {
  format: ExcelFormat
  dry_run: boolean
  committed?: boolean
  summary: Record<string, number>
  warnings: string[]
}

/* ------------------------------------------------------------------ */
/* 7. Dual-DB Environment Switch & Demo Sandbox                        */
/* ------------------------------------------------------------------ */

export type DbMode = 'prod' | 'demo'

export interface EnvDbSummary {
  exists: boolean
  orgs: number
  vehicles: number
  repair_orders: number
  pending_orders: number
  asset_events: number
  external_suppliers: number
  rule_audit_logs: number
}

export interface EnvStatusResponse {
  mode: DbMode
  active_db: string
  env_override: boolean
  updated_at: string
  prod: EnvDbSummary
  demo: EnvDbSummary
}

export interface EnvSwitchResponse extends EnvStatusResponse {
  ok: boolean
}

export interface EnvResetResponse extends EnvStatusResponse {
  ok: boolean
  seed_summary: Record<string, unknown>
}
