import { defineStore } from 'pinia';
import { nextTick, ref, watch } from 'vue';
import type {
  CaTab,
  CertColumnKey,
  CertFilters,
  CertSortKey,
  Density,
  Theme,
  ViewKey,
} from '../types';

export type DialogState =
  | { kind: 'import' }
  | { kind: 'export'; certIds: string[] }
  | { kind: 'renew'; certIds: string[] }
  | { kind: 'revoke'; certIds: string[] }
  | { kind: 'verify'; certId: string }
  | { kind: 'ocsp'; certId?: string; caId?: string }
  | { kind: 'issue'; caId?: string; templateId?: string }
  | { kind: 'new-ca'; caKind: 'root' | 'intermediate'; parentId?: string }
  | { kind: 'template'; templateId?: string }
  | { kind: 'new-key' }
  | { kind: 'policy'; policyId?: string }
  | { kind: 'rotate-ca'; caId: string }
  | { kind: 'preferences' }
  | { kind: 'shortcuts' };

export interface ConfirmOptions {
  title: string;
  message: string;
  details?: { label: string; value: string }[];
  confirmLabel?: string;
  tone?: 'default' | 'danger' | 'warning';
  onConfirm: () => void | Promise<void>;
}

export type ToastTone = 'success' | 'info' | 'warning' | 'danger';

export interface ToastOptions {
  tone: ToastTone;
  title: string;
  detail?: string;
  duration?: number;
}

export interface ToastItem extends ToastOptions {
  id: string;
}

export const ALL_COLUMNS: CertColumnKey[] = [
  'name',
  'type',
  'subject',
  'issuer',
  'validity',
  'daysRemaining',
  'trust',
  'keyAlgorithm',
  'keychain',
];

const VALID_COLUMNS = new Set<string>(ALL_COLUMNS);
const EMPTY_FILTERS: CertFilters = { trust: [], types: [], keychains: [] };

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Best-effort persistence only.
  }
}

