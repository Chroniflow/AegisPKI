<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { Binary, Download, FileText, Info, LockKeyhole, Package, TriangleAlert } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'
import { downloadBlob, fileTimestamp, sanitizeFilename } from '@/lib/download'
import { getChainCertificates } from '@/lib/pki'
import { makeDerPlaceholder, makePkcs7Pem, makePkcs12Bytes } from '@/lib/certFactory'
import type { Certificate } from '@/types'

const props = defineProps<{ certIds: string[] }>()
const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

type ExportFormat = 'pem' | 'der' | 'p7b' | 'p12'

interface FormatOption {
  value: ExportFormat
  label: string
  ext: string
  description: string
  icon: Component
}

const FORMATS: FormatOption[] = [
  {
    value: 'pem',
    label: 'PEM',
    ext: '.pem',
    description: 'Base64 文本，适用于 NGINX、Apache 与大多数 CLI',
    icon: FileText,
  },
  {
    value: 'der',
    label: 'DER',
    ext: '.der',
    description: '二进制编码，适用于 Java KeyStore 与旧系统',
    icon: Binary,
  },
  {
    value: 'p7b',
    label: 'PKCS#7',
    ext: '.p7b',
    description: '证书链打包，不包含私钥',
    icon: Package,
  },
  {
    value: 'p12',
    label: 'PKCS#12',
    ext: '.p12',
    description: '模拟容器，可包含证书链与密钥标记',
    icon: LockKeyhole,
  },
]

const FORMAT_LABELS: Record<ExportFormat, string> = {
  pem: 'PEM',
  der: 'DER',
  p7b: 'PKCS#7',
  p12: 'PKCS#12',
}

const format = ref<ExportFormat>('pem')
const includeChain = ref(true)
const includeKey = ref(false)
const error = ref('')
const busy = ref(false)

const selectedCerts = computed<Certificate[]>(() => {
  const byId = new Map(pki.data.certificates.map((cert) => [cert.id, cert]))
  return props.certIds.map((id) => byId.get(id)).filter((cert): cert is Certificate => Boolean(cert))
})
const single = computed(() => selectedCerts.value.length === 1)
const firstCert = computed(() => selectedCerts.value[0] ?? null)
const chainCerts = computed<Certificate[]>(() => {
  const cert = firstCert.value
  if (!cert) return []
  return getChainCertificates(cert, pki.data.certificates)
})

function isFormatDisabled(value: ExportFormat): boolean {
  if (backend.isRemote && value === 'p12') return true
  if (backend.isRemote && value === 'p7b') return !single.value
  return !single.value && (value === 'der' || value === 'p12')
}

function disabledReason(value: ExportFormat): string {
  if (backend.isRemote && value === 'p12') return 'UCM 模式不可用 · 不在浏览器导出私钥'
  return '批量导出不可用'
}

function firstLines(text: string, lineCount: number): string {
  const lines = text.split('\n')
  const head = lines.slice(0, lineCount).join('\n')
  return lines.length > lineCount ? `${head}\n…` : head
}

function bytesToBlob(bytes: Uint8Array, type: string): Blob {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return new Blob([buffer], { type })
}

interface ExportPayload {
  filename: string
  blob: Blob
  preview: string
}

