<script setup lang="ts">
import { computed } from 'vue'
import { Info, Moon, RotateCcw, Settings, Sun } from 'lucide-vue-next'
import Modal from '@/components/ui/AppModal.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'

const emit = defineEmits<{ close: [] }>()
const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()

const counts = computed(() => ({
  certificates: pki.data.certificates.length,
  cas: pki.data.cas.length,
  templates: pki.data.templates.length,
  keys: pki.data.keys.length,
  policies: pki.data.policies.length,
  audit: pki.data.audit.length,
}))

function resetDemo(): void {
  if (backend.isRemote) {
    ui.notify({
      tone: 'info',
      title: 'UCM 模式下不重置演示数据',
      detail: '当前使用 UCM 数据；请先在“后端连接”中返回本地演示，再重置演示环境。',
    })
    return
  }
  const summary = `${counts.value.certificates} 张证书 · ${counts.value.cas} 个 CA · ${counts.value.templates} 个模板 · ${counts.value.keys} 条密钥记录 · ${counts.value.policies} 条策略 · ${counts.value.audit} 条审计`
  ui.closeDialog()
  ui.requestConfirm({
    title: '重置演示数据',
    message:
      '将清除此浏览器中保存的证书、CA、密钥、模板、审计与续期策略，并恢复到初始模拟环境。此操作不可撤销。',
    details: [
      { label: '将重置', value: summary },
      { label: '不会改变', value: '主题、表格密度、列的显示状态等界面偏好' },
      { label: '重置之后', value: '回到“所有证书”视图，并使用初始 CA、证书与审计记录' },
    ],
    tone: 'warning',
    confirmLabel: '重置演示数据',
    onConfirm: () => {
      pki.resetDemo()
      ui.selectSidebar('all')
      ui.notify({
        tone: 'success',
        title: '演示数据已重置',
        detail: '证书、CA、密钥、模板、策略与审计日志已恢复为初始模拟环境。',
      })
    },
  })
}
</script>

<template>
  <Modal
    title="偏好设置"
    subtitle="外观与显示选项即时生效，并保存在此浏览器中。"
    :icon="Settings"
    :width="600"
    @close="emit('close')"
  >
    <div class="pref-section">
      <div class="form-section-title">外观主题</div>
      <div class="theme-options">
        <button
          type="button"
          class="theme-option"
          :class="{ 'is-selected': ui.theme === 'light' }"
          @click="ui.setTheme('light')"
        >
          <span class="theme-swatch theme-swatch-light">
            <span class="swatch-sidebar" />
            <span class="swatch-main"><span /><span /><span /></span>
          </span>
          <span class="theme-option-label"><Sun :size="14" :stroke-width="1.8" />浅色</span>
          <span class="theme-option-desc">中性灰界面，适合明亮环境与长时间阅读</span>
        </button>
        <button
          type="button"
          class="theme-option"
          :class="{ 'is-selected': ui.theme === 'dark' }"
          @click="ui.setTheme('dark')"
        >
          <span class="theme-swatch theme-swatch-dark">
            <span class="swatch-sidebar" />
            <span class="swatch-main"><span /><span /><span /></span>
          </span>
          <span class="theme-option-label"><Moon :size="14" :stroke-width="1.8" />深色</span>
          <span class="theme-option-desc">低亮度深灰界面，适合弱光环境</span>
        </button>
      </div>
    </div>

    <div class="pref-section">
      <div class="form-section-title">表格显示密度</div>
      <div class="pref-row">
        <div class="pref-row-text">
          <strong>证书列表行高</strong>
          <span>“紧凑”在相同高度内显示更多证书；“舒适”增加行间距，便于逐行浏览。</span>
        </div>
        <div class="segmented" role="group" aria-label="表格显示密度">
          <button type="button" :class="{ 'is-active': ui.density === 'compact' }" @click="ui.setDensity('compact')">紧凑</button>
          <button type="button" :class="{ 'is-active': ui.density === 'comfortable' }" @click="ui.setDensity('comfortable')">舒适</button>
        </div>
      </div>
    </div>

    <div class="pref-section">
      <div class="form-section-title">{{ backend.isRemote ? 'UCM 后端数据' : '本地模拟数据' }}</div>
      <div v-if="backend.isRemote" class="pref-reset-card">
        <div class="pref-reset-text">
          <strong>由 UCM 管理：{{ backend.label }}</strong>
          <span>
            已同步：{{ counts.certificates }} 张证书（含 CA 证书） · {{ counts.cas }} 个 CA · {{ counts.templates }} 个模板 ·
            {{ counts.keys }} 条密钥元数据 · {{ counts.audit }} 条审计记录
          </span>
          <span>本地演示数据仍保存在此浏览器中；返回本地演示后可继续查看，也可以重置演示环境。</span>
        </div>
        <button type="button" class="btn btn-sm" @click="ui.closeDialog(); ui.navigate('backend')">
          管理后端连接
        </button>
      </div>
      <div v-else class="pref-reset-card">
        <div class="pref-reset-text">
          <strong>重置演示环境</strong>
          <span>
            当前：{{ counts.certificates }} 张证书 · {{ counts.cas }} 个 CA · {{ counts.keys }} 条密钥记录 ·
            {{ counts.audit }} 条审计日志
          </span>
          <span>将恢复到初始种子数据，用于重新演示完整流程。</span>
        </div>
        <button type="button" class="btn btn-danger-outline btn-sm" @click="resetDemo">
          <RotateCcw :size="13" :stroke-width="1.8" />重置演示数据
        </button>
      </div>
    </div>

    <div class="pref-about">
      <div class="pref-about-mark">
        <Settings :size="15" :stroke-width="1.8" />
      </div>
      <div class="pref-about-text">
        <strong>Aegis PKI 0.2.0 · {{ backend.isRemote ? 'UCM 后端模式' : '高保真交互原型' }}</strong>
        <span v-if="backend.isRemote">
          证书、CA、密钥元数据与审计来自 UCM。签发、续期、吊销与 CRL 由 UCM 执行；私钥保留在 UCM 服务端，本工作台不会读取或导出私钥。
        </span>
        <span v-else>
          所有 CA、证书、密钥、信任与审计记录均为本地模拟数据。原型不会生成真实私钥、连接真实 CA / HSM，也不会写入系统信任存储。
        </span>
      </div>
    </div>

    <div class="notice is-info">
      <Info :size="14" :stroke-width="1.8" />
      <p v-if="backend.isRemote">
        UCM 数据来自当前后端；本地演示数据与界面偏好保存在此浏览器中。断开 UCM 后可回到本地演示环境。
      </p>
      <p v-else>所有数据仅保存在当前浏览器的本地存储中；更换浏览器或清除站点数据后会回到初始模拟环境。</p>
    </div>

    <template #footer>
      <button type="button" class="btn" data-autofocus @click="emit('close')">关闭</button>
    </template>
  </Modal>
</template>
