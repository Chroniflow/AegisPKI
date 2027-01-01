<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RefreshCw, ShieldCheck } from 'lucide-vue-next'
import AppSidebar from '@/components/layout/AppSidebar.vue'
import StatusBar from '@/components/layout/StatusBar.vue'
import CertificatesPage from '@/pages/CertificatesPage.vue'
import CertificateDetailPage from '@/pages/CertificateDetailPage.vue'
import CAManagementPage from '@/pages/CAManagementPage.vue'
import KeysPage from '@/pages/KeysPage.vue'
import AuditPage from '@/pages/AuditPage.vue'
import AutomationPage from '@/pages/AutomationPage.vue'
import BackendPage from '@/pages/BackendPage.vue'
import DialogHost from '@/components/dialogs/DialogHost.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import ToastViewport from '@/components/ui/ToastViewport.vue'
import { usePkiStore } from '@/stores/pki'
import { useUiStore } from '@/stores/ui'
import { useBackendStore } from '@/stores/backend'

const pki = usePkiStore()
const ui = useUiStore()
const backend = useBackendStore()
const booting = ref(backend.mode === 'remote' && !backend.initialized)

const detailCert = computed(() =>
  ui.detailCertId ? (pki.data.certificates.find((cert) => cert.id === ui.detailCertId) ?? null) : null,
)

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function onKeydown(event: KeyboardEvent): void {
  if (booting.value) return
  if (ui.dialog || ui.confirmState) return
  const mod = event.metaKey || event.ctrlKey
  const key = event.key.toLowerCase()
  const editable = isEditable(event.target)

  if (mod && key === 'f') {
    event.preventDefault()
    ui.focusSearch()
    return
  }

  if (mod && key === 'i') {
    if (ui.view === 'certificates' && !ui.detailCertId) {
      event.preventDefault()
      ui.setPreviewEnabled(!ui.previewEnabled)
    }
    return
  }

  if (mod && key === 'n') {
    if (editable) return
    event.preventDefault()
    if (ui.view === 'keys') {
      if (backend.isRemote) {
        ui.notify({
          tone: 'info',
          title: 'UCM 模式请在 UCM 控制台管理密钥',
          detail: '本工作台不会在 UCM 模式下生成或轮换密钥。',
        })
      } else {
        ui.openDialog({ kind: 'new-key' })
      }
    } else if (ui.view === 'automation') {
      if (backend.isRemote) {
        ui.notify({
          tone: 'info',
          title: 'UCM 模式下自动续期由 UCM 管理',
          detail: '请在 UCM 控制台配置 Auto-Renewal；本工作台不会创建本地续期策略。',
        })
      } else {
        ui.openDialog({ kind: 'policy' })
      }
    } else if (ui.view === 'certificates' || ui.view === 'ca') {
      ui.openDialog({ kind: 'issue' })
    }
    return
  }

  if (event.key === 'Escape') {
    if (ui.detailCertId) {
      event.preventDefault()
      ui.closeCertDetail()
    }
    return
  }

  if (editable) return

  if (event.key === '?' || (event.shiftKey && event.key === '/')) {
    event.preventDefault()
    ui.openDialog({ kind: 'shortcuts' })
    return
  }

  if (event.key === '/') {
    event.preventDefault()
    ui.focusSearch()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void backend.initialize().finally(() => {
    booting.value = false
  })
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div v-if="booting" class="boot-screen" role="status" aria-live="polite">
    <div class="boot-mark"><ShieldCheck :size="22" :stroke-width="1.7" /></div>
    <div class="boot-title">Aegis PKI</div>
    <div class="boot-sub"><RefreshCw class="is-spinning" :size="13" :stroke-width="1.8" />正在连接 UCM 后端并同步证书…</div>
  </div>
  <div v-else class="app-shell">
    <AppSidebar />
    <div class="main-pane">
      <template v-if="ui.view === 'certificates'">
        <CertificateDetailPage v-if="detailCert" :key="detailCert.id" :cert="detailCert" />
        <CertificatesPage v-else />
      </template>
      <CAManagementPage v-else-if="ui.view === 'ca'" />
      <KeysPage v-else-if="ui.view === 'keys'" />
      <AuditPage v-else-if="ui.view === 'audit'" />
      <AutomationPage v-else-if="ui.view === 'automation'" />
      <BackendPage v-else-if="ui.view === 'backend'" />
      <StatusBar />
    </div>
    <DialogHost />
    <ConfirmDialog />
    <ToastViewport />
  </div>
</template>
