<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  Check,
  ExternalLink,
  Info,
  LockKeyhole,
  RefreshCw,
  Server,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-vue-next'
import { backendErrorMessage, useBackendStore } from '@/stores/backend'
import { useUiStore } from '@/stores/ui'
import { formatDateTime } from '@/lib/pki'
import type { BackendAuthMode, BackendConfigInput, BackendTestResult, BackendType } from '@/types'

const backend = useBackendStore()
const ui = useUiStore()

type Busy = 'idle' | 'test' | 'save' | 'sync' | 'disconnect'

const busy = ref<Busy>('idle')
const formError = ref('')
const gatewayError = ref('')
const testResult = ref<BackendTestResult | null>(null)

const form = reactive({
  type: 'demo' as BackendType,
  displayName: '',
  baseUrl: '',
  httpUrl: '',
  authMode: 'apiKey' as BackendAuthMode,
  username: '',
  apiKey: '',
  password: '',
  verifyTls: false,
  timeoutMs: 15000,
})

const TIMEOUT_OPTIONS = [5000, 10000, 15000, 30000, 60000]
const REQUIRED_SCOPES = [
  'read:cas',
  'write:cas',
  'read:certificates',
  'write:certificates',
  'read:templates',
  'write:crl',
  'read:audit',
]

function applyConfigToForm(): void {
  const config = backend.config
  if (!config) return
  form.type = config.type
  form.displayName = config.displayName
  form.baseUrl = config.baseUrl
  form.httpUrl = config.httpUrl
  form.authMode = config.authMode
  form.username = config.username
  form.verifyTls = config.verifyTls
  form.timeoutMs = config.timeoutMs
  form.apiKey = ''
  form.password = ''
}

applyConfigToForm()

onMounted(async () => {
  try {
    await backend.refreshConfig()
    applyConfigToForm()
    gatewayError.value = ''
  } catch (err) {
    gatewayError.value = backendErrorMessage(err, '无法连接 Aegis 服务端网关。')
  }
})

const statusTone = computed(() => {
  if (backend.isRemote) return 'success'
  if (backend.status === 'error') return 'danger'
  return 'muted'
})

const statusLabel = computed(() => {
  if (backend.isRemote) return `已连接 ${backend.label}`
  if (backend.status === 'connecting') return '正在连接…'
  if (backend.status === 'error') return '连接失败'
  return '本地演示环境'
})

const permissionsLabel = computed(() => {
  const permissions = backend.meta?.permissions ?? []
  if (permissions.length === 0) return '—'
  if (permissions.includes('*')) return '全部权限（*）'
  return permissions.join('、')
})

const authMethodLabel = computed(() => {
  const method = backend.meta?.authMode
  if (method === 'api_key') return 'API Key'
  if (method === 'password') return '用户名 / 密码'
  return method || '—'
})

const testTitle = computed(() => (testResult.value?.backendType === 'demo' ? '本地演示模式' : '连接测试成功'))

function buildInput(): BackendConfigInput {
  const input: BackendConfigInput = {
    type: form.type,
    displayName: form.displayName.trim(),
    baseUrl: form.baseUrl.trim(),
    httpUrl: form.httpUrl.trim(),
    authMode: form.authMode,
    username: form.username.trim(),
    verifyTls: form.verifyTls,
    timeoutMs: Number(form.timeoutMs),
  }
  if (form.apiKey.trim()) input.apiKey = form.apiKey.trim()
  if (form.password) input.password = form.password
  return input
}

function validateForm(): string {
  if (form.type !== 'ucm') return ''
  if (!form.baseUrl.trim()) return '请填写 UCM 地址，例如 https://localhost:21443。'
  if (form.authMode === 'apiKey' && !form.apiKey.trim() && !backend.config?.apiKeyConfigured) {
    return '请填写 UCM API Key，或在 UCM 控制台创建一个具有签发与吊销权限的 API Key。'
  }
  if (form.authMode === 'password') {
    if (!form.username.trim()) return '请填写 UCM 用户名。'
    if (!form.password && !backend.config?.passwordConfigured) return '请填写 UCM 密码。'
  }
  return ''
}

