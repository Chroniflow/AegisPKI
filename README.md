# Aegis PKI

面向个人、开发者与中小型基础设施团队的 **证书与密钥管理工作台**。界面参考 macOS「钥匙串访问」的交互逻辑，并借鉴 Proxmox VE 的信息密度；它可以是完全离线的浏览器演示环境，也可以接入自托管开源 PKI **UCM（Ultimate Certificate Manager）**，由 UCM 真实签发、续期与吊销 X.509 证书。

UCM 项目主页：<https://ucm.tools/> · 源码：<https://github.com/NeySlim/ultimate-ca-manager>（本集成以 API v2 为准，已对 UCM 3.15 验证）。

> **边界说明**：默认的「本地演示环境」不连接任何服务，所有数据都在浏览器内模拟。连接 UCM 后，证书签发、续期、吊销、CRL 与真实证书链校验由 UCM 及其后端 OpenSSL 完成；浏览器与网关**不会读取、缓存或导出 UCM 中的私钥**，UCM 模式只允许导出证书与公开证书链。

## 快速开始

环境要求：Node.js 22.18+ 或 24.12+、pnpm；可选 Docker（用于运行 UCM）。

### 1. 仅运行本地演示

```bash
pnpm install
pnpm dev
```

`pnpm dev` 会并行启动：

- Vite 前端：<http://localhost:5173>
- Aegis 服务端网关：<http://127.0.0.1:8787>（浏览器通过 `/api` 代理访问，Vite 配置见 `vite.config.ts`）

### 2. 启动 UCM 后端（Docker）

仓库提供 `docker-compose.ucm.yml`，只对外暴露约定的端口：

- **21443**：UCM HTTPS API 与控制台（`https://localhost:21443`）
- **21080**：UCM HTTP 协议端口（CRL / OCSP 等公开协议；容器内监听 8080，映射到 21080）

```bash
docker compose -f docker-compose.ucm.yml up -d
# 首次启动会生成管理员初始密码；首次登录后 UCM 会强制要求修改密码
docker exec ucm-aegis cat /opt/ucm/data/initial-admin-password
```

打开 <https://localhost:21443>，使用 `admin` 与初始密码登录并按提示修改密码。随后在 UCM 控制台创建 API Key（Account → API Keys），建议只授予下列权限：

`read:cas`、`write:cas`、`read:certificates`、`write:certificates`、`read:templates`、`write:crl`、`read:audit`

也可以使用管理员通配符 `*`。API Key 只在创建时显示一次，请直接填入 Aegis 的后端连接页面。

### 3. 在 Aegis 中连接 UCM

打开 <http://localhost:5173>，点击侧栏环境条或「管理 → 后端连接」：

1. 后端类型选择 **UCM — Ultimate Certificate Manager（API v2）**。
2. 填写 UCM 地址（如 `https://localhost:21443`）与可选的 HTTP 协议地址（如 `http://localhost:21080`）。
3. 认证方式选择 API Key（推荐）或用户名 / 密码；粘贴 API Key，或填写 UCM 账号密码。
4. 本机使用 UCM 自签名证书时可关闭「校验 TLS 证书」；生产环境请配置受信任证书并开启校验。
5. 点击「测试连接」，确认版本、账号与权限后点击「保存并连接」。

连接成功后，工作台会从 UCM 同步 CA、当前证书、模板、CRL 与审计记录；侧栏与状态栏显示当前 UCM 环境。

## 生产构建与运行

```bash
pnpm build       # vue-tsc 类型检查 + Vite 生产构建
pnpm start       # 启动网关；如果存在 dist，会同时提供前端静态文件
```

生产模式下只需访问网关地址（默认 <http://127.0.0.1:8787>）；`/api/*` 由同一进程处理，其他路径由 `dist` 提供。开发时可单独运行 `pnpm dev:web` 或 `pnpm dev:server`。

常用环境变量：

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `AEGIS_PORT` | `8787` | 网关监听端口 |
| `AEGIS_HOST` | `127.0.0.1` | 网关监听地址；默认仅本机可访问 |
| `AEGIS_DATA_DIR` | `server/.data` | 服务端配置与密钥存放目录 |
| `AEGIS_STATIC_DIR` | `dist` | 生产静态文件目录 |
| `AEGIS_GATEWAY_URL` | `http://127.0.0.1:8787` | 仅 Vite 开发代理使用的网关地址 |
| `OPENSSL_BIN` | `openssl` | 服务端用于解析 ASN.1、公钥与验链的 OpenSSL 可执行文件 |
| `NODE_EXTRA_CA_CERTS` | — | 开启 TLS 校验时，用于信任私有 CA 证书链 |