function buildPayload(value: ExportFormat): ExportPayload {
  const certs = selectedCerts.value
  const cert = firstCert.value
  if (!cert || certs.length === 0) throw new Error('未找到可导出的证书。')
  if (isFormatDisabled(value)) throw new Error('批量导出仅支持 PEM 与 PKCS#7 打包。')
  const stamp = fileTimestamp()
  const basename = single.value ? sanitizeFilename(cert.name) : `aegis-certificates-${stamp}`
  if (backend.isRemote) {
    if (value === 'pem') {
      const text = certs.map((item) => item.pem).join('\n')
      return {
        filename: `${basename}.pem`,
        blob: new Blob([text], { type: 'application/x-pem-file' }),
        preview: firstLines(text, 9),
      }
    }
    if (value === 'der') {
      return {
        filename: `${basename}.der`,
        blob: new Blob([], { type: 'application/pkix-cert' }),
        preview: `真实 DER 编码将在点击导出时由 UCM 生成并下载。\nsubject=${cert.subject}\nserial=${cert.serial}`,
      }
    }
    if (value === 'p7b') {
      return {
        filename: `${basename}.p7b`,
        blob: new Blob([], { type: 'application/x-pkcs7-certificates' }),
        preview: `PKCS#7 证书包将在点击导出时由 UCM 生成并下载。\n${includeChain.value ? '包含证书链（叶证书、中间 CA 与根 CA，以 UCM 实际打包为准）。' : '仅包含所选证书。'}`,
      }
    }
    throw new Error('UCM 模式不支持导出 PKCS#12（包含私钥）。')
  }
  switch (value) {
    case 'pem': {
      const text = certs.map((item) => item.pem).join('\n')
      return {
        filename: single.value ? `${basename}.pem` : `${basename}.pem`,
        blob: new Blob([text], { type: 'application/x-pem-file' }),
        preview: firstLines(text, 9),
      }
    }
    case 'der': {
      const bytes = makeDerPlaceholder(cert)
      return {
        filename: `${basename}.der`,
        blob: bytesToBlob(bytes, 'application/pkix-cert'),
        preview: `AEGIS-PKI-SIMULATED-DER\nsubject=${cert.subject}\nserial=${cert.serial}\n\n（${bytes.length} 字节 · 非真实 DER 编码）`,
      }
    }
    case 'p7b': {
      const list = single.value ? (includeChain.value ? chainCerts.value : [cert]) : certs
      const text = makePkcs7Pem(list, true)
      return {
        filename: `${basename}.p7b`,
        blob: new Blob([text], { type: 'application/x-pkcs7-certificates' }),
        preview: firstLines(text, 8),
      }
    }
    case 'p12': {
      const bytes = makePkcs12Bytes(cert, includeChain.value, includeKey.value)
      return {
        filename: `${basename}.p12`,
        blob: bytesToBlob(bytes, 'application/x-pkcs12'),
        preview: `AEGIS-PKI-SIMULATED-PKCS12\n此文件是原型占位容器，不包含真实私钥材料。\nsubject=${cert.subject}\nserial=${cert.serial}\nincludeChain=${includeChain.value ? 'yes' : 'no'}\nincludeKeyMarker=${includeKey.value ? 'simulated-flag' : 'no'}\n\n（${bytes.length} 字节）`,
      }
    }
  }
}

