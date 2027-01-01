<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, type Component } from 'vue'
import { X } from 'lucide-vue-next'
import { isTopModal, popModal, pushModal } from '@/lib/modalStack'

const props = withDefaults(
  defineProps<{
    title: string
    subtitle?: string
    icon?: Component
    width?: number
    tone?: 'default' | 'danger' | 'warning'
    dismissable?: boolean
  }>(),
  { width: 540, tone: 'default', dismissable: true },
)

const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLElement | null>(null)
const token = Symbol('modal')
let previousActive: HTMLElement | null = null

function requestClose(): void {
  if (props.dismissable) emit('close')
}

function focusableElements(): HTMLElement[] {
  if (!panel.value) return []
  return Array.from(
    panel.value.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.offsetParent !== null || element === document.activeElement)
}

function handleKeydown(event: KeyboardEvent): void {
  if (!isTopModal(token)) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    requestClose()
    return
  }
  if (event.key !== 'Tab') return
  const elements = focusableElements()
  if (elements.length === 0) {
    event.preventDefault()
    panel.value?.focus()
    return
  }
  const first = elements[0]!
  const last = elements[elements.length - 1]!
  if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

onMounted(() => {
  previousActive = document.activeElement as HTMLElement | null
  pushModal(token)
  document.addEventListener('keydown', handleKeydown, true)
  document.body.classList.add('modal-open')
  void nextTick(() => {
    const target =
      panel.value?.querySelector<HTMLElement>('[data-autofocus]') ?? focusableElements()[0] ?? panel.value
    target?.focus()
  })
})

onBeforeUnmount(() => {
  popModal(token)
  document.removeEventListener('keydown', handleKeydown, true)
  document.body.classList.remove('modal-open')
  previousActive?.focus?.()
})
</script>

<template>
  <Teleport to="body">
    <div class="modal-overlay" @mousedown.self="requestClose">
      <section
        ref="panel"
        class="modal"
        :class="`modal-${tone}`"
        :style="{ width: `${width}px` }"
        role="dialog"
        aria-modal="true"
        :aria-label="title"
        tabindex="-1"
      >
        <header class="modal-header">
          <div v-if="icon" class="modal-icon" :class="`tone-${tone === 'default' ? 'accent' : tone}`">
            <component :is="icon" :size="16" :stroke-width="1.8" />
          </div>
          <div class="modal-heading">
            <h2 class="modal-title">{{ title }}</h2>
            <p v-if="subtitle" class="modal-subtitle">{{ subtitle }}</p>
          </div>
          <button class="icon-btn modal-close" type="button" aria-label="关闭" @click="requestClose">
            <X :size="16" :stroke-width="1.8" />
          </button>
        </header>
        <div class="modal-body">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="modal-footer">
          <slot name="footer" />
        </footer>
      </section>
    </div>
  </Teleport>
</template>