> 网关默认只监听 `127.0.0.1`。如果改为对外监听，请在前面加带认证的反向代理；当前网关没有内置多用户认证。

## 两种模式的能力边界

| 能力 | 本地演示环境 | UCM 后端模式 |
| --- | --- | --- |
| 证书列表、搜索、筛选、多选、详情、证书链 | 浏览器内模拟数据 | 从 UCM 同步的真实数据 |
| 签发证书 | 模拟生成证书与密钥元数据 | **由 UCM 真实签发**；UCM 生成私钥，私钥保留在服务端 |
| 续期 | 模拟续期或重新签发 | 调用 UCM 续期接口，沿用现有密钥、主体、CA 与模板 |
| 吊销 | 模拟两段式吊销并更新本地状态 | 调用 UCM 吊销接口；按 RFC 5280 原因码生效 |
| 导出 | PEM / DER / PKCS#7 / PKCS#12（占位或模拟内容） | 真实的 PEM / DER / PKCS#7（可含公开链）；**不导出 PKCS#12 或私钥** |
| 创建根 CA / 中间 CA | 本地模拟 | 在 UCM 中真实创建；路径约束、存储与 HSM 请在 UCM 管理 |
| 生成 CRL | 本地模拟 | 调用 UCM 重新生成并发布 CRL |
| 证书链验证 | 本地结构校验（模拟） | OpenSSL 实际验证签名 + UCM 链状态与吊销状态 |
| 信任设置 | 本地覆盖，可编辑 | 展示 UCM 链评估结果，只读；不修改系统信任存储 |
| 导入 PEM | 原型导入（仅解析外形） | 禁用；请在 UCM 控制台导入后重新同步 |
| 密钥库 | 模拟锁定 / 解锁 / 轮换 / 生成 | 只读元数据与公开公钥；密钥管理请在 UCM 控制台完成 |
| 签发模板 | 新建 / 编辑 / 启停 | 只读；模板创建与编辑在 UCM 控制台完成 |
| CA 配置与轮换 | 本地模拟 | 只读 / 禁用；请在 UCM 控制台配置或轮换 CA |
| 自动续期策略 | 本地模拟运行 | 禁用；请使用 UCM 的自动续期（Auto-Renewal）功能，本页仅显示到期提醒 |
| OCSP 查询 | 本地模拟响应 | 本工作台不提供本地模拟；请使用 UCM 控制台或 OCSP 客户端 |
| 审计日志 | 本地记录与 CSV 导出 | 同步 UCM 最近 200 条真实审计；CSV 仍可导出当前展示结果 |

## 证书工作台

- 左侧导航按「默认钥匙串 / 系统钥匙串 / 证书颁发机构 / 智能列表」分组，可展开折叠并实时显示计数；UCM 模式下 CA 证书与终端证书一同展示。
- 单击证书在预览区展示名称、Subject、Issuer、序列号、有效期、信任状态、类型、钥匙串与警告；多选时展示批量摘要与操作。
- 数据表支持排序、搜索、按信任状态 / 类型 / 钥匙串筛选、列显示控制与紧凑 / 舒适密度；支持单选、Shift 连选、⌘ / Ctrl 多选、表头全选、键盘导航与右键菜单。
- 证书详情提供五个页签：
  - **概览**：Subject / Issuer、序列号、SHA-256 指纹、签名 / 公钥算法、有效期、SAN、Basic Constraints、Key Usage 与 EKU。
  - **证书链**：Root CA → Intermediate CA → 终端证书的可折叠树，可切换到链上其他证书。
  - **扩展信息**：X.509 v3 扩展列表（名称、OID、关键性、值）；可切换查看 ASN.1 与 PEM 并复制。UCM 模式下 ASN.1 与公钥由服务端 OpenSSL 解析真实证书。
  - **信任设置**：SSL/TLS、S/MIME、代码签名、客户端认证与自定义策略；本地演示可编辑，UCM 模式只读并展示链评估。
  - **密钥信息**：公钥算法、长度、用途、关联状态、存储、保护方式、版本、公钥指纹与公钥 PEM。不展示、不导出私钥。
- **证书控制**：导出、续期 / 重新签发（本地演示）、吊销、验证证书链。UCM 模式下续期沿用现有密钥，已吊销证书需通过「签发新证书」重新签发。
- 动态右键菜单按对象类型与选中数量变化；CA、密钥、模板也有各自的上下文菜单。

## CA 管理、密钥、审计与自动续期

