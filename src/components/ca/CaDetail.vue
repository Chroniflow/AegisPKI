<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Ban,
  Check,
  ExternalLink,
  FileText,
  GitBranch,
  Globe,
  Info,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-vue-next'
import CertGlyph from '@/components/ui/CertGlyph.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import {
  CA_STATUS_META,
  EFFECTIVE_TRUST_META,
  OCSP_STATUS_META,
  PRIVATE_KEY_STATE_META,
  certCanBeRevoked,
  daysUntil,
  formatDate,
  getAncestorCAs,
  getCACertificate,
  getCAStatus,
  getCertStatus,
  getEffectiveTrust,
  getIssuedByCA,
  getPendingRevocations,
  getRevokedLeavesForCA,
  getTemplatesForCA,
} from '@/lib/pki'
import { formatKeyAlgorithm } from '@/lib/certFactory'
import type { CASettingsPatch, CaDetailTab, Certificate, CertificateAuthority } from '@/types'

const props = defineProps<{ ca: CertificateAuthority }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

const CA_TABS: { key: CaDetailTab; label: string }[] = [
  { key: 'overview', label: '概览' },
  { key: 'issued', label: '签发记录' },
  { key: 'revocation', label: 'CRL 与 OCSP' },
  { key: 'config', label: '配置' },
]

const activeTab = ref<CaDetailTab>('overview')
const statusMeta = computed(() => CA_STATUS_META[getCAStatus(props.ca, now)])
const caCert = computed(() => getCACertificate(props.ca, pki.data.certificates))
const keyRecord = computed(() => (props.ca.keyId ? pki.data.keys.find((key) => key.id === props.ca.keyId) : undefined))
const issuedRows = computed(() => getIssuedByCA(props.ca, pki.data.cas, pki.data.certificates))
const childCAs = computed(() => pki.data.cas.filter((ca) => ca.parentId === props.ca.id))
const parentCA = computed(() => (props.ca.parentId ? pki.data.cas.find((ca) => ca.id === props.ca.parentId) : undefined))
const ancestors = computed(() => getAncestorCAs(props.ca, pki.data.cas))
const rotatedFromCA = computed(() => (props.ca.rotatedFrom ? pki.data.cas.find((ca) => ca.id === props.ca.rotatedFrom) : undefined))
const supersededByCA = computed(() => (props.ca.supersededBy ? pki.data.cas.find((ca) => ca.id === props.ca.supersededBy) : undefined))
const pendingRevocations = computed(() => getPendingRevocations(pki.data.certificates, props.ca.id))
const revokedLeaves = computed(() => getRevokedLeavesForCA(pki.data.certificates, props.ca.id))
const templatesForCA = computed(() => getTemplatesForCA(pki.data.templates, props.ca.id))
const validIssuedCount = computed(
  () =>
    issuedRows.value.filter((row) => {
      if (row.cert.revoked) return false
      const status = getCertStatus(row.cert, now)
      return status === 'valid' || status === 'expiring'
    }).length,
)
const privateMeta = computed(() => PRIVATE_KEY_STATE_META[props.ca.privateKeyState])
const privateStatusLabel = computed(() => {
  if (props.ca.privateKeyState === 'external') return '不在本机'
  if (props.ca.privateKeyState === 'missing') return '缺失'
  if (props.ca.privateKeyState === 'hardware') return 'HSM 保护'
  return '软件密钥'
})
const ocspMeta = computed(() => OCSP_STATUS_META[props.ca.ocsp.status])

function canUseKey(ca: CertificateAuthority): boolean {
  return ca.privateKeyState !== 'missing' && ca.privateKeyState !== 'external'
}

const canSign = computed(() => {
  const status = getCAStatus(props.ca, now)
  return (
    props.ca.managed &&
    props.ca.kind === 'intermediate' &&
    (status === 'active' || status === 'expiring') &&
    canUseKey(props.ca) &&
    !props.ca.offline &&
    templatesForCA.value.length > 0
  )
})
const canCreateChild = computed(() => {
  const status = getCAStatus(props.ca, now)
  return (
    props.ca.managed &&
    !props.ca.offline &&
    (status === 'active' || status === 'expiring') &&
    canUseKey(props.ca) &&
    props.ca.pathLen > 0
  )
})
const canRotate = computed(() => props.ca.managed && !props.ca.retired && !backend.isRemote)
const canGenerateCRL = computed(() => props.ca.managed && !props.ca.retired && !props.ca.offline)
const canOcspTest = computed(() => props.ca.managed && !backend.isRemote)
const crlGenerated = computed(() => Boolean(props.ca.crl.lastGeneratedAt) || props.ca.crl.number > 0)
const crlStale = computed(() => (props.ca.crl.nextUpdateAt ? daysUntil(props.ca.crl.nextUpdateAt, now) < 0 : false))

function openCert(certId: string): void {
  ui.openCertDetail(certId)
}

