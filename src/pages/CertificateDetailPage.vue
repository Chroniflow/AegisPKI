<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ArrowLeft,
  Ban,
  ChevronRight,
  Download,
  GitBranch,
  Info,
  RefreshCw,
  Shield,
  ShieldCheck,
} from 'lucide-vue-next'
import CertGlyph from '@/components/ui/CertGlyph.vue'
import DetailOverview from '@/components/detail/DetailOverview.vue'
import DetailChain from '@/components/detail/DetailChain.vue'
import DetailExtensions from '@/components/detail/DetailExtensions.vue'
import DetailTrust from '@/components/detail/DetailTrust.vue'
import DetailKey from '@/components/detail/DetailKey.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import {
  EFFECTIVE_TRUST_META,
  certCanBeRevoked,
  daysUntil,
  formatDate,
  getEffectiveTrust,
  keychainDisplayLabel,
} from '@/lib/pki'
import { formatKeyAlgorithm } from '@/lib/certFactory'
import type { Certificate, DetailTab } from '@/types'

const props = defineProps<{ cert: Certificate }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

const TABS: { key: DetailTab; label: string }[] = [
  { key: 'overview', label: '概览' },
  { key: 'chain', label: '证书链' },
  { key: 'extensions', label: '扩展信息' },
  { key: 'trust', label: '信任设置' },
  { key: 'key', label: '密钥信息' },
]

const activeTab = ref<DetailTab>('overview')
const isLeaf = computed(() => props.cert.certKind === 'leaf')
const canRevoke = computed(() => certCanBeRevoked(props.cert))
const canRenew = computed(() => isLeaf.value && !(backend.isRemote && props.cert.revoked))
const trustMeta = computed(() => EFFECTIVE_TRUST_META[getEffectiveTrust(props.cert, now)])
const days = computed(() => daysUntil(props.cert.notAfter, now))
const daysText = computed(() => (days.value < 0 ? `已过期 ${Math.abs(days.value)} 天` : `剩余 ${days.value} 天`))
const daysClass = computed(() => (days.value < 0 ? 'text-danger' : days.value <= 30 ? 'text-warning' : ''))
const keychainLabel = computed(() =>
  keychainDisplayLabel(props.cert.keychain, backend.isRemote),
)
const issuerCA = computed(() =>
  props.cert.caId ? pki.data.cas.find((ca) => ca.id === props.cert.caId) : undefined,
)
const certCA = computed(() => pki.data.cas.find((ca) => ca.certId === props.cert.id))
const linkedCA = computed(() => certCA.value ?? issuerCA.value)
const template = computed(() =>
  props.cert.templateId ? pki.data.templates.find((item) => item.id === props.cert.templateId) : undefined,
)
const keyRecord = computed(() => pki.data.keys.find((item) => item.id === props.cert.keyId))
const renewLabel = computed(() => {
  if (backend.isRemote) return props.cert.revoked ? '已吊销证书' : '续期'
  return props.cert.revoked ? '重新签发' : '续期 / 重新签发'
})
const renewHint = computed(() => {
  if (!isLeaf.value) return backend.isRemote ? 'CA 证书请在 UCM 控制台更新' : 'CA 证书请使用“轮换 CA”'
  if (backend.isRemote) {
    return props.cert.revoked ? '已吊销证书请在“新建 → 签发新证书”中重新签发' : '通过 UCM 沿用现有密钥与主体续期'
  }
  return '选择 CA、模板、有效期并生成 CSR'
})
const keyLabel = computed(() =>
  keyRecord.value ? formatKeyAlgorithm(keyRecord.value.algorithm, keyRecord.value.keySize) : '',
)

function openVerify(): void {
  ui.openDialog({ kind: 'verify', certId: props.cert.id })
}

function openExport(): void {
  ui.openDialog({ kind: 'export', certIds: [props.cert.id] })
}