- **CA 管理**：受管 CA 与外部只读信任锚的层级树；CA 详情包含概览、签发记录、CRL 与 OCSP、配置四个页签；提供模板与 CRL / OCSP 总览。UCM 模式下支持新建根 CA / 中间 CA、签发与生成 CRL；模板、CA 配置、CA 轮换和 OCSP 查询为只读或禁用。
- **密钥库**：列表与详情检查器，搜索、状态与范围筛选；UCM 模式下展示从 UCM 同步的密钥元数据与公开公钥，生成、锁定与轮换不可用。
- **审计日志**：按类别、结果、来源与关键词筛选，展开详情，导出带 BOM 的 CSV；UCM 模式展示同步到的最近 200 条 UCM 审计。
- **自动续期**：本地演示提供策略列表、启停、编辑、立即运行与运行全部；UCM 模式下页面只读，并显示同步证书中的到期提醒。
- **偏好设置**：主题、密度、重置演示数据；UCM 模式下不会重置 UCM 数据，返回本地演示后可继续管理演示数据。

## 后端连接与安全

- 连接配置由**服务端网关**保存于 `server/.data/backend.json`（权限 0600，目录已加入 `.gitignore`）。浏览器只接收脱敏后的配置：是否已保存 API Key / 密码、地址、认证方式等；密钥不会返回到浏览器。
- API Key 通过 `X-API-Key` 发送；用户名 / 密码模式由网关登录 UCM 并处理会话与 CSRF。**不支持交互式双因素认证**，启用 2FA 的账号请使用 API Key。首次登录必须修改初始密码，否则密码模式会给出明确错误。
- 网关只请求 UCM 的公开 API：证书签发、续期、吊销、CRL、CA 创建、审计、列表、详情、导出（无 `include_key`）与验证所需公开链。**不会调用任何带私钥的导出接口**。
- UCM 模式导出白名单为 PEM、DER、PKCS#7；PKCS#12 在服务端和界面均被拒绝。
- 默认关闭 TLS 校验仅适用于本机自签名 UCM；生产环境请在 UCM 配置受信任证书，开启「校验 TLS 证书」，必要时通过 `NODE_EXTRA_CA_CERTS` 信任私有 CA。
- 网关默认绑定 `127.0.0.1`，不提供多用户鉴权。请勿直接暴露到公网。
- 操作若被 UCM 策略置为「待审批」，网关会返回明确错误；本工作台不实现 UCM 审批流。

### 服务端 API 摘要

| 方法与路径 | 作用 |
| --- | --- |
| `GET /api/health` | 网关健康检查与当前后端概览 |
| `GET /api/backend/config`、`PUT /api/backend/config` | 读取（脱敏）/ 保存后端类型、地址、认证、TLS 与超时 |
| `POST /api/backend/test` | 使用表单值测试连接（不保存） |
| `GET /api/backend/snapshot` | 拉取并规范化 UCM 的 CA、证书、模板、CRL、审计与密钥元数据 |
| `POST /api/backend/certificates` | 由 UCM 签发证书 |
| `POST /api/backend/certificates/:id/renew` | 由 UCM 续期 |
| `POST /api/backend/certificates/:id/revoke` | 由 UCM 吊销 |
| `GET /api/backend/certificates/:id/export`（`format=pem`、`der` 或 `p7b`） | 导出公开证书或证书链 |
| `POST /api/backend/certificates/:id/verify` | OpenSSL + UCM 状态验证 |
| `POST /api/backend/cas` | 在 UCM 创建根 CA / 中间 CA |
| `POST /api/backend/cas/:id/crl/regenerate` | 由 UCM 重新生成 CRL |

## 键盘快捷键

macOS 使用 ⌘，Windows / Linux 使用 Ctrl。

| 范围 | 快捷键 | 操作 |
| --- | --- | --- |
| 全局 | ⌘ / Ctrl + F、/ | 聚焦搜索（其他视图会先返回证书库） |
| 全局 | ⌘ / Ctrl + I | 显示 / 隐藏证书信息预览 |
| 全局 | ⌘ / Ctrl + N | 新建：证书 / 密钥 / 策略随当前视图切换；UCM 模式下密钥与策略入口会提示由 UCM 管理 |
| 全局 | ? | 打开快捷键帮助 |
| 全局 | Esc | 关闭弹层或对话框；详情页返回列表 |
| 证书列表 | ↑ / ↓、Home / End、PageUp / PageDown | 移动或翻页选择 |
| 证书列表 | Shift + ↑ / ↓ 或 Shift + 单击 | 连续范围选择 |
| 证书列表 | ⌘ / Ctrl + 单击、⌘ / Ctrl + A | 多项选择 / 全选当前列表 |
| 证书列表 | Enter、双击 | 打开证书详情 |
| 证书列表 | 右键 | 打开与对象类型相关的上下文菜单 |
| 详情页 | ← / →（页签聚焦时） | 在五个详情页签之间切换 |

> macOS 上 Control + 单击会被系统识别为右键；多选请使用 ⌘ + 单击。

## 初始演示数据与本地存储

