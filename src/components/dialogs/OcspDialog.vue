<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { CircleCheck, Clock3, RefreshCw, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { formatDateTime } from '@/lib/pki'
import type { OcspResult } from '@/types'

const props = defineProps<{ certId?: string; caId?: string }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()

const candidates = computed(() => {
  const all = pki.data.certificates
  if (props.caId) {
    const forCA = all.filter((cert) => cert.caId === props.caId)
    if (forCA.length > 0) return forCA
    const ca = pki.data.cas.find((item) => item.id === props.caId)
    return ca ? all.filter((cert) => cert.id === ca.certId) : []
  }
  return [...all].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
})

const selectedId = ref(
  props.certId && candidates.value.some((cert) => cert.id === props.certId)
    ? props.certId
    : (candidates.value[0]?.id ?? ''),
)
const selectedCert = computed(() => pki.data.certificates.find((cert) => cert.id === selectedId.value) ?? null)
const result = ref<OcspResult | null>(null)
const checking = ref(false)
const error = ref('')
let timer: number | null = null
let mounted = true

function run(): void {
  const cert = selectedCert.value
  if (!cert) {
    error.value = '请选择要查询的证书。'
    return
  }
  error.value = ''
  checking.value = true
  result.value = null
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (!mounted) return
    try {
      result.value = pki.runOcspCheck(cert.id)
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'OCSP 查询失败。'
    } finally {
      checking.value = false
    }
  }, 260)
}

function onSelectChange(): void {
  result.value = null
  error.value = ''
}

onMounted(() => {
  if (selectedCert.value) run()
})

onBeforeUnmount(() => {
  mounted = false
  if (timer !== null) window.clearTimeout(timer)
})

const resultTone = computed(() => {
  if (result.value?.status === 'good') return 'success'
  if (result.value?.status === 'revoked') return 'danger'
  return 'warning'
})
const resultIcon = computed(() => {
  if (result.value?.status === 'good') return CircleCheck
  if (result.value?.status === 'revoked') return ShieldAlert
  return Clock3
})
</script>

<template>
  <Modal
    title="OCSP 查询"
    subtitle="选择证书并发送本地模拟 OCSP 状态请求；不会连接外部响应器。"
    :icon="ShieldCheck"
    :width="620"
    @close="emit('close')"
  >
    <template v-if="candidates.length > 0">
      <label class="field">
        <span class="field-label">待查询证书</span>
        <select v-model="selectedId" class="select" :disabled="checking" @change="onSelectChange">
          <option v-for="cert in candidates" :key="cert.id" :value="cert.id">
            {{ cert.name }} · {{ cert.certKind === 'leaf' ? '终端证书' : 'CA 证书' }}
          </option>
        </select>
        <span v-if="selectedCert" class="field-hint">
          序列号 <span class="mono">{{ selectedCert.serial }}</span>
        </span>
      </label>

      <div v-if="checking" class="ocsp-loading">
        <RefreshCw class="is-spinning" :size="16" :stroke-width="1.8" />
        <span>正在生成 OCSP 响应…</span>
      </div>

      <div v-else-if="result" class="ocsp-result">
        <div class="ocsp-status" :class="`tone-${resultTone}`">
          <span class="ocsp-status-icon"><component :is="resultIcon" :size="20" :stroke-width="1.8" /></span>
          <div class="ocsp-status-body">
            <div class="ocsp-status-label">证书状态：{{ result.statusLabel }} <span class="mono">{{ result.status }}</span></div>
            <p class="ocsp-status-detail">{{ result.detail }}</p>
          </div>
          <span class="tag">模拟响应</span>
        </div>

        <dl class="kv-list ocsp-meta">
          <div class="kv-row"><dt>证书</dt><dd>{{ selectedCert?.name ?? '—' }}</dd></div>
          <div class="kv-row"><dt>序列号</dt><dd class="mono">{{ result.serial }}</dd></div>
          <div class="kv-row"><dt>签发 CA</dt><dd>{{ result.caName ?? '—' }}</dd></div>
          <div class="kv-row"><dt>响应器</dt><dd class="mono">{{ result.responder }}</dd></div>
          <div class="kv-row"><dt>产生时间</dt><dd>{{ formatDateTime(result.producedAt) }}</dd></div>
          <div class="kv-row"><dt>本次更新</dt><dd>{{ formatDateTime(result.thisUpdate) }}</dd></div>
          <div class="kv-row"><dt>下次更新</dt><dd>{{ formatDateTime(result.nextUpdate) }}</dd></div>
        </dl>
      </div>

      <div v-if="error" class="form-error" role="alert">{{ error }}</div>

      <div class="notice is-info">
        <ShieldCheck :size="14" :stroke-width="1.8" />
        <p>OCSP 响应为本地模拟：状态由证书的吊销记录与签发 CA 配置推断，查询记录会写入审计日志。</p>
      </div>
    </template>

    <div v-else class="notice is-warning">
      <TriangleAlert :size="14" :stroke-width="1.8" />
      <p>当前 CA 下没有可用于 OCSP 查询的证书。</p>
    </div>

    <template #footer>
      <button type="button" class="btn" @click="emit('close')">关闭</button>
      <button type="button" class="btn btn-primary" :disabled="checking || candidates.length === 0" @click="run">
        <RefreshCw :size="13" :stroke-width="1.8" :class="{ 'is-spinning': checking }" />
        {{ checking ? '查询中…' : result ? '重新查询' : '发送 OCSP 请求' }}
      </button>
    </template>
  </Modal>
</template>
