<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FileText, Info, Upload } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import {
  allSystemTrust,
  generateSerial,
  publicKeyAlgorithmFor,
  randomId,
  stampCertificate,
} from '@/lib/certFactory'
import type { Certificate } from '@/types'

const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const mode = ref<'file' | 'paste'>('file')
const pemText = ref('')
const fileName = ref('')
const displayName = ref('')
const dragActive = ref(false)
const error = ref('')
const busy = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

watch(mode, () => {
  error.value = ''
})

const selectedFileName = computed(() => fileName.value || (pemText.value.trim() ? '已粘贴的 PEM 文本' : ''))

function pickFile(): void {
  fileInput.value?.click()
}

async function readFile(file: File): Promise<void> {
  error.value = ''
  if (file.size > 512 * 1024) {
    error.value = '文件超过 512 KB 的原型导入限制，请选择单张 PEM 证书。'
    return
  }
  try {
    const text = await file.text()
    fileName.value = file.name
    pemText.value = text
    if (!displayName.value.trim()) {
      displayName.value = file.name
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim()
    }
  } catch {
    error.value = '无法读取文件，请确认文件是 UTF-8 编码的 PEM 文本。'
  }
}

function onFileChange(event: Event): void {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) void readFile(file)
  ;(event.target as HTMLInputElement).value = ''
}

function onDrop(event: DragEvent): void {
  dragActive.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) void readFile(file)
}

function extractCertificatePem(text: string): void {
  const match = text.match(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/)
  if (!match) {
    throw new Error('未检测到 PEM 证书块。请确认内容包含 -----BEGIN CERTIFICATE----- 与 -----END CERTIFICATE-----。')
  }
  const body = (match[1] ?? '').replace(/\s+/g, '')
  if (body.length < 64 || !/^[A-Za-z0-9+/=]+$/.test(body)) {
    throw new Error('证书 Base64 内容无效或过短，无法作为 PEM 证书读取。')
  }
}

