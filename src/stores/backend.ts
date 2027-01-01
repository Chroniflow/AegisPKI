import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { usePkiStore } from './pki'
import { useUiStore } from './ui'
import { sanitizeFilename } from '@/lib/download'
import type {
  BackendConfigInput,
  BackendPublicConfig,
  BackendSnapshot,
  BackendSnapshotMeta,
  BackendTestResult,
  Certificate,
  CreateCAArgs,
  VerificationResult,
} from '@/types'

const MODE_KEY = 'aegis-backend-mode'
const CONFIG_CACHE_KEY = 'aegis-backend-config-cache'

export class BackendRequestError extends Error {
  code: string
  status: number
  details?: unknown

  constructor(message: string, code = 'request_failed', status = 0, details?: unknown) {
    super(message)
    this.name = 'BackendRequestError'
    this.code = code
    this.status = status
    this.details = details
  }
}

function readMode(): 'demo' | 'remote' {
  try {
    return window.localStorage.getItem(MODE_KEY) === 'remote' ? 'remote' : 'demo'
  } catch {
    return 'demo'
  }
}

function writeMode(mode: 'demo' | 'remote'): void {
  try {
    window.localStorage.setItem(MODE_KEY, mode)
  } catch {
    // 持久化失败不影响当前会话。
  }
}