function openIssue(): void {
  ui.openDialog({ kind: 'issue', caId: props.ca.id })
}

function openNewChild(): void {
  ui.openDialog({ kind: 'new-ca', caKind: 'intermediate', parentId: props.ca.id })
}

function openRotate(): void {
  if (backend.isRemote) {
    ui.notify({
      tone: 'info',
      title: 'UCM 模式请在 UCM 控制台轮换 CA',
      detail: '本工作台不会在 UCM 模式下模拟轮换 CA，以免生成与服务端不一致的 CA 数据。',
    })
    return
  }
  ui.openDialog({ kind: 'rotate-ca', caId: props.ca.id })
}

function openOcsp(): void {
  if (backend.isRemote) {
    ui.notify({
      tone: 'info',
      title: 'UCM 模式不提供本地模拟 OCSP 查询',
      detail: '请在 UCM 控制台或使用支持 OCSP 的客户端查询 UCM 响应器；本工作台的 OCSP 查询仅用于本地演示。',
    })
    return
  }
  ui.openDialog({ kind: 'ocsp', caId: props.ca.id })
}

function revokeLeaf(cert: Certificate): void {
  if (!certCanBeRevoked(cert)) return
  ui.openDialog({ kind: 'revoke', certIds: [cert.id] })
}

function selectCA(caId: string): void {
  if (caId !== props.ca.id) ui.setSelectedCAId(caId)
}

function confirmGenerateCRL(): void {
  const ca = props.ca
  const pending = pendingRevocations.value.length
  const remote = backend.isRemote
  ui.requestConfirm({
    title: remote ? '由 UCM 重新生成 CRL' : '生成 CRL',
    message: remote
      ? '将通过服务端网关调用 UCM 重新生成该 CA 的 CRL 并发布。UCM 的 CRL 编号与下次更新时间以服务端返回为准。'
      : '将立即发布新一版证书吊销列表，待发布的吊销记录会标记为已发布。',
    details: [
      { label: 'CA', value: ca.name },
      {
        label: 'CRL 编号',
        value: remote ? (crlGenerated.value ? `当前 #${ca.crl.number} → UCM 新版本` : '尚未生成 → UCM 首版') : `#${ca.crl.number} → #${ca.crl.number + 1}`,
      },
      { label: '待发布吊销', value: `${pending} 条` },
      { label: '下次更新', value: remote ? '由 UCM 的 CRL 有效期配置决定' : '生成后 7 天' },
    ],
    tone: 'warning',
    confirmLabel: '生成 CRL',
    onConfirm: async () => {
      if (backend.isRemote) {
        const result = await backend.regenerateCRL(ca.id)
        ui.notify({
          tone: 'success',
          title: `UCM 已重新生成 CRL #${result.number}`,
          detail: `${ca.name} · UCM 报告的吊销条目 ${result.entries} 条；下次更新 ${formatDate(result.nextUpdateAt, true)}。`,
        })
        return
      }
      const result = pki.generateCRL(ca.id)
      ui.notify({
        tone: 'success',
        title: `已生成 CRL #${result.number}`,
        detail: `${result.caName} · 新发布 ${result.entries} 条吊销记录；下次更新 ${formatDate(result.nextUpdateAt, true)}。`,
      })
    },
  })
}

interface ConfigDraft {
  pathLen: number
  maxValidityDays: number
  ocspEnabled: boolean
  ocspUrl: string
  description: string
  templateIds: string[]
}

function cloneConfig(value: ConfigDraft): ConfigDraft {
  return { ...value, templateIds: [...value.templateIds] }
}

function readConfig(ca: CertificateAuthority): ConfigDraft {
  return {
    pathLen: ca.pathLen,
    maxValidityDays: ca.maxValidityDays,
    ocspEnabled: ca.ocsp.enabled,
    ocspUrl: ca.ocsp.url === '—' ? '' : ca.ocsp.url,
    description: ca.description,
    templateIds: pki.data.templates.filter((template) => template.allowedCaIds.includes(ca.id)).map((template) => template.id),
  }
}

const config = ref<ConfigDraft>(readConfig(props.ca))
const configBaseline = ref<ConfigDraft>(readConfig(props.ca))
const configError = ref('')
const configReadOnly = computed(() => !props.ca.managed || Boolean(props.ca.retired) || backend.isRemote)
const configDirty = computed(() => {
  const a = { ...config.value, templateIds: [...config.value.templateIds].sort() }
  const b = { ...configBaseline.value, templateIds: [...configBaseline.value.templateIds].sort() }
  return JSON.stringify(a) !== JSON.stringify(b)
})
const configTemplates = computed(() => pki.data.templates)

watch(
  () => props.ca.id,
  () => {
    activeTab.value = 'overview'
    const next = readConfig(props.ca)
    config.value = cloneConfig(next)
    configBaseline.value = cloneConfig(next)
    configError.value = ''
  },
)

