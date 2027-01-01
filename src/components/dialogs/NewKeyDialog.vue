<script setup lang="ts">
import { computed, ref } from 'vue'
import { Info, KeyRound } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { formatKeyAlgorithm } from '@/lib/certFactory'
import type { KeyAlgorithm } from '@/types'

const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

interface KeyOption {
  value: string
  algorithm: KeyAlgorithm
  keySize: number
  label: string
}

const KEY_OPTIONS: KeyOption[] = [
  { value: 'ECDSA:256', algorithm: 'ECDSA', keySize: 256, label: 'ECDSA P-256 · 适用于 TLS 与普通签名' },
  { value: 'ECDSA:384', algorithm: 'ECDSA', keySize: 384, label: 'ECDSA P-384 · 更高强度' },
  { value: 'RSA:2048', algorithm: 'RSA', keySize: 2048, label: 'RSA 2048 · 兼容性优先' },
  { value: 'RSA:3072', algorithm: 'RSA', keySize: 3072, label: 'RSA 3072' },
  { value: 'RSA:4096', algorithm: 'RSA', keySize: 4096, label: 'RSA 4096 · 强安全但较慢' },
  { value: 'Ed25519:256', algorithm: 'Ed25519', keySize: 256, label: 'Ed25519 · 现代签名算法' },
]

const STORAGE_OPTIONS = [
  { value: '登录钥匙串', protection: '系统密钥保护（模拟）' },
  { value: '本地钥匙串', protection: '口令加密（模拟）' },
  { value: 'HSM (模拟)', protection: 'PKCS#11 · 需双人授权' },
  { value: '安全隔区（模拟）', protection: '安全隔区（模拟）' },
]

const form = ref({
  name: '',
  usage: 'TLS 客户端认证',
  keySpec: 'ECDSA:256',
  storage: '登录钥匙串',
  protection: '系统密钥保护（模拟）',
})
const busy = ref(false)
const error = ref('')

const selectedKey = computed<KeyOption>(() => KEY_OPTIONS.find((option) => option.value === form.value.keySpec) ?? KEY_OPTIONS[0]!)
const canSubmit = computed(() => Boolean(form.value.name.trim() && form.value.usage.trim()))

function onStorageChange(): void {
  const option = STORAGE_OPTIONS.find((item) => item.value === form.value.storage)
  if (option) form.value.protection = option.protection
}

function submit(): void {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    const key = selectedKey.value
    const record = pki.createKey({
      name: form.value.name,
      algorithm: key.algorithm,
      keySize: key.keySize,
      storage: form.value.storage,
      protection: form.value.protection,
      usage: form.value.usage,
    })
    ui.closeDialog()
    ui.openKey(record.id)
    ui.notify({
      tone: 'success',
      title: '密钥已生成',
      detail: `「${record.name}」已加入密钥库，算法 ${formatKeyAlgorithm(record.algorithm, record.keySize)}，存储位置：${record.storage}。`,
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '生成密钥失败，请检查参数。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal
    title="生成密钥"
    :subtitle="backend.isRemote ? 'UCM 模式下请在 UCM 控制台生成、导入或轮换密钥。' : '仅创建模拟密钥元数据与公钥；不会生成、保存或展示真实私钥。'"
    :icon="KeyRound"
    :width="620"
    :dismissable="!busy"
    @close="emit('close')"
  >
    <template v-if="!backend.isRemote">
    <div class="form-section">
      <div class="form-section-title">密钥信息</div>
      <div class="form-grid">
        <label class="field span-2">
          <span class="field-label">密钥名称</span>
          <input
            v-model="form.name"
            class="input"
            type="text"
            maxlength="80"
            placeholder="例如：发布服务签名密钥"
            data-autofocus
          />
          <span class="field-hint">生成后可单独保存，之后通过关联证书或 CA 使用；不会自动签发证书。</span>
        </label>
        <label class="field span-2">
          <span class="field-label">用途</span>
          <input v-model="form.usage" class="input" type="text" maxlength="80" placeholder="例如：TLS 客户端认证、代码签名" />
        </label>
        <label class="field">
          <span class="field-label">密钥算法</span>
          <select v-model="form.keySpec" class="select">
            <option v-for="option in KEY_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
          <span class="field-hint">生成 {{ formatKeyAlgorithm(selectedKey.algorithm, selectedKey.keySize) }} 模拟密钥。</span>
        </label>
        <label class="field">
          <span class="field-label">存储位置</span>
          <select v-model="form.storage" class="select" @change="onStorageChange">
            <option v-for="option in STORAGE_OPTIONS" :key="option.value" :value="option.value">{{ option.value }}</option>
          </select>
          <span class="field-hint">原型仅记录存储位置元数据，不写入真实钥匙串或设备。</span>
        </label>
        <label class="field span-2">
          <span class="field-label">保护方式</span>
          <input v-model="form.protection" class="input" type="text" maxlength="80" />
          <span class="field-hint">随存储位置自动选择默认保护方式，可手动调整说明文本。</span>
        </label>
      </div>
    </div>

    <div class="issue-preview">
      <div class="issue-preview-main">
        <div class="issue-preview-name">{{ form.name.trim() || '未命名密钥' }}</div>
        <div class="issue-preview-sub">{{ form.usage || '未填写用途' }} · {{ form.storage }}</div>
      </div>
      <div class="issue-preview-tags">
        <span class="tag">{{ formatKeyAlgorithm(selectedKey.algorithm, selectedKey.keySize) }}</span>
        <span class="tag">v1</span>
      </div>
    </div>

    <div class="notice is-info">
      <Info :size="14" :stroke-width="1.8" />
      <p>
        密钥库只展示算法、长度、用途、存储位置与保护方式等元数据，以及模拟生成的公钥。
        <strong>私钥材料在任何页面都不可见、不可导出</strong>。
      </p>
    </div>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </template>

    <div v-else class="notice is-warning">
      <Info :size="14" :stroke-width="1.8" />
      <div>
        <div class="notice-title">UCM 模式不支持本地生成密钥</div>
        <p>
          连接 UCM 时，密钥由 UCM 服务端生成与保管，本工作台只展示同步的元数据。请在 UCM 控制台生成、导入或轮换密钥，
          并通过签发证书在 UCM 中创建新的证书密钥。
        </p>
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">取消</button>
      <button type="button" class="btn btn-primary" :disabled="busy || !canSubmit || backend.isRemote" @click="submit">
        <KeyRound :size="13" :stroke-width="1.8" />{{ backend.isRemote ? 'UCM 模式不可用' : busy ? '正在生成…' : '生成密钥' }}
      </button>
    </template>
  </Modal>
</template>
