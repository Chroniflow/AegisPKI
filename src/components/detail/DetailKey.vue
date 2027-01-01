<script setup lang="ts">
import { computed } from 'vue'
import { Copy, Info, KeyRound, LockKeyhole, TriangleAlert } from 'lucide-vue-next'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { copyText } from '@/lib/download'
import { formatEkuList, formatKeyAlgorithm } from '@/lib/certFactory'
import { KEY_STATUS_META, PRIVATE_KEY_STATE_META, formatDate } from '@/lib/pki'
import type { Certificate } from '@/types'

const props = defineProps<{ cert: Certificate }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const key = computed(
  () =>
    pki.data.keys.find((item) => item.id === props.cert.keyId) ??
    pki.data.keys.find((item) => item.certId === props.cert.id),
)
const privateMeta = computed(() => PRIVATE_KEY_STATE_META[props.cert.privateKey])
const keyStatusMeta = computed(() => (key.value ? KEY_STATUS_META[key.value.status] : null))

const keyLengthLabel = computed(() => {
  if (!key.value) return '—'
  if (key.value.algorithm === 'RSA') return `${key.value.keySize} 位`
  if (key.value.algorithm === 'ECDSA') return `P-${key.value.keySize} · ${key.value.keySize} 位`
  if (key.value.algorithm === 'Ed25519') return '256 位（Ed25519）'
  if (key.value.algorithm === 'Ed448') return '456 位（Ed448）'
  if (key.value.algorithm === 'ML-DSA') return `ML-DSA-${key.value.keySize}`
  return key.value.keySize > 0 ? `${key.value.keySize} 位` : '—'
})

const storageLabel = computed(() => {
  if (key.value) return key.value.storage
  if (backend.isRemote) return props.cert.privateKey === 'missing' ? 'UCM 中未找到' : 'UCM 服务器密钥库'
  if (props.cert.privateKey === 'external') return '外部 CA（不在本机）'
  if (props.cert.privateKey === 'missing') return '未找到'
  return props.cert.keychain === '系统根证书' ? '系统根证书存储' : `${props.cert.keychain}钥匙串`
})

const protectionLabel = computed(() => {
  if (key.value) return key.value.protection
  if (backend.isRemote) return props.cert.privateKey === 'missing' ? '不适用 · 密钥缺失' : '由 UCM 管理'
  if (props.cert.privateKey === 'external') return '不适用 · 由外部 CA 管理'
  if (props.cert.privateKey === 'missing') return '不适用 · 密钥缺失'
  return '未记录'
})

