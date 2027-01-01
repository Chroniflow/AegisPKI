<script setup lang="ts">
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-vue-next'
import { useUiStore, type ToastTone } from '@/stores/ui'

const ui = useUiStore()
const icons = {
  success: CircleCheck,
  info: Info,
  warning: TriangleAlert,
  danger: CircleX,
} satisfies Record<ToastTone, unknown>
</script>

<template>
  <Teleport to="body">
    <TransitionGroup name="toast" tag="div" class="toast-viewport" aria-live="polite" aria-atomic="false">
      <div v-for="toast in ui.toasts" :key="toast.id" class="toast" :class="`tone-${toast.tone}`" role="status">
        <span class="toast-icon">
          <component :is="icons[toast.tone]" :size="16" :stroke-width="1.8" />
        </span>
        <div class="toast-body">
          <div class="toast-title">{{ toast.title }}</div>
          <p v-if="toast.detail" class="toast-detail">{{ toast.detail }}</p>
        </div>
        <button class="icon-btn toast-close" type="button" aria-label="关闭通知" @click="ui.dismissToast(toast.id)">
          <X :size="13" :stroke-width="1.8" />
        </button>
      </div>
    </TransitionGroup>
  </Teleport>
</template>
