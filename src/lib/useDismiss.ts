import { onBeforeUnmount, watch, type Ref } from 'vue';

/**
 * Closes a popover on outside pointer-down or Escape. The root element should contain both
 * the trigger and the popover so clicking the trigger is handled by the trigger itself.
 */
export function useDismiss(root: Ref<HTMLElement | null>, isOpen: () => boolean, onDismiss: () => void): void {
  function handlePointerDown(event: PointerEvent): void {
    if (!isOpen()) return;
    const element = root.value;
    if (element && !element.contains(event.target as Node)) onDismiss();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !isOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    onDismiss();
  }

  const stop = watch(isOpen, (open) => {
    if (open) {
      document.addEventListener('pointerdown', handlePointerDown, true);
      document.addEventListener('keydown', handleKeydown, true);
    } else {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeydown, true);
    }
  });

  onBeforeUnmount(() => {
    stop();
    document.removeEventListener('pointerdown', handlePointerDown, true);
    document.removeEventListener('keydown', handleKeydown, true);
  });
}