const usageLabel = computed(() => {
  if (key.value) return key.value.usage
  if (props.cert.eku.length > 0) return `由 EKU 决定：${formatEkuList(props.cert.eku)}`
  return props.cert.certKind === 'leaf' ? '证书密钥' : 'CA 签名密钥'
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

function openKey(): void {
  if (key.value) ui.openKey(key.value.id)
}
</script>

<template>
  <div class="detail-tab">
    <div class="key-security-banner">
      <span class="key-security-icon"><LockKeyhole :size="17" :stroke-width="1.8" /></span>
      <div>
        <strong>私钥材料保持不可见</strong>
        <p v-if="backend.isRemote">
          UCM 模式下的详情页只展示从 UCM 同步的公钥、算法与保护状态。私钥由 UCM 生成并保管，本工作台与浏览器不会读取、显示或导出私钥。
        </p>
        <p v-else>Aegis PKI 的普通详情页只展示公钥、算法与保护状态。私钥不会在此显示或导出；原型也不会生成、保存真实私钥。</p>
      </div>
    </div>

    <div v-if="cert.privateKey === 'missing'" class="notice is-warning detail-notice">
      <TriangleAlert :size="14" :stroke-width="1.8" />
      <p v-if="backend.isRemote">
        UCM 中该证书没有关联的托管私钥，因此本工作台只能展示证书公开信息。若需要由 UCM 生成并保管新密钥，请在“签发新证书”中重新签发。
      </p>
      <p v-else>当前证书缺少关联私钥，无法用于 TLS 握手或代码签名。可在“续期 / 重新签发”中生成新的模拟密钥并重新签发。</p>
    </div>
    <div v-else-if="key && key.status === 'locked'" class="notice is-warning detail-notice">
      <TriangleAlert :size="14" :stroke-width="1.8" />
      <p>关联私钥当前已锁定。依赖该密钥的签名与握手会被阻止；可在密钥库中解锁。</p>
    </div>
    <div v-else-if="cert.privateKey === 'external'" class="notice is-info detail-notice">
      <Info :size="14" :stroke-width="1.8" />
      <p>该证书由外部 CA 签发或属于公共信任锚，其私钥不在本机，本工作台只展示证书公钥与签发信息。</p>
    </div>

    <section class="detail-section">
      <div class="detail-section-head">
        <h3>密钥信息</h3>
        <button v-if="key" type="button" class="btn btn-sm" @click="openKey">
          <KeyRound :size="13" :stroke-width="1.8" />在密钥库中查看
        </button>
      </div>
      <dl class="kv-grid">
        <div class="kv-item">
          <dt>公钥算法</dt>
          <dd>
            {{ formatKeyAlgorithm(cert.keyAlgorithm, cert.keySize) }}
            <span class="kv-sub">{{ cert.publicKeyAlgorithm }}</span>
          </dd>
        </div>
        <div class="kv-item">
          <dt>密钥长度</dt>
          <dd>{{ keyLengthLabel }}</dd>
        </div>
        <div class="kv-item">
          <dt>密钥用途</dt>
          <dd>{{ usageLabel }}</dd>
        </div>
        <div class="kv-item">
          <dt>私钥关联状态</dt>
          <dd>
            <span class="status-pill" :class="`tone-${privateMeta.tone}`"><span class="status-dot" />{{ privateMeta.label }}</span>
            <span v-if="keyStatusMeta" class="kv-sub">密钥记录状态：{{ keyStatusMeta.label }}</span>
          </dd>
        </div>
        <div class="kv-item">
          <dt>密钥存储位置</dt>
          <dd>{{ storageLabel }}</dd>
        </div>
        <div class="kv-item">
          <dt>密钥保护方式</dt>
          <dd>{{ protectionLabel }}</dd>
        </div>
        <div class="kv-item">
          <dt>密钥版本</dt>
          <dd>
            <template v-if="key">
              v{{ key.version }}
              <span v-if="key.rotatedAt" class="kv-sub">上次轮换 {{ formatDate(key.rotatedAt, true) }}</span>
            </template>
            <span v-else class="muted">未关联密钥记录</span>
          </dd>
        </div>
        <div class="kv-item">
          <dt>最近使用</dt>
          <dd>{{ key?.lastUsedAt ? formatDate(key.lastUsedAt, true) : '—' }}</dd>
        </div>
        <div v-if="key" class="kv-item is-span-2">
          <dt>公钥指纹（SHA-256）</dt>
          <dd class="mono kv-fingerprint">
            <span>{{ key.fingerprintSha256 }}</span>
            <button type="button" class="icon-btn kv-copy" title="复制公钥指纹" aria-label="复制公钥指纹" @click="copyValue(key.fingerprintSha256, '公钥指纹')">
              <Copy :size="12" :stroke-width="1.8" />
            </button>
          </dd>
        </div>
      </dl>
    </section>

    <section class="detail-section">
      <div class="detail-section-head">
        <h3>{{ backend.isRemote ? '公钥（来自证书）' : '公钥（模拟）' }}</h3>
        <button v-if="key" type="button" class="btn btn-sm" :disabled="!key.publicKeyPem" :title="!key.publicKeyPem ? '服务端未提供公钥 PEM（可能缺少 OpenSSL）' : undefined" @click="copyValue(key.publicKeyPem, backend.isRemote ? '公钥' : '模拟公钥')">
          <Copy :size="13" :stroke-width="1.8" />复制公钥
        </button>
      </div>
      <template v-if="key">
        <pre class="code-block key-pem">{{ key.publicKeyPem || (backend.isRemote ? '服务端未提供公钥 PEM（可能缺少 OpenSSL）。' : '') }}</pre>
        <p v-if="backend.isRemote" class="detail-footnote">
          公钥由服务端从 UCM 的真实证书中提取，仅用于展示与核验，不包含任何私钥材料；本工作台不提供签名操作，实际签名由 UCM 完成。
        </p>
        <p v-else class="detail-footnote">
          公钥为原型模拟生成的 PEM 文本，仅用于展示密钥元数据与复制流程，不用于真实加密或验签。此处<strong>不包含任何私钥材料</strong>。
        </p>
      </template>
      <div v-else class="key-empty-public">
        <KeyRound :size="18" :stroke-width="1.6" />
        <div>
          <strong>{{ cert.privateKey === 'external' ? '公钥由外部 CA 管理' : '没有可展示的公钥' }}</strong>
          <p>{{ backend.isRemote ? 'UCM 中没有该证书的公钥或托管密钥记录。' : '该证书没有关联的本地模拟密钥记录。' }}</p>
        </div>
      </div>
    </section>
  </div>
</template>