function readCachedConfig(): BackendPublicConfig | null {
  try {
    const raw = window.localStorage.getItem(CONFIG_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as BackendPublicConfig
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function cacheConfig(config: BackendPublicConfig | null): void {
  try {
    if (config) window.localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(config))
    else window.localStorage.removeItem(CONFIG_CACHE_KEY)
  } catch {
    // 最佳努力缓存，仅用于预填表单。
  }
}

export function backendErrorMessage(error: unknown, fallback = '请求失败，请稍后重试。'): string {
  if (error instanceof BackendRequestError) return error.message
  if (error instanceof Error) return error.message || fallback
  return fallback
}

async function gatewayFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  try {
    return await fetch(path, { ...init, headers })
  } catch {
    throw new BackendRequestError(
      '无法连接 Aegis 服务端网关。请确认已通过 pnpm dev 同时启动 Vite 与网关，或在生产环境使用 pnpm start。',
      'gateway_unreachable',
    )
  }
}

function parseErrorPayload(text: string): { message?: string; code?: string; details?: unknown } {
  try {
    const json = JSON.parse(text) as { error?: { message?: string; code?: string; details?: unknown } }
    return json.error ?? {}
  } catch {
    return {}
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await gatewayFetch(path, init)
  const text = await response.text()
  let payload: T | null = null
  try {
    payload = text ? (JSON.parse(text) as T) : null
  } catch {
    payload = null
  }
  if (!response.ok) {
    const failure = parseErrorPayload(text)
    throw new BackendRequestError(
      failure.message ?? `服务端返回 HTTP ${response.status}。`,
      failure.code ?? 'request_failed',
      response.status,
      failure.details,
    )
  }
  return payload as T
}

export interface RemoteIssueInput {
  caId: string
  templateId: string
  commonName: string
  organization: string
  organizationalUnit?: string
  country?: string
  san: string[]
  validityDays: number
  keyAlgorithm?: string
  keySize?: number
}

export interface RemoteIssueResult {
  id: string
  ucmId: number
  serial?: string
  notAfter?: string
  hasPrivateKey?: boolean
}

export interface RemoteRenewResult {
  id: string
  ucmId: number
  serial?: string
  notAfter?: string
}

export interface RemoteRevokeResult {
  revoked: number
  skipped: number
  failures: { certId: string; name: string; message: string }[]
}

export interface RemoteExportResult {
  blob: Blob
  filename: string
}

export interface RemoteCRLResult {
  caId: string
  number: number
  entries: number
  nextUpdateAt: string
  generatedAt: string
}

function backendRef(cert: Certificate | undefined): string {
  if (!cert) throw new BackendRequestError('未找到对应证书。', 'not_found', 404)
  if (!cert.backendRef) throw new BackendRequestError('该证书不是来自 UCM 后端，无法执行远端操作。', 'not_remote', 400)
  return cert.backendRef
}

export const useBackendStore = defineStore('backend', () => {
  const pki = usePkiStore()
  const ui = useUiStore()

  const mode = ref<'demo' | 'remote'>(readMode())
  const status = ref<'idle' | 'connecting' | 'connected' | 'error'>('idle')
  const initialized = ref(false)
  const config = ref<BackendPublicConfig | null>(readCachedConfig())
  const meta = ref<BackendSnapshotMeta | null>(null)
  const error = ref('')
  const autoConnectError = ref('')
  let initPromise: Promise<void> | null = null

  const isRemote = computed(() => mode.value === 'remote')
  const label = computed(() => {
    if (!isRemote.value) return '本地模拟环境'
    return meta.value?.displayName || config.value?.displayName || 'UCM 后端'
  })
  const baseUrl = computed(() => (isRemote.value ? (meta.value?.baseUrl ?? config.value?.baseUrl ?? '') : ''))
  const backendVersion = computed(() => meta.value?.backendVersion ?? '')

  function setMode(next: 'demo' | 'remote'): void {
    mode.value = next
    writeMode(next)
  }

  function firstLeafId(): string | null {
    return (pki.data.certificates.find((cert) => cert.certKind === 'leaf') ?? pki.data.certificates[0])?.id ?? null
  }

  function reconcileSelection(reset: boolean): void {
    const certIds = new Set(pki.data.certificates.map((cert) => cert.id))
    if (reset) {
      ui.prepareBackendSelection(firstLeafId())
    } else {
      const kept = ui.selectedCertIds.filter((id) => certIds.has(id))
      if (kept.length !== ui.selectedCertIds.length) ui.setSelectedCertIds(kept)
      if (!ui.anchorId || !certIds.has(ui.anchorId)) ui.setAnchorId(kept[0] ?? null)
      if (ui.detailCertId && !certIds.has(ui.detailCertId)) ui.closeCertDetail()
      if (ui.view === 'certificates' && !ui.detailCertId && kept.length === 0) {
        const first = firstLeafId()
        if (first) {
          ui.setSelectedCertIds([first])
          ui.setAnchorId(first)
        }
      }
    }
    if (!pki.data.cas.some((ca) => ca.id === ui.selectedCAId)) {
      ui.setSelectedCAId(pki.data.cas[0]?.id ?? '')
    }
    if (ui.selectedKeyId && !pki.data.keys.some((key) => key.id === ui.selectedKeyId)) {
      ui.setSelectedKeyId(null)
    }
  }

  async function refreshConfig(): Promise<BackendPublicConfig> {
    const result = await requestJson<{ config: BackendPublicConfig }>('/api/backend/config')
    config.value = result.config
    cacheConfig(result.config)
    return result.config
  }

  async function saveConfig(input: BackendConfigInput): Promise<BackendPublicConfig> {
    const result = await requestJson<{ config: BackendPublicConfig }>('/api/backend/config', {
      method: 'PUT',
      body: JSON.stringify(input),
    })
    config.value = result.config
    cacheConfig(result.config)
    return result.config
  }

  async function testConfig(input: BackendConfigInput): Promise<BackendTestResult> {
    const result = await requestJson<{ result: BackendTestResult }>('/api/backend/test', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    return result.result
  }

  async function fetchSnapshot(): Promise<BackendSnapshot> {
    return requestJson<BackendSnapshot>('/api/backend/snapshot')
  }

  async function sync(options: { reset?: boolean } = {}): Promise<BackendSnapshot> {
    status.value = 'connecting'
    error.value = ''
    try {
      const snapshot = await fetchSnapshot()
      pki.loadRemote(snapshot.data)
      meta.value = snapshot.meta
      setMode('remote')
      status.value = 'connected'
      autoConnectError.value = ''
      reconcileSelection(Boolean(options.reset))
      return snapshot
    } catch (err) {
      status.value = 'error'
      error.value = backendErrorMessage(err, '同步 UCM 数据失败。')
      throw err
    }
  }

  function switchToDemo(): void {
    pki.restoreDemo()
    meta.value = null
    autoConnectError.value = ''
    status.value = 'idle'
    error.value = ''
    setMode('demo')
    reconcileSelection(true)
  }

  async function initialize(): Promise<void> {
    if (initialized.value) return
    if (initPromise) return initPromise
    initPromise = (async () => {
      try {
        await refreshConfig()
        if (mode.value === 'remote') {
          if (config.value?.type === 'ucm' && config.value.configured) {
            try {
              await sync({ reset: true })
            } catch (err) {
              const message = backendErrorMessage(err)
              autoConnectError.value = message
              switchToDemo()
              ui.notify({
                tone: 'warning',
                title: '无法连接 UCM，已回退到本地演示环境',
                detail: `${message} 可在“后端连接”中检查配置并重试。`,
                duration: 8000,
              })
            }
          } else {
            setMode('demo')
          }
        }
      } catch (err) {
        error.value = backendErrorMessage(err, '无法连接 Aegis 服务端网关。')
        if (mode.value === 'remote') {
          autoConnectError.value = error.value
          switchToDemo()
          ui.notify({
            tone: 'warning',
            title: '服务端网关不可用，已回退到本地演示环境',
            detail: `${error.value} 请确认已同时启动 Vite 与网关。`,
            duration: 8000,
          })
        }
      } finally {
        initialized.value = true
      }
    })()
    await initPromise
    initPromise = null
  }

  async function connect(input: BackendConfigInput): Promise<BackendPublicConfig> {
    status.value = 'connecting'
    error.value = ''
    autoConnectError.value = ''
    try {
      const saved = await saveConfig(input)
      if (saved.type === 'ucm' && saved.configured) {
        await sync({ reset: true })
        return saved
      }
      switchToDemo()
      return saved
    } catch (err) {
      status.value = 'error'
      error.value = backendErrorMessage(err)
      throw err
    }
  }

  async function disconnect(): Promise<void> {
    const current = config.value
    switchToDemo()
    try {
      await saveConfig({
        type: 'demo',
        displayName: current?.displayName ?? '',
        baseUrl: current?.baseUrl ?? '',
        httpUrl: current?.httpUrl ?? '',
        authMode: current?.authMode ?? 'apiKey',
        username: current?.username ?? '',
        verifyTls: current?.verifyTls ?? false,
        timeoutMs: current?.timeoutMs ?? 15000,
      })
    } catch {
      // 网关不可用时仍然允许回到本地演示。
    }
  }

  async function issueCertificate(input: RemoteIssueInput): Promise<RemoteIssueResult> {
    const ca = pki.data.cas.find((item) => item.id === input.caId)
    const template = pki.data.templates.find((item) => item.id === input.templateId)
    if (!ca?.backendRef) throw new BackendRequestError('所选 CA 没有 UCM 引用。', 'not_remote', 400)
    if (!template?.backendRef) throw new BackendRequestError('所选模板没有 UCM 引用。', 'not_remote', 400)
    const body: Record<string, unknown> = {
      caId: Number(ca.backendRef),
      templateId: Number(template.backendRef),
      commonName: input.commonName,
      organization: input.organization,
      organizationalUnit: input.organizationalUnit ?? '',
      country: input.country ?? '',
      san: input.san,
      validityDays: input.validityDays,
    }
    if (input.keyAlgorithm) body.keyAlgorithm = input.keyAlgorithm
    if (input.keySize) body.keySize = input.keySize
    const result = await requestJson<{ data: RemoteIssueResult }>('/api/backend/certificates', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    await sync()
    return result.data
  }

  async function renewCertificate(certId: string, validityDays: number): Promise<RemoteRenewResult> {
    const cert = pki.data.certificates.find((item) => item.id === certId)
    const ref = backendRef(cert)
    const result = await requestJson<{ data: RemoteRenewResult }>(`/api/backend/certificates/${ref}/renew`, {
      method: 'POST',
      body: JSON.stringify({ validityDays }),
    })
    await sync()
    return result.data
  }

  async function revokeCertificates(
    certIds: string[],
    reasonCode: string,
    reasonLabel: string,
  ): Promise<RemoteRevokeResult> {
    const failures: RemoteRevokeResult['failures'] = []
    let revoked = 0
    let skipped = 0
    for (const certId of certIds) {
      const cert = pki.data.certificates.find((item) => item.id === certId)
      if (!cert || !cert.backendRef) {
        skipped += 1
        continue
      }
      try {
        await requestJson(`/api/backend/certificates/${cert.backendRef}/revoke`, {
          method: 'POST',
          body: JSON.stringify({ reason: reasonCode }),
        })
        revoked += 1
      } catch (err) {
        failures.push({ certId, name: cert.name, message: backendErrorMessage(err, `${reasonLabel} 吊销失败` ) })
      }
    }
    if (revoked > 0) await sync()
    return { revoked, skipped, failures }
  }

  async function regenerateCRL(caId: string): Promise<RemoteCRLResult> {
    const ca = pki.data.cas.find((item) => item.id === caId)
    if (!ca?.backendRef) throw new BackendRequestError('所选 CA 没有 UCM 引用。', 'not_remote', 400)
    const result = await requestJson<{ data: RemoteCRLResult }>(`/api/backend/cas/${ca.backendRef}/crl/regenerate`, {
      method: 'POST',
      body: '{}',
    })
    await sync()
    return result.data
  }

  async function createCA(args: CreateCAArgs): Promise<{ id: string; ucmId: number; name: string; notAfter?: string; certId?: string }> {
    const parent = args.parentId ? pki.data.cas.find((ca) => ca.id === args.parentId) : null
    if (args.kind === 'intermediate' && !parent?.backendRef) {
      throw new BackendRequestError('父 CA 没有 UCM 引用。', 'not_remote', 400)
    }
    const result = await requestJson<{ data: { id: string; ucmId: number; name: string; notAfter?: string; certId?: string } }>(
      '/api/backend/cas',
      {
        method: 'POST',
        body: JSON.stringify({
          kind: args.kind,
          name: args.name,
          organization: args.organization,
          country: args.country,
          validityYears: args.validityYears,
          keyAlgorithm: args.keyAlgorithm,
          keySize: args.keySize,
          parentId: args.kind === 'intermediate' ? Number(parent?.backendRef) : undefined,
        }),
      },
    )
    await sync()
    return result.data
  }

  async function downloadExport(certId: string, format: 'pem' | 'der' | 'p7b', includeChain: boolean): Promise<RemoteExportResult> {
    const cert = pki.data.certificates.find((item) => item.id === certId)
    const ref = backendRef(cert)
    const params = new URLSearchParams({ format })
    if (includeChain) params.set('include_chain', 'true')
    const response = await gatewayFetch(`/api/backend/certificates/${ref}/export?${params.toString()}`)
    if (!response.ok) {
      const text = await response.text()
      const failure = parseErrorPayload(text)
      throw new BackendRequestError(failure.message ?? `导出失败（HTTP ${response.status}）。`, failure.code ?? 'export_failed', response.status)
    }
    const blob = await response.blob()
    const ext = format === 'der' ? 'der' : format === 'p7b' ? 'p7b' : 'pem'
    return { blob, filename: `${sanitizeFilename(cert?.name ?? 'certificate')}.${ext}` }
  }

  async function exportPemBundle(certIds: string[]): Promise<Blob> {
    const parts: string[] = []
    for (const certId of certIds) {
      const cert = pki.data.certificates.find((item) => item.id === certId)
      const ref = backendRef(cert)
      const response = await gatewayFetch(`/api/backend/certificates/${ref}/export?format=pem`)
      if (!response.ok) {
        const text = await response.text()
        const failure = parseErrorPayload(text)
        throw new BackendRequestError(failure.message ?? `导出失败（HTTP ${response.status}）。`, failure.code ?? 'export_failed', response.status)
      }
      parts.push((await response.text()).trim())
    }
    return new Blob([parts.join('\n') + '\n'], { type: 'application/x-pem-file' })
  }

  async function verifyCertificate(certId: string): Promise<VerificationResult> {
    const cert = pki.data.certificates.find((item) => item.id === certId)
    const ref = backendRef(cert)
    const result = await requestJson<{ data: VerificationResult }>(`/api/backend/certificates/${ref}/verify`, {
      method: 'POST',
      body: '{}',
    })
    return { ...result.data, certId }
  }

  return {
    mode,
    status,
    initialized,
    config,
    meta,
    error,
    autoConnectError,
    isRemote,
    label,
    baseUrl,
    backendVersion,
    initialize,
    refreshConfig,
    saveConfig,
    testConfig,
    sync,
    connect,
    disconnect,
    issueCertificate,
    renewCertificate,
    revokeCertificates,
    regenerateCRL,
    createCA,
    downloadExport,
    exportPemBundle,
    verifyCertificate,
  }
})