const payload = computed<ExportPayload | null>(() => {
  try {
    return buildPayload(format.value)
  } catch {
    return null
  }
})

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  if (backend.isRemote) {
    busy.value = true
    try {
      const cert = firstCert.value
      if (!cert) throw new Error('未找到可导出的证书。')
      let filename = ''
      let blob: Blob
      if (format.value === 'pem') {
        if (single.value) {
          const exported = await backend.downloadExport(cert.id, 'pem', false)
          filename = exported.filename
          blob = exported.blob
        } else {
          blob = await backend.exportPemBundle(selectedCerts.value.map((item) => item.id))
          filename = `aegis-certificates-${fileTimestamp()}.pem`
        }
      } else if (format.value === 'der') {
        const exported = await backend.downloadExport(cert.id, 'der', false)
        filename = exported.filename
        blob = exported.blob
      } else if (format.value === 'p7b') {
        const exported = await backend.downloadExport(cert.id, 'p7b', includeChain.value)
        filename = exported.filename
        blob = exported.blob
      } else {
        throw new Error('UCM 模式不支持导出 PKCS#12（包含私钥）；请改用 PEM、DER 或 PKCS#7。')
      }
      downloadBlob(filename, blob)
      ui.notify({
        tone: 'success',
        title: '已从 UCM 导出证书',
        detail: `${filename} · ${FORMAT_LABELS[format.value]}（仅证书与公开链，不含私钥）。`,
      })
      emit('close')
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'UCM 导出失败，请重试。'
    } finally {
      busy.value = false
    }
    return
  }
  try {
    const built = buildPayload(format.value)
    downloadBlob(built.filename, built.blob)
    const certs = selectedCerts.value
    const cert = firstCert.value
    const isP12 = format.value === 'p12'
    pki.logAudit({
      category: 'certificate',
      action: '导出证书',
      target: certs.length === 1 && cert ? cert.name : `${certs.length} 张证书`,
      source: '手动操作',
      result: 'success',
      detail: `导出格式：${FORMAT_LABELS[format.value]}；文件名：${built.filename}。${
        isP12
          ? `PKCS#12 为模拟占位容器，${includeKey.value ? '写入“包含私钥”标记，但不包含真实私钥' : '未包含私钥'}。`
          : format.value === 'der'
            ? 'DER 为模拟占位内容。'
            : ''
      }`,
    })
    ui.notify({
      tone: 'success',
      title: '已导出证书',
      detail: `${built.filename} · ${FORMAT_LABELS[format.value]}`,
    })
    emit('close')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '导出失败，请重试。'
  }
}
</script>

<template>
  <Modal
    title="导出证书"
    :subtitle="single && firstCert ? firstCert.name : `已选择 ${selectedCerts.length} 张证书 · 批量导出支持 PEM / PKCS#7 打包`"
    :icon="Download"
    :width="620"
    @close="emit('close')"
  >
    <div class="form-section">
      <div class="form-section-title">导出格式</div>
      <div class="format-grid" role="radiogroup" aria-label="导出格式">
        <label
          v-for="option in FORMATS"
          :key="option.value"
          class="format-option"
          :class="{ 'is-selected': format === option.value, 'is-disabled': isFormatDisabled(option.value) }"
        >
          <input
            v-model="format"
            type="radio"
            name="export-format"
            :value="option.value"
            :disabled="isFormatDisabled(option.value)"
          />
          <span class="format-icon"><component :is="option.icon" :size="16" :stroke-width="1.7" /></span>
          <span class="format-body">
            <span class="format-head">
              <span class="format-name">{{ option.label }}</span>
              <span class="format-ext">{{ option.ext }}</span>
            </span>
            <span class="format-desc">
              {{ isFormatDisabled(option.value) ? disabledReason(option.value) : option.description }}
            </span>
          </span>
        </label>
      </div>
    </div>

    <div v-if="single && (format === 'p7b' || format === 'p12')" class="option-block">
      <label class="check-row">
        <input v-model="includeChain" type="checkbox" />
        <span>
          包含完整证书链
          <span class="check-hint">将一并打包链上的根 CA 与中间 CA（共 {{ chainCerts.length }} 张证书）。</span>
        </span>
      </label>
      <label v-if="format === 'p12'" class="check-row">
        <input v-model="includeKey" type="checkbox" />
        <span>
          包含私钥（仅模拟标记）
          <span class="check-hint">不会生成真实密钥材料，只在占位容器中写入标记以满足导出流程演示。</span>
        </span>
      </label>
    </div>

    <div v-if="!single" class="notice is-info">
      <Info :size="14" :stroke-width="1.8" />
      <div>
        <div class="notice-title">批量导出</div>
        <p>多张证书会合并到一个 PEM 包或 PKCS#7 文件中；DER 与 PKCS#12 仅支持单张证书导出。</p>
      </div>
    </div>

    <div v-if="backend.isRemote" class="notice is-info">
      <Info :size="14" :stroke-width="1.8" />
      <div>
        <div class="notice-title">UCM 导出仅包含公开证书</div>
        <p>
          UCM 模式下可导出 PEM、DER 与 PKCS#7（含证书链）。私钥始终保留在 UCM 服务端，本工作台不会请求或下载私钥；
          如需部署包含私钥的容器，请在 UCM 控制台或受控部署流程中操作。
        </p>
      </div>
    </div>

    <div v-if="format === 'p12'" class="notice is-warning">
      <TriangleAlert :size="14" :stroke-width="1.8" />
      <div>
        <div class="notice-title">{{ backend.isRemote ? 'UCM 模式不支持 PKCS#12 导出' : 'PKCS#12 为模拟占位容器' }}</div>
        <p v-if="backend.isRemote">为保护私钥，本工作台在连接 UCM 时禁用包含私钥的 PKCS#12 导出。</p>
        <p v-else>不会生成真实的 PKCS#12 结构、密码保护或私钥；下载的文件只包含说明文本与模拟元数据。</p>
      </div>
    </div>

    <div class="export-preview">
      <div class="export-preview-head">
        <span class="export-filename mono">{{ payload?.filename ?? '—' }}</span>
        <span class="tag">{{ FORMAT_LABELS[format] }}</span>
        <span class="export-preview-note">{{ backend.isRemote ? 'UCM 导出预览' : '模拟内容预览' }}</span>
      </div>
      <pre class="code-block export-pre">{{ payload?.preview }}</pre>
    </div>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <template #footer>
      <button type="button" class="btn" @click="emit('close')">取消</button>
      <button type="button" class="btn btn-primary" :disabled="!payload || busy" @click="submit">
        <Download :size="13" :stroke-width="1.8" />{{ busy ? '正在导出…' : `导出 ${FORMAT_LABELS[format]}` }}
      </button>
    </template>
  </Modal>
</template>
