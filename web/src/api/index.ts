import type {
  Access,
  AdjustStockBody,
  AssistantStatus,
  Batch,
  CatalogPlant,
  Conversation,
  ConversationDetail,
  Customer,
  Dashboard,
  EtsyStatus,
  Expansion,
  Expense,
  HarvestBody,
  ImportKind,
  ImportPreview,
  ImportResult,
  Listing,
  ListingPatch,
  MatchSaleBody,
  MatchSaleResult,
  MessageExchange,
  NewBatchBody,
  NewExpenseBody,
  NewListingBody,
  NewPlantBody,
  NewSaleBody,
  Overview,
  Plant,
  PlantDetail,
  PlantInput,
  Proposal,
  Sale,
  SalesPage,
  SalesQuery,
  Settings,
  StockInsight,
} from '../types'
import { request } from './transport'

type QueryValue = string | number | boolean | undefined

function withQuery(path: string, query: Record<string, QueryValue>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === '' || value === false) continue
    search.set(key, value === true ? '1' : String(value))
  }
  const text = search.toString()
  return text ? `${path}?${text}` : path
}

const get = <T>(path: string, query: Record<string, QueryValue> = {}) => request<T>('GET', withQuery(path, query))
const post = <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {})
const patch = <T>(path: string, body: unknown) => request<T>('PATCH', path, body)
const remove = (path: string) => request<null>('DELETE', path)

/** One function per endpoint in docs/api.md. */
export const api = {
  access: {
    get: () => get<Access>('/api/access'),
    pair: (pin: string) => post<Access>('/api/access/pair', { pin }),
    forget: () => post<Access>('/api/access/forget'),
  },

  dashboard: () => get<Dashboard>('/api/dashboard'),

  plants: {
    list: (includeInactive = false) => get<Plant[]>('/api/plants', { include_inactive: includeInactive }),
    get: (id: number) => get<PlantDetail>(`/api/plants/${id}`),
    create: (body: NewPlantBody) => post<Plant>('/api/plants', body),
    update: (id: number, body: Partial<PlantInput>) => patch<Plant>(`/api/plants/${id}`, body),
    adjust: (id: number, body: AdjustStockBody) => post<Plant>(`/api/plants/${id}/adjust`, body),
  },

  listings: {
    create: (body: NewListingBody) => post<Listing>('/api/listings', body),
    update: (id: number, body: ListingPatch) => patch<Listing>(`/api/listings/${id}`, body),
    remove: (id: number) => remove(`/api/listings/${id}`),
  },

  sales: {
    list: (query: SalesQuery = {}) => get<SalesPage>('/api/sales', query),
    create: (body: NewSaleBody) => post<Sale>('/api/sales', body),
    remove: (id: number) => remove(`/api/sales/${id}`),
    match: (id: number, body: MatchSaleBody) => post<MatchSaleResult>(`/api/sales/${id}/match`, body),
  },

  customers: {
    list: () => get<Customer[]>('/api/customers'),
  },

  batches: {
    list: () => get<Batch[]>('/api/batches'),
    create: (body: NewBatchBody) => post<Batch>('/api/batches', body),
    harvest: (id: number, body: HarvestBody) => post<Batch>(`/api/batches/${id}/harvest`, body),
    fail: (id: number, note?: string) => post<Batch>(`/api/batches/${id}/fail`, note ? { note } : {}),
  },

  expenses: {
    list: (from?: string, to?: string) => get<Expense[]>('/api/expenses', { from, to }),
    create: (body: NewExpenseBody) => post<Expense>('/api/expenses', body),
    remove: (id: number) => remove(`/api/expenses/${id}`),
  },

  imports: {
    template: (kind: ImportKind) => get<string>(`/api/imports/templates/${kind}.csv`),
    preview: (kind: ImportKind, file: File) => {
      const form = new FormData()
      form.set('kind', kind)
      form.set('file', file)
      return request<ImportPreview>('POST', '/api/imports/preview', form)
    },
    commit: (token: string) => post<ImportResult>('/api/imports/commit', { token }),
    history: () => get<ImportResult[]>('/api/imports'),
  },

  etsy: {
    status: () => get<EtsyStatus>('/api/etsy/status'),
    connect: () => post<{ authorize_url: string }>('/api/etsy/connect'),
    sync: () => post<ImportResult>('/api/etsy/sync'),
    disconnect: () => post<EtsyStatus>('/api/etsy/disconnect'),
  },

  insights: {
    overview: (days: number) => get<Overview>('/api/insights/overview', { days }),
    stock: (days = 60) => get<StockInsight>('/api/insights/stock', { days }),
    expansion: () => get<Expansion>('/api/insights/expansion'),
  },

  catalog: {
    search: (search = '') => get<CatalogPlant[]>('/api/catalog', { search }),
  },

  assistant: {
    status: () => get<AssistantStatus>('/api/assistant/status'),
    conversations: () => get<Conversation[]>('/api/assistant/conversations'),
    createConversation: () => post<Conversation>('/api/assistant/conversations'),
    conversation: (id: number) => get<ConversationDetail>(`/api/assistant/conversations/${id}`),
    removeConversation: (id: number) => remove(`/api/assistant/conversations/${id}`),
    send: (id: number, content: string) =>
      post<MessageExchange>(`/api/assistant/conversations/${id}/messages`, { content }),
  },

  proposals: {
    pending: () => get<Proposal[]>('/api/proposals', { status: 'pending' }),
    approve: (id: number) => post<Proposal>(`/api/proposals/${id}/approve`),
    reject: (id: number) => post<Proposal>(`/api/proposals/${id}/reject`),
  },

  settings: {
    get: () => get<Settings>('/api/settings'),
    update: (body: Partial<Settings>) => patch<Settings>('/api/settings', body),
  },
}
