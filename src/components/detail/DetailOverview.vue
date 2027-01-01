<script setup lang="ts">
import { computed } from 'vue'
import { Copy, TriangleAlert } from 'lucide-vue-next'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { copyText } from '@/lib/download'
import {
  daysUntil,
  formatDate,
  getCertStatus,
  getCertWarnings,
} from '@/lib/pki'
import { formatEkuList, formatKeyAlgorithm, formatKeyUsageList } from '@/lib/certFactory'
import type { Certificate } from '@/types'

const props = defineProps<{ cert: Certificate }>()
const ui = useUiStore()
const backend = useBackendStore()
const now = Date.now()

const issues = computed(() => getCertWarnings(props.cert, now).filter((warning) => warning.tone !== 'success'))
const statusCode = computed(() => getCertStatus(props.cert, now))
const days = computed(() => daysUntil(props.cert.notAfter, now))

const validity = computed(() => {
  const start = new Date(props.cert.notBefore).getTime()
  const end = new Date(props.cert.notAfter).getTime()
  const total = Math.max(1, end - start)
  const used = Math.max(0, Math.min(100, ((now - start) / total) * 100))
  return { used, remaining: 100 - used }
})

const validityTone = computed(() => {
  if (statusCode.value === 'expired' || statusCode.value === 'revoked') return 'tone-danger'
  if (statusCode.value === 'expiring' || statusCode.value === 'notYetValid') return 'tone-warning'
  return 'tone-accent'
})

const validityCaption = computed(() => {
  if (statusCode.value === 'notYetValid') return '尚未生效'
  if (statusCode.value === 'expired') return `已过期 ${Math.abs(days.value)} 天`
  if (statusCode.value === 'revoked') return `已于 ${formatDate(props.cert.revoked?.at ?? props.cert.notAfter)} 吊销`
  return `已使用 ${Math.round(validity.value.used)}% 有效期 · 剩余 ${days.value} 天`
})

const basicConstraintsText = computed(() => {
  const bc = props.cert.basicConstraints
  if (!bc.ca) return 'CA:FALSE'
  return `CA:TRUE${typeof bc.pathLen === 'number' ? `, pathlen:${bc.pathLen}` : ''}`
})

const keyLengthLabel = computed(() => {
  if (props.cert.keyAlgorithm === 'RSA') return `${props.cert.keySize} 位`
  if (props.cert.keyAlgorithm === 'ECDSA') return `P-${props.cert.keySize}（${props.cert.keySize} 位）`
  if (props.cert.keyAlgorithm === 'Ed25519') return '256 位（Ed25519）'
  if (props.cert.keyAlgorithm === 'Ed448') return '456 位（Ed448）'
  if (props.cert.keyAlgorithm === 'ML-DSA') return `ML-DSA-${props.cert.keySize}`
  return props.cert.keySize > 0 ? `${props.cert.keySize} 位` : '—'
})

function copyValue(text: string, label: string): void {
  void copyText(text).then((ok) => {
    ui.notify({
      tone: ok ? 'success' : 'warning',
      title: ok ? `已复制${label}` : '复制失败',
      detail: ok ? `${label}已复制到剪贴板。` : '浏览器未授予剪贴板权限，请手动选择文本复制。',
    })
  })
}
</script>

