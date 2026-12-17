/**
 * Fleet V2 统一请求层：所有页面只通过这里访问 `/api/v2/*`，绝不在前端构造假数据。
 * 开发环境经 Vite 代理转发至 http://127.0.0.1:8010；生产可用 VITE_API_BASE 覆盖。
 */
import type {
  AgentChatRequest,
  AgentChatResponse,
  ApproveRequest,
  ApproveResponse,
  CatalogGraphResponse,
  CatalogItemCreateRequest,
  CatalogItemDetailResponse,
  CatalogItemMutationResponse,
  CatalogItemUpdateRequest,
  CatalogQuery,
  CatalogResponse,
  CommitChangeResponse,
  DashboardQuery,
  DashboardResponse,
  DbMode,
  EnvResetResponse,
  EnvStatusResponse,
  EnvSwitchResponse,
  ExcelExportQuery,
  ExcelExportResult,
  ExcelImportQuery,
  ExcelImportResponse,
  ExternalSuppliersQuery,
  ExternalSuppliersResponse,
  IntakeRequest,
  IntakeResponse,
  OrdersQuery,
  OrdersResponse,
  PanoramaQuery,
  PanoramaResponse,
  PreviewChangeRequest,
  PreviewChangeResponse,
  RulesResponse,
  RulesUpdateRequest,
  RulesUpdateResponse,
  VehicleLifecycleResponse,
} from './types'

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') ?? ''
const PREFIX = `${API_BASE}/api/v2`

export class ApiError extends Error {
  readonly status: number
  readonly detail: unknown

  constructor(status: number, message: string, detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

type QueryValue = string | number | boolean | null | undefined
type QueryParams = Record<string, QueryValue>

/** 丢弃空值，避免把 "" / undefined 传给后端变成无效筛选 */
export function buildQuery(params?: object): string {
  if (!params) return ''
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params as QueryParams)) {
    if (v === undefined || v === null) continue
    if (typeof v === 'string' && v.trim() === '') continue
    sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

function formatDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail
  // FastAPI 422 校验错误：[{loc, msg, type}]
  if (Array.isArray(detail)) {
    return detail
      .map((d) => (d && typeof d === 'object' && 'msg' in d ? String((d as { msg: unknown }).msg) : JSON.stringify(d)))
      .join('；')
  }
  return detail === undefined ? '' : JSON.stringify(detail)
}

async function raiseForStatus(res: Response): Promise<never> {
  let detail: unknown
  try {
    const body = await res.json()
    detail = body?.detail ?? body
  } catch {
    detail = await res.text().catch(() => undefined)
  }
  const msg = formatDetail(detail) || `${res.status} ${res.statusText}`
  throw new ApiError(res.status, msg, detail)
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  query?: object
  body?: unknown
  signal?: AbortSignal
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', query, body, signal } = opts
  const init: RequestInit = { method, signal, headers: { Accept: 'application/json' } }
  if (body instanceof FormData) {
    init.body = body
  } else if (body !== undefined) {
    init.body = JSON.stringify(body)
    ;(init.headers as Record<string, string>)['Content-Type'] = 'application/json'
  }
  let res: Response
  try {
    res = await fetch(`${PREFIX}${path}${buildQuery(query)}`, init)
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err
    throw new ApiError(0, '无法连接 Fleet V2 后端服务（请确认 127.0.0.1:8010 已启动）', err)
  }
  if (!res.ok) await raiseForStatus(res)
  return (await res.json()) as T
}

/** 解析 RFC 5987 `filename*=UTF-8''...`，回退到 `filename="..."` */
function parseFilename(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(disposition)
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''))
    } catch {
      /* ignore */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(disposition)
  return plain ? plain[1] : fallback
}

const enc = encodeURIComponent