function submit(): void {
  if (busy.value) return
  error.value = ''
  if (backend.isRemote) {
    error.value = 'UCM 模式不支持在本工作台导入证书。请在 UCM 控制台导入后重新同步。'
    return
  }
  busy.value = true
  try {
    const text = pemText.value.trim()
    if (!text) {
      throw new Error(mode.value === 'file' ? '请选择 PEM 文件，或切换到“粘贴 PEM”。' : '请粘贴 PEM 证书文本。')
    }
    extractCertificatePem(text)
    const fallbackName = fileName.value.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
    const name = (displayName.value.trim() || fallbackName || '导入的证书').slice(0, 80)
    const id = randomId('cert')
    const now = new Date()
    const nowIso = now.toISOString()
    const notBefore = new Date(now.getTime() - 86_400_000).toISOString()
    const notAfter = new Date(now.getTime() + 365 * 86_400_000).toISOString()
    const cert: Certificate = stampCertificate({
      id,
      name,
      type: '导入证书',
      certKind: 'leaf',
      subject: `CN=${name}, O=外部来源`,
      subjectCN: name,
      issuer: 'CN=未解析的签发者',
      serial: generateSerial(),
      notBefore,
      notAfter,
      trustBase: 'unknown',
      trust: 'unknown',
      keychain: '登录',
      keyAlgorithm: 'RSA',
      keySize: 2048,
      signatureAlgorithm: 'SHA256-RSA',
      publicKeyAlgorithm: publicKeyAlgorithmFor('RSA'),
      privateKey: 'missing',
      san: [],
      basicConstraints: { ca: false, critical: true },
      keyUsage: ['digitalSignature'],
      eku: [],
      trustSettings: allSystemTrust(),
      trustSource: '系统策略',
      trustHistory: [
        {
          id: randomId('th'),
          at: nowIso,
          actor: '本地管理员',
          action: '导入证书',
          summary: '通过原型导入器添加；未验证签名与信任链，且未关联私钥。',
          source: '系统策略',
        },
      ],
      chainIds: [id],
      createdAt: nowIso,
      imported: true,
    })
    const source =
      mode.value === 'file' && fileName.value
        ? `文件“${fileName.value}”`
        : '粘贴的 PEM 文本'
    pki.importCertificate(cert, source)
    ui.closeDialog()
    ui.selectSidebar('all')
    ui.setSelectedCertIds([id])
    ui.setAnchorId(id)
    ui.notify({
      tone: 'success',
      title: '证书已导入',
      detail: '已添加至“登录”钥匙串（模拟）。私钥状态为缺失，信任状态为尚未评估。',
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '导入失败，请检查 PEM 内容后重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Modal
    title="导入证书"
    :subtitle="backend.isRemote ? 'UCM 模式下请在 UCM 控制台导入证书后重新同步。' : '读取 PEM 格式并加入“登录”钥匙串；不会验证真实签名或私钥。'"
    :icon="Upload"
    :width="600"
    @close="emit('close')"
  >
    <div v-if="backend.isRemote" class="notice is-warning">
      <Info :size="14" :stroke-width="1.8" />
      <div>
        <div class="notice-title">导入在 UCM 模式不可用</div>
        <p>
          为避免把仅存在于浏览器的模拟元数据混入 UCM 数据，本工作台在连接 UCM 时禁用导入。请在 UCM 控制台导入或签发证书，
          然后回到“后端连接”同步。UCM 中的真实证书不会包含模拟私钥或缺省信任标记。
        </p>
      </div>
    </div>

    <div v-if="!backend.isRemote" class="mode-switch">
      <div class="segmented" role="group" aria-label="导入方式">
        <button type="button" :class="{ 'is-active': mode === 'file' }" @click="mode = 'file'">文件导入</button>
        <button type="button" :class="{ 'is-active': mode === 'paste' }" @click="mode = 'paste'">粘贴 PEM</button>
      </div>
    </div>

    <template v-if="!backend.isRemote && mode === 'file'">
      <input
        ref="fileInput"
        class="sr-only"
        type="file"
        accept=".pem,.crt,.cer,.txt"
        @change="onFileChange"
      />
      <div
        class="dropzone"
        :class="{ 'is-dragging': dragActive, 'is-selected': selectedFileName }"
        role="button"
        tabindex="0"
        @click="pickFile"
        @keydown.enter.prevent="pickFile"
        @keydown.space.prevent="pickFile"
        @dragover.prevent="dragActive = true"
        @dragleave.prevent="dragActive = false"
        @drop.prevent="onDrop"
      >
        <div class="dropzone-icon">
          <Upload :size="18" :stroke-width="1.6" />
        </div>
        <div class="dropzone-title">{{ selectedFileName || '将 PEM 文件拖到此区域，或单击选择文件' }}</div>
        <div class="dropzone-hint">支持 .pem、.crt、.cer、.txt，单个文件不超过 512 KB</div>
        <button type="button" class="btn btn-sm" @click.stop="pickFile">
          <FileText :size="13" :stroke-width="1.8" />选择文件…
        </button>
      </div>
    </template>

    <template v-else-if="!backend.isRemote">
      <label class="field">
        <span class="field-label">PEM 证书文本</span>
        <textarea
          v-model="pemText"
          class="textarea mono"
          rows="8"
          spellcheck="false"
          placeholder="-----BEGIN CERTIFICATE-----\nMIIB…\n-----END CERTIFICATE-----"
        />
        <span class="field-hint">仅支持单张 PEM 证书。原型不会读取或要求任何私钥。</span>
      </label>
    </template>

    <div v-if="!backend.isRemote" class="form-section">
      <label class="field">
        <span class="field-label">显示名称<span class="field-optional">可选</span></span>
        <input
          v-model="displayName"
          class="input"
          type="text"
          maxlength="80"
          placeholder="默认使用文件名或“导入的证书”"
        />
      </label>
    </div>

    <div v-if="!backend.isRemote" class="notice is-info">
      <Info :size="14" :stroke-width="1.8" />
      <div>
        <div class="notice-title">原型导入器</div>
        <p>
          仅校验 PEM 外形并生成模拟元数据，不会校验证书签名、有效期或信任链。导入后的证书默认
          <strong>不受信任</strong>且<strong>缺少私钥</strong>，可用于演示重签与信任配置。
        </p>
      </div>
    </div>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <template #footer>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">取消</button>
      <button type="button" class="btn btn-primary" :disabled="busy || !pemText.trim() || backend.isRemote" @click="submit">
        <Upload :size="13" :stroke-width="1.8" />{{ backend.isRemote ? 'UCM 模式不可用' : busy ? '正在导入…' : '导入证书' }}
      </button>
    </template>
  </Modal>
</template>