function resetFeedback(): void {
  formError.value = ''
  gatewayError.value = ''
  testResult.value = null
}

async function runTest(): Promise<void> {
  if (busy.value !== 'idle') return
  resetFeedback()
  if (form.type === 'demo') {
    testResult.value = { ok: true, backendType: 'demo', message: '本地演示模式无需连接后端。' }
    return
  }
  const invalid = validateForm()
  if (invalid) {
    formError.value = invalid
    return
  }
  busy.value = 'test'
  try {
    testResult.value = await backend.testConfig(buildInput())
  } catch (err) {
    formError.value = backendErrorMessage(err, '连接测试失败。')
  } finally {
    busy.value = 'idle'
  }
}

async function saveAndConnect(): Promise<void> {
  if (busy.value !== 'idle') return
  resetFeedback()
  const invalid = validateForm()
  if (invalid) {
    formError.value = invalid
    return
  }
  busy.value = 'save'
  try {
    const saved = await backend.connect(buildInput())
    applyConfigToForm()
    if (saved.type === 'ucm' && backend.isRemote) {
      ui.notify({
        tone: 'success',
        title: '已连接 UCM 后端',
        detail: `${backend.label} · UCM ${backend.backendVersion}。证书、CA、模板与审计已同步；签发、续期、吊销与 CRL 将由 UCM 执行。`,
      })
    } else {
      ui.notify({ tone: 'info', title: '已切换到本地演示环境', detail: '数据来自浏览器内置的模拟环境。' })
    }
  } catch (err) {
    formError.value = backendErrorMessage(err, '保存并连接失败。')
  } finally {
    busy.value = 'idle'
  }
}

async function syncNow(): Promise<void> {
  if (busy.value !== 'idle') return
  resetFeedback()
  busy.value = 'sync'
  try {
    const snapshot = await backend.sync()
    ui.notify({
      tone: 'success',
      title: '已从 UCM 同步',
      detail: `${snapshot.meta.counts.certificates} 张终端证书 · ${snapshot.meta.counts.certificateAuthorities} 个 CA · ${snapshot.meta.counts.templates} 个模板。`,
    })
  } catch (err) {
    formError.value = backendErrorMessage(err, '同步失败。')
  } finally {
    busy.value = 'idle'
  }
}

async function disconnectNow(): Promise<void> {
  if (busy.value !== 'idle') return
  resetFeedback()
  busy.value = 'disconnect'
  try {
    await backend.disconnect()
    applyConfigToForm()
    testResult.value = null
    ui.notify({ tone: 'info', title: '已断开 UCM 后端', detail: '当前使用本地演示环境；UCM 服务端的数据与配置未受影响。' })
  } catch (err) {
    formError.value = backendErrorMessage(err, '断开连接失败。')
  } finally {
    busy.value = 'idle'
  }
}
</script>