export const api = {
  /* 1. 总看板 */
  getDashboard: (q: DashboardQuery = {}, signal?: AbortSignal) =>
    request<DashboardResponse>('/dashboard', { query: q, signal }),

  /* 2. 核价工厂 */
  listOrders: (q: OrdersQuery = {}, signal?: AbortSignal) => request<OrdersResponse>('/orders', { query: q, signal }),
  intakeOrder: (body: IntakeRequest) => request<IntakeResponse>('/orders/intake', { method: 'POST', body }),
  approveOrder: (orderId: string, body: ApproveRequest) =>
    request<ApproveResponse>(`/orders/${enc(orderId)}/approve`, { method: 'POST', body }),

  /* 3. 全景图 */
  getPanorama: (q: PanoramaQuery = {}, signal?: AbortSignal) =>
    request<PanoramaResponse>('/panorama', { query: q, signal }),

  /* 4. 单车生命周期 */
  getVehicleLifecycle: (vehicleId: string, signal?: AbortSignal) =>
    request<VehicleLifecycleResponse>(`/vehicles/${enc(vehicleId)}/lifecycle`, { signal }),

  /* 5. 自然语言助手与确定性变更预览 */
  agentChat: (body: AgentChatRequest) => request<AgentChatResponse>('/agent/chat', { method: 'POST', body }),
  previewChange: (body: PreviewChangeRequest) =>
    request<PreviewChangeResponse>('/changes/preview', { method: 'POST', body }),
  commitChange: (draftId: string) =>
    request<CommitChangeResponse>(`/changes/${enc(draftId)}/commit`, { method: 'POST' }),

  /* 6. 价目 / 比价 / 规则 / Excel */
  getCatalog: (q: CatalogQuery = {}, signal?: AbortSignal) => request<CatalogResponse>('/catalog', { query: q, signal }),
  getCatalogGraph: (signal?: AbortSignal) => request<CatalogGraphResponse>('/catalog/graph', { signal }),
  getCatalogItem: (itemId: number, signal?: AbortSignal) =>
    request<CatalogItemDetailResponse>(`/catalog/${itemId}`, { signal }),
  createCatalogItem: (body: CatalogItemCreateRequest) =>
    request<CatalogItemMutationResponse>('/catalog', { method: 'POST', body }),
  updateCatalogItem: (itemId: number, body: CatalogItemUpdateRequest) =>
    request<CatalogItemMutationResponse>(`/catalog/${itemId}`, { method: 'PUT', body }),
  getExternalSuppliers: (q: ExternalSuppliersQuery = {}, signal?: AbortSignal) =>
    request<ExternalSuppliersResponse>('/suppliers/external', { query: q, signal }),
  getRules: (signal?: AbortSignal) => request<RulesResponse>('/rules', { signal }),
  updateRules: (body: RulesUpdateRequest) => request<RulesUpdateResponse>('/rules', { method: 'PUT', body }),

  async exportExcel(q: ExcelExportQuery = {}): Promise<ExcelExportResult> {
    let res: Response
    try {
      res = await fetch(`${PREFIX}/excel/export${buildQuery(q)}`)
    } catch (err) {
      throw new ApiError(0, '无法连接 Fleet V2 后端服务（请确认 127.0.0.1:8010 已启动）', err)
    }
    if (!res.ok) await raiseForStatus(res)
    const vehicles = res.headers.get('X-Export-Vehicles')
    return {
      blob: await res.blob(),
      filename: parseFilename(res.headers.get('Content-Disposition'), 'fleet_export.xlsx'),
      format: res.headers.get('X-Export-Format'),
      vehicles: vehicles === null ? null : Number(vehicles),
    }
  },

  importExcel: (file: File, q: ExcelImportQuery = {}) => {
    const fd = new FormData()
    fd.append('file', file, file.name)
    return request<ExcelImportResponse>('/excel/import', { method: 'POST', query: q, body: fd })
  },

  /* 7. 双库热切换与演示沙盒重置 */
  getEnv: (signal?: AbortSignal) => request<EnvStatusResponse>('/env', { signal }),
  switchEnv: (mode: DbMode) => request<EnvSwitchResponse>('/env/switch', { method: 'POST', body: { mode } }),
  resetDemoEnv: () => request<EnvResetResponse>('/env/demo/reset', { method: 'POST' }),
}

/** 浏览器端触发下载 */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