function resetConfigDraft(): void {
  config.value = cloneConfig(configBaseline.value)
  configError.value = ''
}

function saveConfig(): void {
  if (configReadOnly.value || !configDirty.value) return
  configError.value = ''
  if (backend.isRemote) {
    configError.value = 'UCM 模式下 CA 配置由 UCM 管理，本页只读。请在 UCM 控制台修改后重新同步。'
    return
  }
  try {
    const patch: CASettingsPatch = {
      pathLen: Number(config.value.pathLen),
      maxValidityDays: Number(config.value.maxValidityDays),
      ocspEnabled: config.value.ocspEnabled,
      description: config.value.description,
    }
    const trimmedUrl = config.value.ocspUrl.trim()
    if (trimmedUrl) patch.ocspUrl = trimmedUrl
    if (props.ca.kind === 'intermediate') patch.templateIds = [...config.value.templateIds]
    pki.updateCASettings(props.ca.id, patch)
    configBaseline.value = cloneConfig(config.value)
    ui.notify({
      tone: 'success',
      title: 'CA 配置已更新',
      detail: `「${props.ca.name}」的配置已保存；后续签发与校验将使用新设置。`,
    })
  } catch (err) {
    configError.value = err instanceof Error ? err.message : '保存 CA 配置失败，请检查参数。'
  }
}

function issuedDays(cert: Certificate): string {
  const days = daysUntil(cert.notAfter, now)
  return days < 0 ? `已过期 ${Math.abs(days)} 天` : `${days} 天`
}

function issuedDaysClass(cert: Certificate): string {
  const days = daysUntil(cert.notAfter, now)
  return days < 0 ? 'text-danger' : days <= 30 ? 'text-warning' : ''
}

function trustMeta(cert: Certificate) {
  return EFFECTIVE_TRUST_META[getEffectiveTrust(cert, now)]
}

function childStatus(ca: CertificateAuthority) {
  return CA_STATUS_META[getCAStatus(ca, now)]
}

function headerGlyph() {
  if (!props.ca.managed) return Globe
  return props.ca.kind === 'root' ? ShieldCheck : GitBranch
}
</script>

