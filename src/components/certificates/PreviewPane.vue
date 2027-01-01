<script setup lang="ts">
import { computed } from 'vue'
import {
  ArrowUpRight,
  Ban,
  CircleCheck,
  Download,
  Info,
  Layers,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-vue-next'
import CertGlyph from '@/components/ui/CertGlyph.vue'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import {
  certCanBeRevoked,
  daysUntil,
  EFFECTIVE_TRUST_META,
  formatDate,
  getCertStatus,
  getCertWarnings,
  getEffectiveTrust,
  keychainDisplayLabel,
  shortSerial,
} from '@/lib/pki'
import type { Certificate } from '@/types'

const props = defineProps<{ certs: Certificate[] }>()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

const single = computed<Certificate | null>(() => (props.certs.length === 1 ? (props.certs[0] ?? null) : null))
const trustMeta = computed(() => (single.value ? EFFECTIVE_TRUST_META[getEffectiveTrust(single.value, now)] : null))
const warnings = computed(() => (single.value ? getCertWarnings(single.value, now) : []))
const primaryWarning = computed(() => warnings.value[0] ?? { tone: 'success' as const, text: '未发现关键问题' })
const warningTitle = computed(() => warnings.value.map((warning) => warning.text).join('\n'))
const warningIcon = computed(() => (primaryWarning.value.tone === 'success' ? CircleCheck : TriangleAlert))
const statusCode = computed(() => (single.value ? getCertStatus(single.value, now) : 'valid'))
const days = computed(() => (single.value ? daysUntil(single.value.notAfter, now) : 0))
const daysText = computed(() => (days.value < 0 ? `已过期 ${Math.abs(days.value)} 天` : `${days.value} 天`))
const daysClass = computed(() =>
  statusCode.value === 'expired' ? 'is-danger' : statusCode.value === 'expiring' ? 'is-warning' : '',
)
const keychainLabel = computed(() => {
  const cert = single.value
  if (!cert) return ''
  return keychainDisplayLabel(cert.keychain, backend.isRemote)
})
const serialShort = computed(() => (single.value ? shortSerial(single.value.serial, 8, 5) : ''))
const revocableIds = computed(() => props.certs.filter(certCanBeRevoked).map((cert) => cert.id))

const multiSummary = computed(() => {
  const revoked = props.certs.filter((cert) => cert.revoked).length
  const expiring = props.certs.filter((cert) => getCertStatus(cert, now) === 'expiring').length
  const untrusted = props.certs.filter((cert) => getEffectiveTrust(cert, now) === 'untrusted').length
  const parts: string[] = []
  if (revoked > 0) parts.push(`${revoked} 个已吊销`)
  if (expiring > 0) parts.push(`${expiring} 个即将到期`)
  if (untrusted > 0) parts.push(`${untrusted} 个不受信任`)
  if (parts.length === 0) parts.push('未发现需要立即处理的状态')
  return parts.join(' · ')
})

function openCert(id: string): void {
  ui.openCertDetail(id)
}

function openExport(ids: string[]): void {
  ui.openDialog({ kind: 'export', certIds: ids })
}

function openRenew(id: string): void {
  ui.openDialog({ kind: 'renew', certIds: [id] })
}

function openVerify(id: string): void {
  ui.openDialog({ kind: 'verify', certId: id })
}

function openRevoke(ids: string[]): void {
  ui.openDialog({ kind: 'revoke', certIds: ids })
}

function clearSelection(): void {
  ui.setSelectedCertIds([])
  ui.setAnchorId(null)
}
</script>

<template>
  <section v-if="single && trustMeta" class="preview-panel" aria-label="证书摘要">
    <div class="preview-single">
      <div class="preview-glyph">
        <CertGlyph :cert="single" :size="19" />
      </div>
      <div class="preview-main">
        <div class="preview-head">
          <h2 class="preview-name">{{ single.name }}</h2>
          <span class="tag">{{ single.type }}</span>
          <span class="status-pill" :class="`tone-${trustMeta.tone}`">
            <span class="status-dot" />{{ trustMeta.label }}
          </span>
          <span class="tag is-quiet">{{ keychainLabel }}</span>
          <button type="button" class="preview-open" title="打开完整证书详情（Enter）" @click="openCert(single.id)">
            打开详情
            <ArrowUpRight :size="12" :stroke-width="1.8" />
          </button>
        </div>

        <div class="preview-identities">
          <div class="preview-id">
            <span class="preview-label">Subject</span>
            <span class="preview-value" :title="single.subject">{{ single.subject }}</span>
          </div>
          <div class="preview-id">
            <span class="preview-label">Issuer</span>
            <span class="preview-value" :title="single.issuer">{{ single.issuer }}</span>
          </div>
          <div class="preview-id is-serial">
            <span class="preview-label">序列号</span>
            <span class="preview-value is-mono" :title="single.serial">{{ serialShort }}</span>
          </div>
        </div>

        <div class="preview-meta">
          <span class="preview-meta-item">
            <span class="preview-label">生效</span>{{ formatDate(single.notBefore, true) }}
          </span>
          <span class="preview-meta-item">
            <span class="preview-label">到期</span>{{ formatDate(single.notAfter, true) }}
          </span>
          <span class="preview-meta-item">
            <span class="preview-label">剩余</span>
            <span class="preview-days" :class="daysClass">{{ daysText }}</span>
          </span>
          <span class="preview-warning" :class="`tone-${primaryWarning.tone}`" :title="warningTitle">
            <component :is="warningIcon" :size="13" :stroke-width="1.8" />
            <span class="truncate">{{ primaryWarning.text }}</span>
            <span v-if="warnings.length > 1" class="preview-warning-more">+{{ warnings.length - 1 }}</span>
          </span>
          <span class="preview-actions">
            <button type="button" class="mini-btn" @click="openVerify(single.id)">
              <ShieldCheck :size="12" :stroke-width="1.8" />验证
            </button>
            <button
              v-if="single.certKind === 'leaf'"
              type="button"
              class="mini-btn is-primary"
              :disabled="backend.isRemote && Boolean(single.revoked)"
              :title="backend.isRemote && single.revoked ? '已吊销证书请在“新建 → 签发新证书”中重新签发' : undefined"
              @click="openRenew(single.id)"
            >
              <RefreshCw :size="12" :stroke-width="1.8" />{{ single.revoked ? '重新签发' : '续期' }}
            </button>
            <button type="button" class="mini-btn" @click="openExport([single.id])">
              <Download :size="12" :stroke-width="1.8" />导出
            </button>
          </span>
        </div>
      </div>
    </div>
  </section>

  <section v-else-if="certs.length > 1" class="preview-panel" aria-label="多选摘要">
    <div class="preview-multi">
      <div class="preview-glyph">
        <Layers :size="19" :stroke-width="1.7" />
      </div>
      <div class="preview-multi-main">
        <div class="preview-multi-head">
          <h2 class="preview-name">已选择 {{ certs.length }} 个证书</h2>
          <span class="tag is-accent">批量操作</span>
        </div>
        <div class="preview-multi-summary">{{ multiSummary }}</div>
      </div>
      <div class="preview-actions">
        <button type="button" class="mini-btn" @click="clearSelection">取消选择</button>
        <button type="button" class="mini-btn is-primary" @click="openExport(certs.map((cert) => cert.id))">
          <Download :size="12" :stroke-width="1.8" />导出所选
        </button>
        <button
          type="button"
          class="mini-btn is-danger"
          :disabled="revocableIds.length === 0"
          :title="revocableIds.length === 0 ? '所选证书中没有可吊销的终端证书' : `吊销 ${revocableIds.length} 张终端证书`"
          @click="openRevoke(revocableIds)"
        >
          <Ban :size="12" :stroke-width="1.8" />吊销所选{{ revocableIds.length > 0 ? `（${revocableIds.length}）` : '' }}
        </button>
      </div>
    </div>
  </section>

  <section v-else class="preview-panel is-empty" aria-label="证书摘要">
    <div class="preview-empty">
      <Info :size="14" :stroke-width="1.8" />
      <span>未选择证书 — 单击证书查看摘要，双击打开完整详情，右键查看更多操作。</span>
    </div>
  </section>
</template>