function openRenew(): void {
  if (!isLeaf.value) return
  if (backend.isRemote && props.cert.revoked) {
    ui.notify({
      tone: 'info',
      title: '已吊销证书不能通过 UCM 续期',
      detail: '请在“新建 → 签发新证书”中重新签发；如密钥已泄露，应生成新密钥。',
    })
    return
  }
  ui.openDialog({ kind: 'renew', certIds: [props.cert.id] })
}

function openRevoke(): void {
  if (!canRevoke.value) return
  ui.openDialog({ kind: 'revoke', certIds: [props.cert.id] })
}

function openLinkedCA(): void {
  if (linkedCA.value) ui.openCA(linkedCA.value.id)
}

function onTabKeydown(event: KeyboardEvent, index: number): void {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
  event.preventDefault()
  const offset = event.key === 'ArrowRight' ? 1 : -1
  const nextIndex = (index + offset + TABS.length) % TABS.length
  const next = TABS[nextIndex]
  if (!next) return
  activeTab.value = next.key
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>('.detail-tabs [role="tab"][aria-selected="true"]')?.focus()
  })
}
</script>

<template>
  <div class="detail-page">
    <div class="detail-topbar">
      <button type="button" class="detail-back" title="返回证书列表（Esc）" @click="ui.closeCertDetail()">
        <ArrowLeft :size="14" :stroke-width="1.8" />证书库
      </button>
      <span class="detail-topbar-sep">/</span>
      <span class="detail-topbar-title">证书详情</span>
      <span class="spacer" />
      <span class="tag">{{ backend.isRemote ? 'UCM 证书 · 真实数据' : cert.imported ? '导入证书 · 模拟元数据' : '模拟证书数据' }}</span>
    </div>

    <header class="detail-header">
      <div class="detail-title-row">
        <div class="detail-glyph"><CertGlyph :cert="cert" :size="23" /></div>
        <div class="detail-title-main">
          <div class="detail-title-line">
            <h1 class="detail-title">{{ cert.name }}</h1>
            <span class="status-pill" :class="`tone-${trustMeta.tone}`">
              <span class="status-dot" />{{ trustMeta.label }}
            </span>
            <span class="tag">{{ cert.type }}</span>
            <span class="tag is-quiet">{{ keychainLabel }}</span>
            <span v-if="cert.imported" class="tag">外部导入</span>
          </div>
          <div class="detail-subject-line" :title="cert.subject">{{ cert.subject }}</div>
        </div>
        <div class="detail-expiry">
          <span class="preview-label">到期</span>
          <strong :class="daysClass">{{ formatDate(cert.notAfter) }}</strong>
          <span :class="daysClass">{{ daysText }}</span>
        </div>
      </div>
      <nav class="tabs detail-tabs" role="tablist" aria-label="证书详情页签">
        <button
          v-for="(tab, index) in TABS"
          :key="tab.key"
          type="button"
          role="tab"
          class="tab"
          :class="{ 'is-active': activeTab === tab.key }"
          :aria-selected="activeTab === tab.key"
          :tabindex="activeTab === tab.key ? 0 : -1"
          @click="activeTab = tab.key"
          @keydown="onTabKeydown($event, index)"
        >
          {{ tab.label }}
        </button>
      </nav>
    </header>

    <div class="detail-body">
      <main class="detail-content" role="tabpanel" :aria-label="TABS.find((tab) => tab.key === activeTab)?.label">
        <DetailOverview v-if="activeTab === 'overview'" :cert="cert" />
        <DetailChain v-else-if="activeTab === 'chain'" :cert="cert" />
        <DetailExtensions v-else-if="activeTab === 'extensions'" :cert="cert" />
        <DetailTrust v-else-if="activeTab === 'trust'" :cert="cert" />
        <DetailKey v-else :cert="cert" />
      </main>

      <aside class="detail-aside" aria-label="证书控制与状态摘要">
        <section class="aside-card">
          <div class="aside-card-title">证书控制</div>
          <div class="aside-actions">
            <button type="button" class="aside-action" @click="openVerify">
              <ShieldCheck :size="16" :stroke-width="1.7" />
              <span class="aside-action-text">
                <strong>验证证书链</strong>
                <small>有效期、签名、信任锚与吊销状态</small>
              </span>
              <ChevronRight class="aside-action-chevron" :size="13" :stroke-width="1.8" />
            </button>
            <button type="button" class="aside-action" @click="openExport">
              <Download :size="16" :stroke-width="1.7" />
              <span class="aside-action-text">
                <strong>导出证书</strong>
                <small>{{ backend.isRemote ? 'PEM · DER · PKCS#7（不含私钥）' : 'PEM · DER · PKCS#7 · PKCS#12（模拟）' }}</small>
              </span>
              <ChevronRight class="aside-action-chevron" :size="13" :stroke-width="1.8" />
            </button>
            <button type="button" class="aside-action" :disabled="!canRenew" @click="openRenew">
              <RefreshCw :size="16" :stroke-width="1.7" />
              <span class="aside-action-text">
                <strong>{{ renewLabel }}</strong>
                <small>{{ renewHint }}</small>
              </span>
              <ChevronRight class="aside-action-chevron" :size="13" :stroke-width="1.8" />
            </button>
            <button
              type="button"
              class="aside-action is-danger"
              :disabled="!canRevoke"
              @click="openRevoke"
            >
              <Ban :size="16" :stroke-width="1.7" />
              <span class="aside-action-text">
                <strong>{{ cert.revoked ? '证书已吊销' : '吊销证书' }}</strong>
                <small>{{
                  canRevoke ? '选择吊销原因并二次确认' : cert.revoked ? '吊销记录保留在 CRL 中' : 'CA 证书请在 CA 管理中轮换'
                }}</small>
              </span>
              <ChevronRight class="aside-action-chevron" :size="13" :stroke-width="1.8" />
            </button>
            <button v-if="linkedCA" type="button" class="aside-action" @click="openLinkedCA">
              <component :is="certCA ? Shield : GitBranch" :size="16" :stroke-width="1.7" />
              <span class="aside-action-text">
                <strong>{{ certCA ? '在 CA 管理中查看此 CA' : '在 CA 管理中查看签发者' }}</strong>
                <small>{{ linkedCA.name }}</small>
              </span>
              <ChevronRight class="aside-action-chevron" :size="13" :stroke-width="1.8" />
            </button>
          </div>
        </section>

        <section class="aside-card">
          <div class="aside-card-title">状态摘要</div>
          <dl class="aside-kv">
            <div><dt>剩余有效期</dt><dd :class="daysClass">{{ daysText }}</dd></div>
            <div><dt>信任策略来源</dt><dd>{{ cert.trustSource }}</dd></div>
            <div><dt>签发 CA</dt><dd>{{ issuerCA?.name ?? '未解析的签发者' }}</dd></div>
            <div v-if="template"><dt>签发模板</dt><dd>{{ template.name }}</dd></div>
            <div>
              <dt>关联密钥</dt>
              <dd>
                {{
                  keyRecord
                    ? `${keyLabel} · v${keyRecord.version}`
                    : cert.privateKey === 'external'
                      ? '外部 CA 管理'
                      : '未找到密钥记录'
                }}
              </dd>
            </div>
            <div v-if="cert.renewedAt">
              <dt>最近续期</dt>
              <dd>{{ formatDate(cert.renewedAt) }}<span v-if="cert.renewCount"> · 第 {{ cert.renewCount }} 次</span></dd>
            </div>
            <div v-if="cert.revoked">
              <dt>吊销时间</dt>
              <dd class="text-danger">{{ formatDate(cert.revoked.at, true) }}</dd>
            </div>
            <div v-if="cert.replacedBy">
              <dt>替代证书</dt>
              <dd>已重新签发</dd>
            </div>
          </dl>
        </section>

        <div class="aside-note">
          <Info :size="13" :stroke-width="1.8" />
          <span>
            {{ backend.isRemote
              ? '本页证书、Subject、扩展与指纹来自 UCM；密钥由 UCM 托管，私钥不会在此显示或导出。'
              : '本页面所有证书与密钥信息均为本地模拟数据；私钥材料不会在此显示。' }}
          </span>
        </div>
      </aside>
    </div>
  </div>
</template>
