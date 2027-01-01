<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { CircleCheck, CircleX, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { useBackendStore } from '@/stores/backend'
import { verifyCertificate, formatDateTime, getChainCertificates } from '@/lib/pki'
import type { VerificationResult } from '@/types'

const props = defineProps<{ certId: string }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const backend = useBackendStore()

const cert = computed(() => pki.data.certificates.find((item) => item.id === props.certId) ?? null)
const chain = computed(() => (cert.value ? getChainCertificates(cert.value, pki.data.certificates) : []))
const result = ref<VerificationResult | null>(null)
const checking = ref(false)
const error = ref('')
let timer: number | null = null
let runId = 0

const bannerTone = computed(() => {
  if (error.value) return 'danger'
  if (result.value?.overall === 'pass') return 'success'
  if (result.value?.overall === 'warn') return 'warning'
  if (result.value?.overall === 'fail') return 'danger'
  return 'accent'
})
const bannerTitle = computed(() => {
  if (error.value) return '验证请求失败'
  if (result.value?.overall === 'pass') return '验证通过'
  if (result.value?.overall === 'warn') return '验证通过，但存在需要注意的问题'
  if (result.value?.overall === 'fail') return '验证未通过'
  return '正在验证…'
})
const bannerIcon = computed(() => {
  if (error.value) return TriangleAlert
  if (result.value?.overall === 'pass') return CircleCheck
  if (result.value?.overall === 'warn') return TriangleAlert
  if (result.value?.overall === 'fail') return CircleX
  return RefreshCw
})

function run(log = true): void {
  const current = cert.value
  if (!current) return
  checking.value = true
  error.value = ''
  result.value = null
  runId += 1
  const stamp = runId
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (stamp !== runId) return
    const currentCert = pki.data.certificates.find((item) => item.id === props.certId)
    if (!currentCert) {
      checking.value = false
      return
    }
    if (backend.isRemote) {
      void (async () => {
        try {
          const verification = await backend.verifyCertificate(currentCert.id)
          if (stamp !== runId) return
          result.value = verification
        } catch (err) {
          if (stamp !== runId) return
          error.value = err instanceof Error ? err.message : 'UCM 证书验证失败，请检查后端连接。'
        } finally {
          if (stamp === runId) checking.value = false
        }
      })()
      return
    }
    const verification = verifyCertificate(currentCert, pki.data.certificates, pki.data.cas)
    result.value = verification
    checking.value = false
    if (log) {
      pki.logAudit({
        category: 'certificate',
        action: '证书链验证',
        target: currentCert.name,
        targetId: currentCert.id,
        source: '手动操作',
        result: verification.overall === 'pass' ? 'success' : verification.overall === 'warn' ? 'warning' : 'failure',
        detail: `验证${
          verification.overall === 'pass' ? '通过' : verification.overall === 'warn' ? '通过但存在警告' : '未通过'
        }：${verification.checks
          .map(
            (check) =>
              `${check.label.replace('检查', '')}=${check.status === 'pass' ? '通过' : check.status === 'warn' ? '警告' : '失败'}`,
          )
          .join('，')}。`,
      })
    }
  }, 280)
}

onMounted(() => run(true))

onBeforeUnmount(() => {
  runId += 1
  if (timer !== null) window.clearTimeout(timer)
})

function checkIcon(status: 'pass' | 'warn' | 'fail') {
  if (status === 'pass') return CircleCheck
  if (status === 'warn') return TriangleAlert
  return CircleX
}

function checkLabel(status: 'pass' | 'warn' | 'fail'): string {
  if (status === 'pass') return '通过'
  if (status === 'warn') return '警告'
  return '失败'
}
</script>

<template>
  <Modal
    title="证书链验证"
    :subtitle="cert ? cert.name : '未找到证书'"
    :icon="ShieldCheck"
    :width="660"
    @close="emit('close')"
  >
    <template v-if="cert">
      <div class="verify-banner" :class="`tone-${bannerTone}`">
        <span class="verify-banner-icon" :class="{ 'is-spinning': checking }">
          <component :is="bannerIcon" :size="22" :stroke-width="1.8" />
        </span>
        <div class="verify-banner-body">
          <div class="verify-banner-title">{{ checking ? '正在验证…' : bannerTitle }}</div>
          <div class="verify-banner-sub">
            <template v-if="result">
              验证时间 {{ formatDateTime(result.checkedAt) }} · 链长度 {{ chain.length }} 级 · 信任锚
              {{ chain[0]?.name ?? '—' }}
            </template>
            <template v-else>{{ backend.isRemote ? '正在通过 UCM 与 OpenSSL 检查有效期、签名、信任锚与吊销状态…' : '正在本地模拟检查有效期、签名、信任锚与吊销状态…' }}</template>
          </div>
        </div>
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <div v-if="result" class="verify-checks">
        <div
          v-for="check in result.checks"
          :key="check.id"
          class="verify-check"
          :class="`tone-${check.status === 'pass' ? 'success' : check.status === 'warn' ? 'warning' : 'danger'}`"
        >
          <span class="verify-check-icon">
            <component :is="checkIcon(check.status)" :size="17" :stroke-width="1.8" />
          </span>
          <div class="verify-check-body">
            <div class="verify-check-head">
              <span class="verify-check-label">{{ check.label }}</span>
              <span class="verify-check-status">{{ checkLabel(check.status) }}</span>
            </div>
            <p class="verify-check-detail">{{ check.detail }}</p>
          </div>
        </div>
      </div>

      <div class="verify-chain-line">
        <span class="preview-label">验证路径</span>
        <div class="verify-chain-items">
          <template v-for="(item, index) in chain" :key="item.id">
            <span class="verify-chain-node" :class="{ 'is-current': item.id === cert.id }">{{ item.name }}</span>
            <span v-if="index < chain.length - 1" class="verify-chain-arrow">→</span>
          </template>
        </div>
      </div>

      <div class="notice is-info">
        <ShieldCheck :size="14" :stroke-width="1.8" />
        <p v-if="backend.isRemote">
          验证由服务端完成：OpenSSL 对 UCM 返回的证书链执行签名验证，同时读取 UCM 的证书链状态与吊销记录。
          验证不会连接外部 OCSP / CRL 服务，也不会读取私钥。
        </p>
        <p v-else>
          验证为本地模拟：基于当前证书、CRL 与 OCSP 配置推断结果，不执行真实密码学运算，也不会连接外部 OCSP /
          CRL 服务。验证记录会写入审计日志。
        </p>
      </div>
    </template>

    <div v-else class="notice is-danger">
      <TriangleAlert :size="14" :stroke-width="1.8" />
      <p>未找到需要验证的证书，请关闭对话框后重试。</p>
    </div>

    <template #footer>
      <button type="button" class="btn" @click="emit('close')">关闭</button>
      <button type="button" class="btn btn-primary" :disabled="checking || !cert" @click="run(true)">
        <RefreshCw :size="13" :stroke-width="1.8" :class="{ 'is-spinning': checking }" />
        {{ checking ? '验证中…' : '重新验证' }}
      </button>
    </template>
  </Modal>
</template>
