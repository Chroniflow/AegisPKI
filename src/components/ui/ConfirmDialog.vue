<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Info, TriangleAlert } from 'lucide-vue-next'
import Modal from './AppModal.vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const state = computed(() => ui.confirmState)
const busy = ref(false)
const error = ref('')

watch(state, () => {
  busy.value = false
  error.value = ''
})

async function confirm(): Promise<void> {
  const current = state.value
  if (!current || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await current.onConfirm()
    ui.clearConfirm()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '操作失败，请重试。'
    busy.value = false
  }
}
</script>

<template>
  <Modal
    v-if="state"
    :title="state.title"
    :icon="state.tone === 'danger' || state.tone === 'warning' ? TriangleAlert : Info"
    :tone="state.tone === 'danger' ? 'danger' : state.tone === 'warning' ? 'warning' : 'default'"
    :width="500"
    :dismissable="!busy"
    @close="ui.clearConfirm()"
  >
    <p class="confirm-message">{{ state.message }}</p>
    <dl v-if="state.details?.length" class="confirm-details">
      <div v-for="detail in state.details" :key="detail.label" class="confirm-detail-row">
        <dt>{{ detail.label }}</dt>
        <dd>{{ detail.value }}</dd>
      </div>
    </dl>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <template #footer>
      <button class="btn" type="button" :disabled="busy" data-autofocus @click="ui.clearConfirm()">取消</button>
      <button
        class="btn"
        :class="state.tone === 'danger' ? 'btn-danger' : 'btn-primary'"
        type="button"
        :disabled="busy"
        @click="confirm"
      >
        {{ busy ? '处理中…' : (state.confirmLabel ?? '确认') }}
      </button>
    </template>
  </Modal>
</template>
