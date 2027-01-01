<script setup lang="ts">
import { computed, reactive } from 'vue'
import { ChevronDown, ChevronRight, GitBranch, ShieldCheck } from 'lucide-vue-next'
import CertGlyph from '@/components/ui/CertGlyph.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import {
  daysUntil,
  EFFECTIVE_TRUST_META,
  formatDate,
  getChainCertificates,
  getEffectiveTrust,
} from '@/lib/pki'
import type { Certificate } from '@/types'

const props = defineProps<{ cert: Certificate }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

const chain = computed(() => getChainCertificates(props.cert, pki.data.certificates))
const collapsed = reactive(new Set<string>())

interface ChainRow {
  cert: Certificate
  depth: number
  hasChildren: boolean
  expanded: boolean
}

const rows = computed<ChainRow[]>(() => {
  const list = chain.value
  const result: ChainRow[] = []
  let stopDepth = Number.POSITIVE_INFINITY
  list.forEach((item, index) => {
    if (index > stopDepth) return
    const hasChildren = index < list.length - 1
    const isCollapsed = collapsed.has(item.id)
    result.push({ cert: item, depth: index, hasChildren, expanded: !isCollapsed })
    if (hasChildren && isCollapsed) stopDepth = index
  })
  return result
})

function toggle(id: string): void {
  if (collapsed.has(id)) collapsed.delete(id)
  else collapsed.add(id)
}

function roleLabel(cert: Certificate): string {
  if (cert.certKind === 'root') return '根 CA'
  if (cert.certKind === 'intermediate') return '中间 CA'
  return '终端实体证书'
}

function trustMeta(cert: Certificate) {
  return EFFECTIVE_TRUST_META[getEffectiveTrust(cert, now)]
}

function expiryLabel(cert: Certificate): string {
  const days = daysUntil(cert.notAfter, now)
  return days < 0 ? `已过期 ${Math.abs(days)} 天` : `剩余 ${days} 天`
}

function openCert(id: string): void {
  ui.openCertDetail(id)
}

function openVerify(): void {
  ui.openDialog({ kind: 'verify', certId: props.cert.id })
}
</script>

<template>
  <div class="detail-tab">
    <div class="chain-summary">
      <div class="chain-summary-main">
        <div class="chain-summary-icon"><ShieldCheck :size="18" :stroke-width="1.7" /></div>
        <div>
          <div class="chain-summary-title">证书链 · {{ chain.length }} 级</div>
          <div class="chain-summary-sub">
            信任锚：{{ chain[0]?.name ?? '未找到' }} · 终端：{{ cert.name }}
          </div>
        </div>
      </div>
      <button type="button" class="btn btn-sm btn-primary" @click="openVerify">
        <ShieldCheck :size="13" :stroke-width="1.8" />验证证书链
      </button>
    </div>

    <div class="chain-legend">
      <span><GitBranch :size="12" :stroke-width="1.8" />按 Root CA → Intermediate CA → End Entity 排列</span>
      <span class="chain-legend-hint">点击箭头折叠下级；点击证书名称可切换到对应详情。</span>
    </div>

    <div class="chain-list" role="tree" aria-label="证书链">
      <div
        v-for="row in rows"
        :key="row.cert.id"
        class="chain-row"
        role="treeitem"
        :aria-level="row.depth + 1"
        :aria-expanded="row.hasChildren ? row.expanded : undefined"
        :style="{ '--depth': row.depth }"
      >
        <button
          v-if="row.hasChildren"
          type="button"
          class="chain-toggle"
          :title="row.expanded ? '折叠下级证书' : '展开下级证书'"
          :aria-label="row.expanded ? '折叠下级证书' : '展开下级证书'"
          @click="toggle(row.cert.id)"
        >
          <component :is="row.expanded ? ChevronDown : ChevronRight" :size="14" :stroke-width="1.9" />
        </button>
        <span v-else class="chain-toggle-spacer" />

        <div class="chain-node" :class="{ 'is-current': row.cert.id === cert.id }">
          <div class="chain-node-head">
            <span class="chain-node-glyph"><CertGlyph :cert="row.cert" :size="16" /></span>
            <button type="button" class="chain-node-name link-button" @click="openCert(row.cert.id)">
              {{ row.cert.name }}
            </button>
            <span class="tag">{{ roleLabel(row.cert) }}</span>
            <span v-if="row.cert.id === cert.id" class="tag is-accent">当前证书</span>
            <span class="status-pill chain-node-status" :class="`tone-${trustMeta(row.cert).tone}`">
              <span class="status-dot" />{{ trustMeta(row.cert).label }}
            </span>
          </div>

          <div class="chain-node-body">
            <div class="chain-node-subject" :title="row.cert.subject">{{ row.cert.subject }}</div>
            <div class="chain-node-meta">
              <span><span class="preview-label">有效期</span>{{ formatDate(row.cert.notBefore) }} → {{ formatDate(row.cert.notAfter) }}</span>
              <span class="chain-node-expiry" :class="{ 'is-danger': daysUntil(row.cert.notAfter, now) < 0 }">{{ expiryLabel(row.cert) }}</span>
              <span><span class="preview-label">签发者</span>{{ row.cert.issuer }}</span>
            </div>
          </div>

          <div v-if="row.cert.id !== cert.id" class="chain-node-foot">
            <button type="button" class="mini-btn" @click="openCert(row.cert.id)">打开此证书</button>
          </div>
        </div>
      </div>
    </div>

    <div class="notice is-info">
      <ShieldCheck :size="14" :stroke-width="1.8" />
      <p>
        <template v-if="backend.isRemote">
          证书链依据 UCM 中的 CA 层级与签发关系构建，每一级均展示 UCM 返回的有效期与信任状态。点击“验证证书链”可由服务端结合 OpenSSL 与 UCM 状态检查有效期、签名、信任锚与吊销状态。
        </template>
        <template v-else>
          证书链基于本地模拟数据构建，每一级均展示当前有效期与信任状态。点击“验证证书链”可运行有效期、签名、信任锚与吊销状态四项检查。
        </template>
      </p>
    </div>
  </div>
</template>