<template>
  <div class="ca-detail">
    <header class="ca-detail-header">
      <div class="ca-detail-title-row">
        <div class="ca-detail-glyph">
          <component :is="headerGlyph()" :size="22" :stroke-width="1.7" />
        </div>
        <div class="ca-detail-title-main">
          <div class="ca-detail-title-line">
            <h1 class="ca-detail-title">{{ ca.name }}</h1>
            <span class="status-pill" :class="`tone-${statusMeta.tone}`"><span class="status-dot" />{{ statusMeta.label }}</span>
            <span class="tag">{{ ca.kind === 'root' ? '根 CA' : '中间 CA' }}</span>
            <span class="tag is-quiet">{{ ca.managed ? '受管 CA' : '外部信任锚 · 只读' }}</span>
            <span v-if="ca.retired" class="tag">已退役</span>
          </div>
          <p class="ca-detail-desc">{{ ca.description }}</p>
        </div>
        <div class="ca-header-actions">
          <button
            v-if="caCert"
            type="button"
            class="btn btn-sm"
            @click="openCert(ca.certId)"
          >
            <FileText :size="13" :stroke-width="1.8" />查看 CA 证书
          </button>
          <template v-if="ca.managed">
            <button
              v-if="ca.kind === 'root'"
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="!canCreateChild"
              :title="canCreateChild ? '创建一个由本根 CA 签发的中间 CA' : '需要 CA 处于活动状态、私钥可用且路径长度约束大于 0'"
              @click="openNewChild"
            >
              <Plus :size="13" :stroke-width="1.9" />创建中间 CA
            </button>
            <button
              v-else
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="!canSign"
              :title="canSign ? '使用本 CA 签发终端实体证书' : '需要 CA 活动、私钥可用且已授权签发模板'"
              @click="openIssue"
            >
              <Plus :size="13" :stroke-width="1.9" />签发证书
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :disabled="!canRotate"
              :title="canRotate ? '生成新的 CA 并退役当前 CA' : backend.isRemote ? 'UCM 模式下请在 UCM 控制台轮换 CA' : '已退役的 CA 不能再次轮换'"
              @click="openRotate"
            >
              <RotateCcw :size="13" :stroke-width="1.8" />轮换 CA
            </button>
          </template>
        </div>
      </div>
    </header>

    <div class="stat-strip">
      <div class="stat-cell">
        <span class="stat-label">有效期</span>
        <span class="stat-value">{{ formatDate(ca.notAfter) }}</span>
        <span class="stat-sub" :class="crlStale ? '' : ''">
          {{ statusMeta.label }} · {{ daysUntil(ca.notAfter, now) < 0 ? `已过期 ${Math.abs(daysUntil(ca.notAfter, now))} 天` : `剩余 ${daysUntil(ca.notAfter, now)} 天` }}
        </span>
      </div>
      <div class="stat-cell">
        <span class="stat-label">私钥状态</span>
        <span class="stat-value">{{ privateStatusLabel }}</span>
        <span class="stat-sub">{{ ca.keyStorage }}</span>
      </div>
      <div class="stat-cell">
        <span class="stat-label">已签发</span>
        <span class="stat-value">{{ issuedRows.length }} <span class="stat-unit">个对象</span></span>
        <span class="stat-sub">其中 {{ validIssuedCount }} 个当前有效{{ childCAs.length > 0 ? ` · 含 ${childCAs.length} 个中间 CA` : '' }}</span>
      </div>
      <div class="stat-cell">
        <span class="stat-label">CRL / OCSP</span>
        <span class="stat-value">{{ crlGenerated ? `CRL #${ca.crl.number}` : '尚未生成' }}</span>
        <span class="stat-sub">
          {{ ca.managed && !ca.retired ? `待发布 ${pendingRevocations.length} 条 · ` : '' }}OCSP {{ ocspMeta.label }}
        </span>
      </div>
    </div>

    <nav class="tabs ca-detail-tabs" role="tablist" aria-label="CA 详情页签">
      <button
        v-for="tab in CA_TABS"
        :key="tab.key"
        type="button"
        role="tab"
        class="tab"
        :class="{ 'is-active': activeTab === tab.key }"
        :aria-selected="activeTab === tab.key"
        @click="activeTab = tab.key"
      >
        {{ tab.label }}
        <span v-if="tab.key === 'issued'" class="tab-count">{{ issuedRows.length }}</span>
        <span v-if="tab.key === 'revocation' && pendingRevocations.length > 0" class="tab-count">{{ pendingRevocations.length }}</span>
      </button>
    </nav>

    <div class="ca-detail-content">
      <!-- Overview -->
      <div v-if="activeTab === 'overview'" class="ca-overview-grid">
        <section class="detail-section">
          <div class="detail-section-head"><h3>CA 信息</h3></div>
          <dl class="kv-grid">
            <div class="kv-item is-span-2">
              <dt>主体（Subject）</dt>
              <dd class="mono">{{ caCert?.subject ?? ca.name }}</dd>
            </div>
            <div class="kv-item">
              <dt>组织 / 国家</dt>
              <dd>{{ ca.organization }} · {{ ca.country }}</dd>
            </div>
            <div class="kv-item">
              <dt>序列号</dt>
              <dd class="mono kv-serial">{{ caCert?.serial ?? '—' }}</dd>
            </div>
            <div class="kv-item">
              <dt>密钥算法</dt>
              <dd>{{ formatKeyAlgorithm(ca.keyAlgorithm, ca.keySize) }}</dd>
            </div>
            <div class="kv-item">
              <dt>签名算法</dt>
              <dd>{{ caCert?.signatureAlgorithm ?? '—' }}</dd>
            </div>
            <div class="kv-item is-span-2">
              <dt>证书有效期</dt>
              <dd class="kv-two-values">
                <span>{{ formatDate(ca.notBefore, true) }}</span>
                <span class="kv-arrow">→</span>
                <span>{{ formatDate(ca.notAfter, true) }}</span>
              </dd>
            </div>
            <div class="kv-item">
              <dt>路径长度约束</dt>
              <dd>{{ ca.pathLen === 0 ? '0 · 仅签发终端证书' : `${ca.pathLen} 级中间 CA` }}</dd>
            </div>
            <div class="kv-item">
              <dt>最大有效期</dt>
              <dd>{{ ca.maxValidityDays }} 天</dd>
            </div>
            <div class="kv-item is-span-2">
              <dt>初始 CRL 建立</dt>
              <dd>{{ formatDate(ca.createdAt, true) }}</dd>
            </div>
          </dl>
        </section>

        <section class="detail-section">
          <div class="detail-section-head"><h3>层级与轮换</h3></div>
          <dl class="kv-grid">
            <div class="kv-item is-span-2">
              <dt>层级路径</dt>
              <dd class="ca-path">
                <template v-for="(item, index) in ancestors" :key="item.id">
                  <button
                    v-if="item.id !== ca.id"
                    type="button"
                    class="link-button ca-path-link"
                    @click="selectCA(item.id)"
                  >
                    {{ item.name }}
                  </button>
                  <span v-else class="ca-path-current">{{ item.name }}</span>
                  <span v-if="index < ancestors.length - 1" class="ca-path-arrow">→</span>
                </template>
              </dd>
            </div>
            <div class="kv-item is-span-2">
              <dt>父 CA</dt>
              <dd>
                <button v-if="parentCA" type="button" class="link-button" @click="selectCA(parentCA.id)">{{ parentCA.name }}</button>
                <span v-else class="muted">无（自签名根 CA）</span>
              </dd>
            </div>
            <div class="kv-item is-span-2">
              <dt>下级 CA</dt>
              <dd class="ca-path">
                <template v-if="childCAs.length > 0">
                  <template v-for="(child, index) in childCAs" :key="child.id">
                    <button type="button" class="link-button ca-path-link" @click="selectCA(child.id)">
                      {{ child.name }} <span class="ca-path-status" :class="`tone-${childStatus(child).tone}`">{{ childStatus(child).label }}</span>
                    </button>
                    <span v-if="index < childCAs.length - 1" class="ca-path-arrow">·</span>
                  </template>
                </template>
                <span v-else class="muted">无</span>
              </dd>
            </div>
            <div class="kv-item">
              <dt>轮换自</dt>
              <dd>
                <button v-if="rotatedFromCA" type="button" class="link-button" @click="selectCA(rotatedFromCA.id)">{{ rotatedFromCA.name }}</button>
                <span v-else class="muted">{{ ca.rotatedFrom ? '历史 CA（未保留）' : '无' }}</span>
              </dd>
            </div>
            <div class="kv-item">
              <dt>轮换为</dt>
              <dd>
                <button v-if="supersededByCA" type="button" class="link-button" @click="selectCA(supersededByCA.id)">{{ supersededByCA.name }}</button>
                <span v-else class="muted">尚未轮换</span>
              </dd>
            </div>
          </dl>
        </section>

        <section class="detail-section">
          <div class="detail-section-head"><h3>私钥与保护</h3></div>
          <dl class="kv-grid">
            <div class="kv-item">
              <dt>私钥状态</dt>
              <dd>
                <span class="status-pill" :class="`tone-${privateMeta.tone}`"><span class="status-dot" />{{ privateMeta.label }}</span>
              </dd>
            </div>
            <div class="kv-item">
              <dt>密钥版本</dt>
              <dd>{{ keyRecord ? `v${keyRecord.version}` : '—' }}</dd>
            </div>
            <div class="kv-item is-span-2">
              <dt>存储位置</dt>
              <dd>{{ ca.keyStorage }}</dd>
            </div>
            <div class="kv-item is-span-2">
              <dt>保护方式</dt>
              <dd>{{ ca.keyProtection }}</dd>
            </div>
            <div class="kv-item is-span-2">
              <dt>最近使用</dt>
              <dd>{{ keyRecord?.lastUsedAt ? formatDate(keyRecord.lastUsedAt, true) : '—' }}</dd>
            </div>
          </dl>
          <div class="notice is-info ca-inline-notice">
            <Info :size="14" :stroke-width="1.8" />
            <p>
              {{ backend.isRemote
                ? '私钥材料由 UCM 保管，本工作台与浏览器不会读取或展示私钥；此处仅展示从 UCM 同步的元数据与保护方式。'
                : 'CA 私钥材料不会在任何页面显示或导出；此处只展示存储位置、保护方式与模拟状态。' }}
            </p>
          </div>
        </section>

        <section class="detail-section">
          <div class="detail-section-head">
            <h3>吊销与在线状态</h3>
            <button v-if="canOcspTest" type="button" class="btn btn-sm" @click="openOcsp"><ShieldCheck :size="13" :stroke-width="1.8" />测试 OCSP</button>
          </div>
          <dl class="kv-grid">
            <div class="kv-item is-span-2">
              <dt>CRL 分发点</dt>
              <dd class="mono kv-url">{{ ca.crl.distributionPoint || '—' }}</dd>
            </div>
            <div class="kv-item">
              <dt>CRL 下次更新</dt>
              <dd :class="crlStale ? 'text-danger' : ''">{{ formatDate(ca.crl.nextUpdateAt, true) }}</dd>
            </div>
            <div class="kv-item">
              <dt>待发布吊销</dt>
              <dd>{{ ca.managed ? `${pendingRevocations.length} 条` : '外部维护' }}</dd>
            </div>
            <div class="kv-item is-span-2">
              <dt>OCSP 响应器</dt>
              <dd class="mono kv-url">{{ ca.ocsp.url }}</dd>
            </div>
            <div class="kv-item">
              <dt>OCSP 状态</dt>
              <dd><span class="status-pill" :class="`tone-${ocspMeta.tone}`"><span class="status-dot" />{{ ocspMeta.label }}</span></dd>
            </div>
            <div class="kv-item">
              <dt>最近检查</dt>
              <dd>{{ ca.ocsp.lastCheckedAt ? formatDate(ca.ocsp.lastCheckedAt, true) : '尚未检查' }}</dd>
            </div>
          </dl>
        </section>
      </div>

      <!-- Issued -->
      <div v-else-if="activeTab === 'issued'" class="subpanel">
        <div class="subpanel-head">
          <div>
            <h3 class="subpanel-title">签发记录</h3>
            <p class="subpanel-desc">
              {{ ca.kind === 'root' ? '根 CA 签发并管理的中间 CA。' : '由本 CA 签发并管理的终端实体证书。' }}共
              {{ issuedRows.length }} 个对象，其中 {{ validIssuedCount }} 个当前有效。
            </p>
          </div>
          <button
            v-if="ca.managed"
            type="button"
            class="btn btn-sm btn-primary"
            :disabled="ca.kind === 'root' ? !canCreateChild : !canSign"
            @click="ca.kind === 'root' ? openNewChild() : openIssue()"
          >
            <Plus :size="13" :stroke-width="1.9" />{{ ca.kind === 'root' ? '创建中间 CA' : '签发证书' }}
          </button>
        </div>

        <div v-if="issuedRows.length > 0" class="issued-table-wrap">
          <table class="data-table issued-table">
            <colgroup>
              <col style="width: 234px" />
              <col style="width: 112px" />
              <col style="width: 104px" />
              <col style="width: 118px" />
              <col style="width: 94px" />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">名称</th>
                <th scope="col">角色</th>
                <th scope="col">状态</th>
                <th scope="col">到期日</th>
                <th scope="col">剩余</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in issuedRows" :key="row.cert.id">
                <td>
                  <button type="button" class="issued-name link-button" @click="openCert(row.cert.id)">
                    <CertGlyph :cert="row.cert" :size="14" />
                    <span class="truncate">{{ row.cert.name }}</span>
                  </button>
                </td>
                <td class="cell-muted">{{ row.role === 'intermediate' ? '中间 CA' : row.cert.type }}</td>
                <td>
                  <span class="status-pill" :class="`tone-${trustMeta(row.cert).tone}`"><span class="status-dot" />{{ trustMeta(row.cert).label }}</span>
                </td>
                <td class="cell-mono">{{ formatDate(row.cert.notAfter) }}</td>
                <td class="tabular" :class="issuedDaysClass(row.cert)">{{ issuedDays(row.cert) }}</td>
                <td>
                  <div class="row-action-group">
                    <button type="button" class="mini-btn" @click="openCert(row.cert.id)"><ExternalLink :size="11" :stroke-width="1.8" />查看</button>
                    <button
                      v-if="row.role === 'leaf' && certCanBeRevoked(row.cert)"
                      type="button"
                      class="mini-btn is-danger"
                      @click="revokeLeaf(row.cert)"
                    >
                      <Ban :size="11" :stroke-width="1.8" />吊销
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <EmptyState
          v-else
          :icon="FileText"
          :title="ca.kind === 'root' ? '尚未创建中间 CA' : '尚未签发证书'"
          :description="ca.managed ? '使用右上角操作开始签发；新对象会出现在这里并计入签发统计。' : '外部 CA 的签发记录不由本工作台管理。'"
        >
          <button
            v-if="ca.managed"
            type="button"
            class="btn btn-sm btn-primary"
            :disabled="ca.kind === 'root' ? !canCreateChild : !canSign"
            @click="ca.kind === 'root' ? openNewChild() : openIssue()"
          >
            <Plus :size="13" :stroke-width="1.9" />{{ ca.kind === 'root' ? '创建中间 CA' : '签发证书' }}
          </button>
        </EmptyState>
      </div>

      <!-- Revocation -->
      <div v-else-if="activeTab === 'revocation'" class="revocation-grid">
        <section class="subpanel">
          <div class="subpanel-head">
            <div>
              <h3 class="subpanel-title">证书吊销列表（CRL）</h3>
              <p class="subpanel-desc">{{ backend.isRemote ? '通过 UCM 重新生成吊销列表并发布；CRL 编号与更新时间以服务端为准。' : '发布吊销记录并分发到 CRL 分发点（本地模拟）。' }}</p>
            </div>
            <button
              type="button"
              class="btn btn-sm"
              :disabled="!canGenerateCRL"
              :title="canGenerateCRL ? (backend.isRemote ? '由 UCM 重新生成 CRL' : '发布新一版 CRL') : backend.isRemote && ca.offline ? '离线 CA 不能重新生成 CRL' : '外部 CA 或已退役 CA 不可在本地生成 CRL'"
              @click="confirmGenerateCRL"
            >
              <RefreshCw :size="13" :stroke-width="1.8" />生成 CRL
            </button>
          </div>

          <dl class="kv-list">
            <div class="kv-row"><dt>CRL 编号</dt><dd>{{ crlGenerated ? `#${ca.crl.number}` : '尚未生成' }}</dd></div>
            <div class="kv-row"><dt>上次生成</dt><dd>{{ crlGenerated ? formatDate(ca.crl.lastGeneratedAt, true) : '—' }}</dd></div>
            <div class="kv-row">
              <dt>下次更新</dt>
              <dd :class="crlStale ? 'text-danger' : ''">
                {{ crlGenerated ? formatDate(ca.crl.nextUpdateAt, true) : '—' }}
                <span v-if="crlGenerated" class="kv-inline-note">{{ crlStale ? `已过期 ${Math.abs(daysUntil(ca.crl.nextUpdateAt, now))} 天` : `${daysUntil(ca.crl.nextUpdateAt, now)} 天后` }}</span>
              </dd>
            </div>
            <div class="kv-row"><dt>分发点</dt><dd class="mono kv-url">{{ ca.crl.distributionPoint || '—' }}</dd></div>
            <div class="kv-row"><dt>待发布</dt><dd>{{ ca.managed ? `${pendingRevocations.length} 条` : '外部维护' }}</dd></div>
            <div class="kv-row"><dt>已发布</dt><dd>{{ ca.managed ? `${revokedLeaves.length - pendingRevocations.length} 条` : '—' }}</dd></div>
          </dl>

          <div class="revoked-block">
            <div class="revoked-head">
              <span>吊销记录</span>
              <span class="revoked-count">{{ revokedLeaves.length }} 条</span>
            </div>
            <div v-if="revokedLeaves.length > 0" class="revoked-list">
              <div v-for="cert in revokedLeaves" :key="cert.id" class="revoked-row">
                <div class="revoked-main">
                  <button type="button" class="link-button revoked-name" @click="openCert(cert.id)">{{ cert.name }}</button>
                  <span class="revoked-meta">{{ cert.revoked?.reasonLabel }} · {{ cert.revoked ? formatDate(cert.revoked.at) : '—' }}</span>
                </div>
                <span class="tag" :class="cert.revoked?.published ? '' : 'is-warning'">{{ cert.revoked?.published ? '已发布' : '待发布' }}</span>
              </div>
            </div>
            <div v-else class="revoked-empty">该 CA 尚未吊销任何证书。</div>
          </div>
        </section>

        <section class="subpanel">
          <div class="subpanel-head">
            <div>
              <h3 class="subpanel-title">在线证书状态协议（OCSP）</h3>
              <p class="subpanel-desc">{{ backend.isRemote ? 'UCM 模式下本工作台不提供本地模拟 OCSP 查询；响应器配置从 UCM 同步。' : '按证书序列号查询吊销状态，响应由本地模拟生成。' }}</p>
            </div>
            <button
              type="button"
              class="btn btn-sm"
              :disabled="!canOcspTest"
              :title="canOcspTest ? '向本地 OCSP 响应器查询证书状态' : backend.isRemote ? 'UCM 模式不提供本地模拟 OCSP 查询' : '外部 CA 不支持本地 OCSP 测试'"
              @click="openOcsp"
            >
              <ShieldCheck :size="13" :stroke-width="1.8" />测试 OCSP
            </button>
          </div>

          <dl class="kv-list">
            <div class="kv-row">
              <dt>响应器</dt>
              <dd class="mono kv-url">{{ ca.ocsp.url }}</dd>
            </div>
            <div class="kv-row">
              <dt>状态</dt>
              <dd><span class="status-pill" :class="`tone-${ocspMeta.tone}`"><span class="status-dot" />{{ ocspMeta.label }}</span></dd>
            </div>
            <div class="kv-row"><dt>最近检查</dt><dd>{{ ca.ocsp.lastCheckedAt ? formatDate(ca.ocsp.lastCheckedAt, true) : '尚未检查' }}</dd></div>
            <div class="kv-row"><dt>24h 请求数</dt><dd class="tabular">{{ ca.ocsp.requests24h.toLocaleString('zh-CN') }}</dd></div>
            <div class="kv-row"><dt>响应有效期</dt><dd>{{ backend.isRemote ? '由 UCM 配置' : '约 1 小时（模拟）' }}</dd></div>
          </dl>

          <div v-if="backend.isRemote" class="notice is-info ca-inline-notice">
            <Info :size="14" :stroke-width="1.8" />
            <p>OCSP 查询由 UCM 控制台或支持 OCSP 的客户端完成；本工作台仅展示从 UCM 同步的响应器配置，不发起本地模拟查询。</p>
          </div>
          <div v-else-if="!ca.managed" class="notice is-info ca-inline-notice">
            <Globe :size="14" :stroke-width="1.8" />
            <p>外部 CA 的 CRL 与 OCSP 由签发者维护，本工作台只展示其公开信息，不执行生成或签名。</p>
          </div>
          <div v-else-if="!ca.ocsp.enabled" class="notice is-warning ca-inline-notice">
            <TriangleAlert :size="14" :stroke-width="1.8" />
            <p>OCSP 响应器当前已停用。仍可通过 CRL 验证吊销状态，或在“配置”中填写响应器地址后启用。</p>
          </div>
          <div v-else class="notice is-info ca-inline-notice">
            <Info :size="14" :stroke-width="1.8" />
            <p>OCSP 响应器处于活动状态。点击“测试 OCSP”可选择一个证书并查看本地模拟的 good / revoked 响应。</p>
          </div>
        </section>
      </div>

      <!-- Config -->
      <div v-else class="ca-config">
        <div v-if="backend.isRemote" class="notice is-info">
          <Info :size="14" :stroke-width="1.8" />
          <p>当前 CA 配置从 UCM 同步并在本页只读。请在 UCM 控制台修改 CA 的有效期、路径约束、OCSP 或模板授权，然后在“后端连接”中同步。</p>
        </div>
        <div v-else-if="!ca.managed" class="notice is-warning">
          <TriangleAlert :size="14" :stroke-width="1.8" />
          <p>外部 CA 为只读信任锚，不能修改配置。</p>
        </div>
        <div v-else-if="ca.retired" class="notice is-warning">
          <TriangleAlert :size="14" :stroke-width="1.8" />
          <p>该 CA 已退役，配置只读。请在其轮换后的新 CA 上继续管理。</p>
        </div>

        <div class="ca-config-grid">
          <section class="detail-section">
            <div class="detail-section-head"><h3>签发约束</h3></div>
            <div class="form-grid">
              <label class="field">
                <span class="field-label">路径长度约束</span>
                <select v-model.number="config.pathLen" class="select" :disabled="configReadOnly">
                  <option v-for="value in [0, 1, 2, 3]" :key="value" :value="value">
                    {{ value === 0 ? '0 · 仅签发终端证书' : `${value} · 可再签发 ${value} 级中间 CA` }}
                  </option>
                </select>
                <span class="field-hint">修改只会影响之后创建的中间 CA；已有下级 CA 仍可继续使用。</span>
              </label>
              <label class="field">
                <span class="field-label">最大有效期（天）</span>
                <input v-model.number="config.maxValidityDays" class="input" type="number" min="1" max="3650" step="1" :disabled="configReadOnly" />
                <span class="field-hint">签发与续期时校验的上限；模板的默认有效期不能超过此值。</span>
              </label>
              <label class="field span-2">
                <span class="field-label">描述</span>
                <textarea v-model="config.description" class="textarea" rows="3" maxlength="300" :disabled="configReadOnly" />
                <span class="field-hint">描述 CA 的用途、信任边界与运维负责人。</span>
              </label>
            </div>
          </section>

          <section class="detail-section">
            <div class="detail-section-head"><h3>OCSP 响应器</h3></div>
            <div class="form-grid">
              <div class="field span-2">
                <span class="field-label">响应器状态</span>
                <div class="form-row switch-row">
                  <ToggleSwitch v-model="config.ocspEnabled" label="启用 OCSP 响应器" :disabled="configReadOnly" />
                  <span>{{ config.ocspEnabled ? '已启用' : '已停用' }}</span>
                </div>
                <span class="field-hint">停用后，OCSP 查询将返回 unknown，证书链验证会提示仅能依赖 CRL。</span>
              </div>
              <label class="field span-2">
                <span class="field-label">OCSP 地址</span>
                <input
                  v-model="config.ocspUrl"
                  class="input mono"
                  type="text"
                  placeholder="http://ocsp.aegis.internal/…"
                  :disabled="configReadOnly"
                />
                <span class="field-hint">{{ backend.isRemote ? 'UCM 模式下来自 UCM 的响应器配置，此处只读。' : '用于展示与模拟查询，不会发起真实网络请求。' }}</span>
              </label>
            </div>

            <div v-if="ca.kind === 'intermediate'" class="config-templates">
              <div class="form-section-title">允许的签发模板</div>
              <div class="check-grid">
                <label v-for="template in configTemplates" :key="template.id" class="check-row">
                  <input v-model="config.templateIds" type="checkbox" :value="template.id" :disabled="configReadOnly" />
                  <span>
                    {{ template.name }}
                    <span class="check-hint">{{ template.enabled ? '已启用' : '已停用' }} · 默认 {{ template.defaultValidityDays }} 天</span>
                  </span>
                </label>
              </div>
              <p class="field-hint template-hint">
                变更后立即影响可签发的证书类型与自动续期；已签发证书不会改变。
              </p>
            </div>
            <div v-else class="notice is-info ca-inline-notice">
              <Info :size="14" :stroke-width="1.8" />
              <p>根 CA 仅用于签发中间 CA，不直接使用终端证书模板，因此无需配置允许模板。</p>
            </div>
          </section>
        </div>

        <p v-if="configError" class="form-error" role="alert">{{ configError }}</p>

        <div class="ca-config-actions">
          <span class="ca-config-status" :class="{ 'is-dirty': configDirty }">
            {{ configReadOnly ? '当前配置为只读' : configDirty ? '有未保存的配置更改' : '当前配置已保存' }}
          </span>
          <button type="button" class="btn btn-sm btn-ghost" :disabled="!configDirty || configReadOnly" @click="resetConfigDraft">还原</button>
          <button type="button" class="btn btn-sm btn-primary" :disabled="!configDirty || configReadOnly" @click="saveConfig">
            <Check :size="13" :stroke-width="1.9" />应用配置
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