<template>
  <div class="detail-tab">
    <div v-if="issues.length > 0" class="detail-warnings">
      <div
        v-for="warning in issues"
        :key="warning.text"
        class="notice"
        :class="warning.tone === 'danger' ? 'is-danger' : 'is-warning'"
      >
        <TriangleAlert :size="14" :stroke-width="1.8" />
        <p>{{ warning.text }}</p>
      </div>
    </div>

    <section class="detail-section">
      <div class="detail-section-head">
        <h3>有效期</h3>
        <span class="detail-section-hint">证书生效时间、到期时间与当前使用进度</span>
      </div>
      <div class="validity-panel" :class="validityTone">
        <div class="validity-meta">
          <span><span class="preview-label">生效</span>{{ formatDate(cert.notBefore, true) }}</span>
          <span><span class="preview-label">到期</span>{{ formatDate(cert.notAfter, true) }}</span>
        </div>
        <div class="validity-track" role="img" :aria-label="validityCaption">
          <div class="validity-fill" :style="{ width: `${validity.used}%` }" />
          <div class="validity-marker" :style="{ left: `${validity.used}%` }" />
        </div>
        <div class="validity-caption">
          <span>{{ validityCaption }}</span>
          <span class="tabular">{{ days < 0 ? `已过期 ${Math.abs(days)} 天` : `剩余 ${days} 天` }}</span>
        </div>
      </div>
    </section>

    <section class="detail-section">
      <div class="detail-section-head"><h3>身份与签发</h3></div>
      <dl class="kv-grid">
        <div class="kv-item is-span-2">
          <dt>Subject</dt>
          <dd class="mono">{{ cert.subject }}</dd>
        </div>
        <div class="kv-item is-span-2">
          <dt>Issuer</dt>
          <dd class="mono">{{ cert.issuer }}</dd>
        </div>
        <div class="kv-item">
          <dt>Serial Number</dt>
          <dd class="mono kv-with-copy">
            <span>{{ cert.serial }}</span>
            <button type="button" class="icon-btn kv-copy" title="复制序列号" aria-label="复制序列号" @click="copyValue(cert.serial, '序列号')">
              <Copy :size="12" :stroke-width="1.8" />
            </button>
          </dd>
        </div>
        <div class="kv-item">
          <dt>Signature Algorithm</dt>
          <dd>{{ cert.signatureAlgorithm }}</dd>
        </div>
        <div class="kv-item">
          <dt>Public Key Algorithm</dt>
          <dd>{{ cert.publicKeyAlgorithm }}<span class="kv-sub">{{ formatKeyAlgorithm(cert.keyAlgorithm, cert.keySize) }} · {{ keyLengthLabel }}</span></dd>
        </div>
        <div class="kv-item">
          <dt>SHA-256 Fingerprint</dt>
          <dd class="mono kv-fingerprint">
            <span>{{ cert.fingerprintSha256 }}</span>
            <button type="button" class="icon-btn kv-copy" title="复制 SHA-256 指纹" aria-label="复制 SHA-256 指纹" @click="copyValue(cert.fingerprintSha256, 'SHA-256 指纹')">
              <Copy :size="12" :stroke-width="1.8" />
            </button>
          </dd>
        </div>
        <div class="kv-item is-span-2">
          <dt>Not Before / Not After</dt>
          <dd class="kv-two-values">
            <span>{{ formatDate(cert.notBefore, true) }}</span>
            <span class="kv-arrow">→</span>
            <span>{{ formatDate(cert.notAfter, true) }}</span>
          </dd>
        </div>
      </dl>
    </section>

    <section class="detail-section">
      <div class="detail-section-head">
        <h3>扩展与约束</h3>
        <span class="detail-section-hint">用于限定证书的主体、用途与签发路径</span>
      </div>
      <dl class="kv-grid">
        <div class="kv-item is-span-2">
          <dt>Subject Alternative Name（SAN）</dt>
          <dd>
            <div v-if="cert.san.length > 0" class="token-list">
              <span v-for="name in cert.san" :key="name" class="token mono">{{ name }}</span>
            </div>
            <span v-else class="muted">未配置 SAN</span>
          </dd>
        </div>
        <div class="kv-item">
          <dt>Basic Constraints</dt>
          <dd>
            <span class="mono">{{ basicConstraintsText }}</span>
            <span class="tag" :class="{ 'is-warning': cert.basicConstraints.critical }">{{ cert.basicConstraints.critical ? '关键扩展' : '非关键' }}</span>
          </dd>
        </div>
        <div class="kv-item">
          <dt>Key Usage</dt>
          <dd>
            <div v-if="cert.keyUsage.length > 0" class="token-list">
              <span v-for="usage in cert.keyUsage" :key="usage" class="token" :title="usage">{{ formatKeyUsageList([usage]) }}</span>
            </div>
            <span v-else class="muted">无</span>
          </dd>
        </div>
        <div class="kv-item is-span-2">
          <dt>Extended Key Usage（EKU）</dt>
          <dd>
            <div v-if="cert.eku.length > 0" class="token-list">
              <span v-for="usage in cert.eku" :key="usage" class="token" :title="usage">{{ formatEkuList([usage]) }}</span>
            </div>
            <span v-else class="muted">无</span>
          </dd>
        </div>
      </dl>
    </section>

    <div class="detail-footnote">
      <template v-if="backend.isRemote">
        以上字段来自 UCM 返回的真实证书详情与 X.509 编码；指纹、序列号与扩展由 UCM 签发并由服务端解析。
      </template>
      <template v-else>
        以上字段来自本地模拟证书数据；SHA-256 指纹与序列号为演示值，并非真实 X.509 解析结果。
      </template>
    </div>
  </div>
</template>