function initialTheme(): Theme {
  const stored = readStored<Theme | null>('aegis-theme', null);
  if (stored === 'light' || stored === 'dark') return stored;
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function initialColumns(): CertColumnKey[] {
  const stored = readStored<unknown>('aegis-hidden-columns', []);
  if (!Array.isArray(stored)) return [];
  return stored.filter((item): item is CertColumnKey => typeof item === 'string' && VALID_COLUMNS.has(item));
}

function initialDensity(): Density {
  return readStored<Density>('aegis-density', 'compact') === 'comfortable' ? 'comfortable' : 'compact';
}

let toastCounter = 0;

export const useUiStore = defineStore('ui', () => {
  const view = ref<ViewKey>('certificates');
  const sidebarSelection = ref('all');
  const detailCertId = ref<string | null>(null);
  const selectedCertIds = ref<string[]>(['cert-api']);
  const anchorId = ref<string | null>('cert-api');
  const searchQuery = ref('');
  const filters = ref<CertFilters>({ trust: [], types: [], keychains: [] });
  const sort = ref<{ key: CertSortKey; dir: 'asc' | 'desc' }>({ key: 'name', dir: 'asc' });
  const hiddenColumns = ref<CertColumnKey[]>(initialColumns());
  const density = ref<Density>(initialDensity());
  const previewEnabled = ref<boolean>(readStored<boolean>('aegis-preview', true));
  const theme = ref<Theme>(initialTheme());
  const caTab = ref<CaTab>('authorities');
  const selectedCAId = ref('ca-root');
  const selectedKeyId = ref<string | null>(null);
  const dialog = ref<DialogState | null>(null);
  const confirmState = ref<ConfirmOptions | null>(null);
  const toasts = ref<ToastItem[]>([]);

  watch(
    theme,
    (value) => {
      document.documentElement.dataset.theme = value;
      writeStored('aegis-theme', value);
    },
    { immediate: true },
  );
  watch(hiddenColumns, (value) => writeStored('aegis-hidden-columns', value), { deep: true });
  watch(density, (value) => writeStored('aegis-density', value));
  watch(previewEnabled, (value) => writeStored('aegis-preview', value));

  function navigate(next: ViewKey): void {
    view.value = next;
    detailCertId.value = null;
  }

  function selectSidebar(selection: string): void {
    sidebarSelection.value = selection;
    view.value = 'certificates';
    detailCertId.value = null;
    searchQuery.value = '';
    filters.value = { trust: [], types: [], keychains: [] };
    selectedCertIds.value = [];
    anchorId.value = null;
  }

  function openCertDetail(certId: string): void {
    view.value = 'certificates';
    detailCertId.value = certId;
    selectedCertIds.value = [certId];
    anchorId.value = certId;
  }

  /** 从本地演示或 UCM 快照切换后，重置证书选择但保留当前页面。 */
  function prepareBackendSelection(certId: string | null): void {
    sidebarSelection.value = 'all';
    selectedCertIds.value = certId ? [certId] : [];
    anchorId.value = certId;
    detailCertId.value = null;
    searchQuery.value = '';
    filters.value = { trust: [], types: [], keychains: [] };
  }

  function closeCertDetail(): void {
    detailCertId.value = null;
  }

  function setSelectedCertIds(ids: string[]): void {
    selectedCertIds.value = ids;
  }

  function setAnchorId(id: string | null): void {
    anchorId.value = id;
  }

  function setSearchQuery(query: string): void {
    searchQuery.value = query;
  }

  function setFilters(next: CertFilters): void {
    filters.value = next;
  }

  function clearFilters(): void {
    filters.value = { trust: [], types: [], keychains: [] };
  }

  function toggleSort(key: CertSortKey): void {
    if (sort.value.key === key) sort.value = { key, dir: sort.value.dir === 'asc' ? 'desc' : 'asc' };
    else sort.value = { key, dir: 'asc' };
  }

  function resetSort(): void {
    sort.value = { key: 'name', dir: 'asc' };
  }

  function toggleColumn(key: CertColumnKey): void {
    if (hiddenColumns.value.includes(key)) {
      hiddenColumns.value = hiddenColumns.value.filter((item) => item !== key);
      return;
    }
    if (ALL_COLUMNS.length - hiddenColumns.value.length <= 2) return;
    hiddenColumns.value = [...hiddenColumns.value, key];
  }

  function resetColumns(): void {
    hiddenColumns.value = [];
  }

  function setDensity(next: Density): void {
    density.value = next;
  }

  function setPreviewEnabled(enabled: boolean): void {
    previewEnabled.value = enabled;
  }

  function setTheme(next: Theme): void {
    theme.value = next;
  }

  function toggleTheme(): void {
    theme.value = theme.value === 'dark' ? 'light' : 'dark';
  }

  function openCA(caId: string): void {
    selectedCAId.value = caId;
    caTab.value = 'authorities';
    view.value = 'ca';
    detailCertId.value = null;
  }

  function openKey(keyId: string): void {
    selectedKeyId.value = keyId;
    view.value = 'keys';
    detailCertId.value = null;
  }

  function setSelectedKeyId(id: string | null): void {
    selectedKeyId.value = id;
  }

  function setSelectedCAId(id: string): void {
    selectedCAId.value = id;
  }

  function setCaTab(tab: CaTab): void {
    caTab.value = tab;
  }

  function openTemplates(): void {
    caTab.value = 'templates';
    view.value = 'ca';
    detailCertId.value = null;
  }

  function openCrlBoard(): void {
    caTab.value = 'crl';
    view.value = 'ca';
    detailCertId.value = null;
  }

  function openDialog(next: DialogState): void {
    dialog.value = next;
  }

  function closeDialog(): void {
    dialog.value = null;
  }

  function requestConfirm(options: ConfirmOptions): void {
    confirmState.value = options;
  }

  function clearConfirm(): void {
    confirmState.value = null;
  }

  function dismissToast(id: string): void {
    toasts.value = toasts.value.filter((item) => item.id !== id);
  }

  function notify(options: ToastOptions): void {
    toastCounter += 1;
    const item: ToastItem = { ...options, id: `toast-${toastCounter}` };
    toasts.value = [...toasts.value.slice(-3), item];
    window.setTimeout(() => dismissToast(item.id), options.duration ?? 5600);
  }

  function focusSearch(): void {
    const focus = () => {
      const element = document.querySelector<HTMLInputElement>('[data-search-input]');
      if (element) {
        element.focus();
        element.select();
      }
    };
    if (view.value !== 'certificates' || detailCertId.value) {
      navigate('certificates');
      void nextTick(focus);
    } else {
      focus();
    }
  }

  return {
    view,
    sidebarSelection,
    detailCertId,
    selectedCertIds,
    anchorId,
    searchQuery,
    filters,
    sort,
    hiddenColumns,
    density,
    previewEnabled,
    theme,
    caTab,
    selectedCAId,
    selectedKeyId,
    dialog,
    confirmState,
    toasts,
    navigate,
    selectSidebar,
    openCertDetail,
    prepareBackendSelection,
    closeCertDetail,
    setSelectedCertIds,
    setAnchorId,
    setSearchQuery,
    setFilters,
    clearFilters,
    toggleSort,
    resetSort,
    toggleColumn,
    resetColumns,
    setDensity,
    setPreviewEnabled,
    setTheme,
    toggleTheme,
    openCA,
    openKey,
    setSelectedKeyId,
    setSelectedCAId,
    setCaTab,
    openTemplates,
    openCrlBoard,
    openDialog,
    closeDialog,
    requestConfirm,
    clearConfirm,
    notify,
    dismissToast,
    focusSearch,
  };
});