- 25 张证书（8 张 CA 证书与 17 张终端实体证书），8 个 CA（5 个受管、3 个外部只读），4 个签发模板、22 条密钥记录、3 条自动续期策略与 14 条初始审计记录。
- 种子数据基于当前时间相对生成；可在「偏好设置 → 重置演示数据」中恢复。

本地存储键：

- `aegis-pki-data-v1`：本地演示 PKI 数据
- `aegis-backend-mode`：当前使用的是 `demo` 还是 `remote`（UCM）
- `aegis-backend-config-cache`：脱敏的后端配置缓存，仅用于预填连接表单
- `aegis-theme`、`aegis-density`、`aegis-hidden-columns`、`aegis-preview`：界面偏好

本地演示数据与 UCM 数据相互隔离：连接 UCM 时不会覆盖演示数据，断开后恢复原演示数据。

## 技术栈与目录结构

- Vue 3.5 + `<script setup>` + TypeScript 6 + Vite 8 + Pinia
- lucide-vue-next 图标
- 服务端网关：Node.js 原生模块（`http`、`https`、`fs`），**没有新增服务端 npm 依赖**
- OpenSSL：可选；用于 ASN.1 文本、公钥 PEM 与证书链验签。没有 OpenSSL 时，同步、签发、吊销与 CRL 仍可工作，只是 ASN.1 / 公钥展示和密码学验签会提示不可用

```text
server/
  index.mjs        网关 HTTP 服务、路由、静态文件与错误处理
  config.mjs       服务端配置读写、校验与脱敏
  ucm.mjs          UCM API v2 客户端、认证（API Key / 密码会话 + CSRF）与请求构造
  normalize.mjs    UCM 数据 → AppData 快照规范化（不读取私钥）
  verify.mjs       基于 UCM 链与 OpenSSL 的证书验证
  crypto.mjs       OpenSSL 解析与验签辅助
  .data/           运行时生成的 backend.json（已忽略）
src/
  App.vue           应用外壳、视图切换、全局快捷键与启动恢复
  main.ts           入口、Pinia 与样式装载
  types.ts          前端领域类型与后端连接类型
  data/seed.ts      本地演示种子数据
  lib/              模拟证书工厂、状态与辅助逻辑、下载与剪贴板
  state/mutations.ts  本地演示领域变更函数
  stores/
    pki.ts          演示 / UCM 快照的数据源、持久化与动作
    backend.ts      后端连接、同步、真实签发 / 续期 / 吊销 / CRL / 导出 / 验证
    ui.ts           视图、选择、筛选、弹窗、通知与主题
  components/       布局、证书、详情、CA、对话框与基础 UI
  pages/            证书工作台、证书详情、CA 管理、密钥库、审计、自动续期、后端连接
  styles/           设计变量与全部页面样式
docker-compose.ucm.yml   UCM 3.x 本地部署（21443 / 21080）
```

## 已知限制

- 当前一次只能连接一个 UCM 环境；快照为按需同步而非实时推送，UCM 控制台或其他客户端的改动需要点击「立即同步」或重新连接。
- UCM 模式不支持导入证书、创建 / 编辑模板、编辑 CA 配置、轮换 CA、本地生成 / 轮换 / 锁定密钥以及本地续期策略；这些入口会禁用并说明原因。
- 不支持 UCM 审批流；需要审批的签发、吊销、续期或 CA 创建会返回明确错误。
- 不实现本地 OCSP 查询；OCSP 请在 UCM 控制台或标准客户端完成。
- 用户名 / 密码认证不支持双因素；UCM 的登录失败锁定同样适用，推荐使用最小权限 API Key。
- 自动续期、模板变更与 CA 配置在 UCM 中维护后，需要重新同步到工作台。
- 本地信任策略不会写入 UCM 或系统信任存储；UCM 模式下信任页为只读。

## 验证

- `pnpm exec eslint src --no-fix` 通过。
- `pnpm run type-check` 通过。
- `pnpm run build` 通过。
- 已使用本机 UCM 3.15（Docker，HTTPS 21443 / HTTP 21080）与 Chromium 完成端到端验证：后端连接与测试、UCM 快照同步、真实签发、详情五页签（ASN.1 / 公钥来自真实证书）、OpenSSL + UCM 验链、PEM / DER / PKCS#7 下载、PKCS#12 被拒绝、续期、两段式吊销、CRL 重新生成、只读页面、错误地址提示、刷新后自动恢复连接、断开并恢复 25 条演示数据。
- UCM 密码模式与 CSRF 写入、错误密码提示已单独验证。
- 演示模式的列表 / 详情 / CA / 密钥 / 审计 / 自动续期 / 密钥生成 / 导入 / 重置等既有流程仍保持可用。