<template>
  <div class="page backend-page">
    <header class="toolbar page-toolbar">
      <div class="toolbar-heading">
        <h1 class="toolbar-title">后端连接</h1>
        <span class="toolbar-sub">配置 PKI 后端类型、地址与凭据；UCM 模式下签发、续期、吊销与 CRL 均由 UCM 执行</span>
      </div>
      <div class="toolbar-actions">
        <span class="status-pill" :class="`tone-${statusTone}`"><span class="status-dot" />{{ statusLabel }}</span>
        <button v-if="backend.isRemote" type="button" class="btn btn-sm" @click="ui.navigate('certificates')">
          打开证书工作台
        </button>
      </div>
    </header>

    <div class="page-body">
      <div class="backend-layout">
        <div class="backend-main">
          <div v-if="gatewayError || backend.error" class="notice is-danger">
            <TriangleAlert :size="14" :stroke-width="1.8" />
            <div>
              <div class="notice-title">服务端网关不可用或请求失败</div>
              <p>{{ gatewayError || backend.error }}</p>
            </div>
          </div>
          <div v-else-if="backend.autoConnectError" class="notice is-warning">
            <TriangleAlert :size="14" :stroke-width="1.8" />
            <div>
              <div class="notice-title">上次自动连接 UCM 失败，已回退到本地演示环境</div>
              <p>{{ backend.autoConnectError }}</p>
            </div>
          </div>

          <section class="backend-panel">
            <div class="backend-panel-head">
              <div>
                <h2 class="backend-panel-title">连接配置</h2>
                <p class="backend-panel-desc">连接配置保存在服务端网关，UCM API Key 与密码不会返回到浏览器。</p>
              </div>
              <Server :size="18" :stroke-width="1.6" class="backend-panel-icon" />
            </div>

            <form class="backend-form" @submit.prevent="saveAndConnect">
              <div class="form-grid">
                <label class="field span-2">
                  <span class="field-label">后端类型</span>
                  <select v-model="form.type" class="select" :disabled="busy !== 'idle'">
                    <option value="demo">本地演示环境（内置模拟数据）</option>
                    <option value="ucm">UCM — Ultimate Certificate Manager（API v2）</option>
                  </select>
                  <span class="field-hint">
                    本地演示不连接任何服务；UCM 是自托管开源 PKI，可真实签发、续期与吊销 X.509 证书。
                  </span>
                </label>
              </div>

              <template v-if="form.type === 'ucm'">
                <div class="form-grid">
                  <label class="field span-2">
                    <span class="field-label">UCM 地址（HTTPS API）</span>
                    <input
                      v-model="form.baseUrl"
                      class="input mono"
                      type="url"
                      inputmode="url"
                      placeholder="https://localhost:21443"
                      autocomplete="off"
                      spellcheck="false"
                      :disabled="busy !== 'idle'"
                    />
                    <span class="field-hint">指向 UCM 的 HTTPS 端口；反向代理带路径前缀时一并填写，不要附加 /api/v2。</span>
                  </label>
                  <label class="field">
                    <span class="field-label">HTTP 协议地址<span class="field-optional">可选</span></span>
                    <input
                      v-model="form.httpUrl"
                      class="input mono"
                      type="url"
                      inputmode="url"
                      placeholder="http://localhost:21080"
                      autocomplete="off"
                      spellcheck="false"
                      :disabled="busy !== 'idle'"
                    />
                    <span class="field-hint">UCM 的 HTTP 端口，用于 CRL / OCSP 等公开协议地址展示。</span>
                  </label>
                  <label class="field">
                    <span class="field-label">显示名称</span>
                    <input v-model="form.displayName" class="input" type="text" maxlength="60" placeholder="例如：生产 UCM" :disabled="busy !== 'idle'" />
                    <span class="field-hint">显示在侧栏和状态栏中，用于区分多个 UCM 环境。</span>
                  </label>
                </div>

                <div class="form-grid">
                  <label class="field">
                    <span class="field-label">认证方式</span>
                    <select v-model="form.authMode" class="select" :disabled="busy !== 'idle'">
                      <option value="apiKey">API Key（推荐）</option>
                      <option value="password">用户名与密码</option>
                    </select>
                    <span class="field-hint">API Key 无需交互式会话，适合长期集成；密码方式需账号已完成首次密码修改。</span>
                  </label>
                  <label class="field">
                    <span class="field-label">请求超时</span>
                    <select v-model.number="form.timeoutMs" class="select" :disabled="busy !== 'idle'">
                      <option v-for="timeout in TIMEOUT_OPTIONS" :key="timeout" :value="timeout">{{ timeout / 1000 }} 秒</option>
                    </select>
                    <span class="field-hint">同步大量证书或 UCM 响应较慢时可适当增大。</span>
                  </label>

                  <template v-if="form.authMode === 'apiKey'">
                    <label class="field span-2">
                      <span class="field-label">UCM API Key</span>
                      <input
                        v-model="form.apiKey"
                        class="input mono"
                        type="password"
                        autocomplete="new-password"
                        spellcheck="false"
                        :placeholder="backend.config?.apiKeyConfigured ? '已保存，留空保持不变' : 'ucm_ak_…'"
                        :disabled="busy !== 'idle'"
                      />
                      <span class="field-hint">
                        {{ backend.config?.apiKeyConfigured ? '服务端已保存 API Key。浏览器不会读取或回显它。' : '在 UCM 控制台「账户 / Account → API Keys」中创建；创建后密钥只显示一次。' }}
                      </span>
                    </label>
                  </template>
                  <template v-else>
                    <label class="field">
                      <span class="field-label">用户名</span>
                      <input v-model="form.username" class="input" type="text" autocomplete="username" placeholder="admin" :disabled="busy !== 'idle'" />
                    </label>
                    <label class="field">
                      <span class="field-label">密码</span>
                      <input
                        v-model="form.password"
                        class="input"
                        type="password"
                        autocomplete="current-password"
                        :placeholder="backend.config?.passwordConfigured ? '已保存，留空保持不变' : '首次登录后修改的新密码'"
                        :disabled="busy !== 'idle'"
                      />
                      <span class="field-hint">密码只保存在服务端配置文件中。使用初始密码的账号需先在 UCM 控制台完成修改。</span>
                    </label>
                  </template>
                </div>

                <label class="check-row backend-tls-row">
                  <input v-model="form.verifyTls" type="checkbox" :disabled="busy !== 'idle'" />
                  <span>
                    校验 UCM 的 TLS 证书
                    <span class="check-hint">
                      UCM 默认使用自签名证书；本机测试时可关闭校验 <span class="mono">（仅限受控环境）</span>。生产环境应配置受信任证书并开启。
                    </span>
                  </span>
                </label>

                <div class="notice is-info backend-scope-note">
                  <Info :size="14" :stroke-width="1.8" />
                  <p>
                    需要的 UCM 权限：<span class="mono">{{ REQUIRED_SCOPES.join(' · ') }}</span>。可在 UCM 中创建只包含这些权限的 API Key；管理员通配符 <span class="mono">*</span> 也可用。
                  </p>
                </div>
              </template>

              <div v-else class="notice is-info">
                <Info :size="14" :stroke-width="1.8" />
                <div>
                  <div class="notice-title">本地演示模式</div>
                  <p>使用浏览器内置的模拟 CA、证书、密钥与审计数据，全部操作仅影响当前浏览器。若已保存 UCM 配置，切回 UCM 后即可继续使用。</p>
                </div>
              </div>

              <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
              <div v-if="testResult" class="notice backend-test-result" :class="testResult.ok ? 'is-success' : 'is-danger'">
                <ShieldCheck v-if="testResult.ok" :size="14" :stroke-width="1.8" />
                <TriangleAlert v-else :size="14" :stroke-width="1.8" />
                <div>
                  <div class="notice-title">{{ testTitle }}</div>
                  <p v-if="testResult.backendType === 'demo'">{{ testResult.message }}</p>
                  <template v-else>
                    <p>
                      UCM <span class="mono">{{ testResult.version }}</span>
                      <template v-if="testResult.user?.username"> · 账号 {{ testResult.user.username }}</template>
                      <template v-if="testResult.role">（{{ testResult.role }}）</template>
                      · 认证方式 <span class="mono">{{ testResult.authMethod }}</span>
                    </p>
                    <p v-if="testResult.permissions?.length" class="backend-test-perms">
                      权限：<span class="mono">{{ testResult.permissions.includes('*') ? '*' : testResult.permissions.join('、') }}</span>
                    </p>
                    <p v-for="(warning, index) in testResult.warnings ?? []" :key="index" class="backend-test-warning">{{ warning }}</p>
                  </template>
                </div>
              </div>

              <div class="backend-actions">
                <button v-if="backend.isRemote" type="button" class="btn" :disabled="busy !== 'idle'" @click="disconnectNow">
                  <LockKeyhole :size="13" :stroke-width="1.8" />{{ busy === 'disconnect' ? '正在断开…' : '断开并返回本地演示' }}
                </button>
                <span class="backend-actions-spacer" />
                <button type="button" class="btn" :disabled="busy !== 'idle'" @click="runTest">
                  <RefreshCw :size="13" :stroke-width="1.8" :class="{ 'is-spinning': busy === 'test' }" />{{ busy === 'test' ? '正在测试…' : '测试连接' }}
                </button>
                <button type="submit" class="btn btn-primary" :disabled="busy !== 'idle'">
                  <Check :size="13" :stroke-width="1.9" />{{
                    busy === 'save'
                      ? '正在连接…'
                      : form.type === 'demo'
                        ? '保存为本地演示'
                        : backend.isRemote
                          ? '保存并重新连接'
                          : '保存并连接'
                  }}
                </button>
              </div>
            </form>
          </section>

          <section v-if="backend.isRemote" class="backend-panel backend-counts-panel">
            <div class="backend-panel-head">
              <div>
                <h2 class="backend-panel-title">已同步的 UCM 数据</h2>
                <p class="backend-panel-desc">最近同步 {{ backend.meta?.generatedAt ? formatDateTime(backend.meta.generatedAt) : '—' }}。签发、续期、吊销与 CRL 操作完成后会自动重新同步。</p>
              </div>
              <button type="button" class="btn btn-sm" :disabled="busy !== 'idle'" @click="syncNow">
                <RefreshCw :size="13" :stroke-width="1.8" :class="{ 'is-spinning': busy === 'sync' }" />{{ busy === 'sync' ? '同步中…' : '立即同步' }}
              </button>
            </div>
            <div class="backend-counts">
              <div class="backend-count"><span>终端证书</span><strong>{{ backend.meta?.counts.certificates ?? 0 }}</strong></div>
              <div class="backend-count"><span>CA</span><strong>{{ backend.meta?.counts.certificateAuthorities ?? 0 }}</strong></div>
              <div class="backend-count"><span>签发模板</span><strong>{{ backend.meta?.counts.templates ?? 0 }}</strong></div>
              <div class="backend-count"><span>密钥元数据</span><strong>{{ backend.meta?.counts.keys ?? 0 }}</strong></div>
              <div class="backend-count"><span>审计记录</span><strong>{{ backend.meta?.counts.audit ?? 0 }}</strong></div>
            </div>
            <div v-if="(backend.meta?.warnings.length ?? 0) > 0" class="backend-warnings">
              <div v-for="(warning, index) in backend.meta?.warnings ?? []" :key="index" class="notice is-warning">
                <TriangleAlert :size="14" :stroke-width="1.8" />
                <p>{{ warning }}</p>
              </div>
            </div>
          </section>
        </div>

        <aside class="backend-aside">
          <section class="backend-panel">
            <div class="backend-panel-head">
              <div>
                <h2 class="backend-panel-title">当前状态</h2>
                <p class="backend-panel-desc">工作台正在使用的数据源与后端连接。</p>
              </div>
            </div>
            <dl class="kv-list backend-status-list">
              <div class="kv-row"><dt>数据源</dt><dd>{{ backend.isRemote ? 'UCM 后端' : '本地演示环境' }}</dd></div>
              <template v-if="backend.isRemote">
                <div class="kv-row"><dt>UCM 版本</dt><dd class="mono">{{ backend.backendVersion || '—' }}</dd></div>
                <div class="kv-row"><dt>地址</dt><dd class="mono"><a :href="backend.baseUrl" target="_blank" rel="noopener noreferrer" class="backend-link">{{ backend.baseUrl }}<ExternalLink :size="11" :stroke-width="1.8" /></a></dd></div>
                <div class="kv-row"><dt>显示名称</dt><dd>{{ backend.label }}</dd></div>
                <div class="kv-row"><dt>认证方式</dt><dd>{{ authMethodLabel }}</dd></div>
                <div class="kv-row"><dt>账号 / 角色</dt><dd>{{ backend.meta?.user?.username ?? '—' }}<template v-if="backend.meta?.role"> · {{ backend.meta.role }}</template></dd></div>
                <div class="kv-row"><dt>权限</dt><dd class="backend-perms">{{ permissionsLabel }}</dd></div>
                <div class="kv-row"><dt>最近同步</dt><dd>{{ backend.meta?.generatedAt ? formatDateTime(backend.meta.generatedAt) : '—' }}</dd></div>
              </template>
            </dl>
            <div v-if="backend.isRemote" class="backend-trust-note">
              <ShieldCheck :size="13" :stroke-width="1.8" />
              <span>证书与密钥元数据由 UCM 管理；私钥始终保存在 UCM 服务端，网关不请求、不返回私钥。</span>
            </div>
            <div v-else class="backend-trust-note">
              <Info :size="13" :stroke-width="1.8" />
              <span>当前为本地模拟环境。配置并连接 UCM 后，签发与吊销将真实作用于 UCM 中的 CA。</span>
            </div>
          </section>

          <section class="backend-panel">
            <div class="backend-panel-head">
              <div>
                <h2 class="backend-panel-title">接入 UCM</h2>
                <p class="backend-panel-desc">通过 Docker 在本机或受控网络运行 UCM，再在上方填写地址。</p>
              </div>
            </div>
            <ol class="backend-steps">
              <li>
                <span class="backend-step-title">启动 UCM</span>
                <pre class="code-block backend-code">docker compose -f docker-compose.ucm.yml up -d</pre>
                <span class="backend-step-hint">仓库自带 compose 配置，暴露 HTTPS API <span class="mono">21443</span> 与 HTTP 协议 <span class="mono">21080</span>。</span>
              </li>
              <li>
                <span class="backend-step-title">首次登录并修改密码</span>
                <pre class="code-block backend-code">docker exec ucm-aegis cat /opt/ucm/data/initial-admin-password</pre>
                <span class="backend-step-hint">打开 <a href="https://localhost:21443" target="_blank" rel="noopener noreferrer" class="backend-link">https://localhost:21443<ExternalLink :size="11" :stroke-width="1.8" /></a>，用 admin 与初始密码登录并按提示修改。</span>
              </li>
              <li>
                <span class="backend-step-title">创建 API Key</span>
                <span class="backend-step-hint">在 UCM 的账户设置中创建 API Key，授予所需权限；将密钥填入上方。若控制台未提供限定权限的范围，可使用管理员 API Key 进行本机验收。</span>
              </li>
              <li>
                <span class="backend-step-title">创建 CA 与模板</span>
                <span class="backend-step-hint">可在 UCM 控制台或本工作台「CA 管理」中创建根 CA、中间 CA 与签发模板；签发时使用的证书模板由 UCM 管理。</span>
              </li>
            </ol>
          </section>

          <section class="backend-panel">
            <div class="backend-panel-head">
              <div>
                <h2 class="backend-panel-title">安全边界</h2>
                <p class="backend-panel-desc">连接 UCM 时仍然坚持最小暴露原则。</p>
              </div>
            </div>
            <ul class="backend-security-list">
              <li>凭证保存在网关的服务器端配置（<span class="mono">server/.data/backend.json</span>，权限 0600），不会下发到浏览器。</li>
              <li>网关只调用证书签发、续期、吊销、CRL 与公开证书导出接口；不会调用带私钥的导出，也不会读取私钥材料。</li>
              <li>本地演示模式的数据与 UCM 数据完全隔离；切换回演示不会删除 UCM 中的证书或 CA。</li>
              <li>关闭 TLS 校验仅用于本机自签名 UCM；面向生产环境时请在 UCM 配置受信任证书并开启校验。</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  </div>
</template>
