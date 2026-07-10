# 青龙 Hosts DNS 重定向

定时读取 [`ittuann/GitHub-IP-hosts`](https://github.com/ittuann/GitHub-IP-hosts) 的 `hosts_single` 订阅，将每个 GitHub 相关域名及其优选 IPv4 同步到 Landscape Router 的 DNS 重定向规则。脚本仅依赖 Node.js 内置模块。

仓库同时提供 Steam hosts 同步任务，读取 [`Clov614/SteamHostSync`](https://github.com/Clov614/SteamHostSync) 的 `Hosts_steam`，并使用独立的规则备注，避免与 GitHub 规则互相影响。

默认订阅地址：

```text
https://cdn.jsdelivr.net/gh/ittuann/GitHub-IP-hosts@main/hosts_single
```

## 青龙配置

在青龙面板的“环境变量”中添加：

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `LANDSCAPE_URL` | 是 | - | 路由 API 地址，例如 `https://192.168.10.1:6443` |
| `LANDSCAPE_USERNAME` | 是 | - | Landscape 登录用户名 |
| `LANDSCAPE_PASSWORD` | 是 | - | Landscape 登录密码 |
| `GITHUB_HOSTS_SOURCE` | 否 | 上面的 jsDelivr 地址 | hosts_single 订阅地址，仅允许 HTTPS |
| `GITHUB_DOMAINS` | 否 | 空 | 只同步指定域名，英文逗号分隔；空表示同步订阅中的全部域名 |
| `LANDSCAPE_RULE_REMARK` | 否 | `QingLong GitHub Hosts` | 脚本管理规则的备注前缀，配置后不要随意修改 |
| `LANDSCAPE_APPLY_FLOWS` | 否 | 空 | 应用的 flow ID，英文逗号分隔 |
| `LANDSCAPE_TLS_VERIFY` | 否 | `false` | 是否校验路由 API 的 TLS 证书；可信证书建议设为 `true` |
| `REQUEST_TIMEOUT_MS` | 否 | `15000` | 订阅和 API 请求超时毫秒数 |

Steam 任务复用上述 Landscape 连接变量，另提供以下配置：

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `STEAM_HOSTS_SOURCE` | 否 | `https://cdn.jsdelivr.net/gh/Clov614/SteamHostSync@main/Hosts_steam` | Steam hosts 订阅地址，仅允许 HTTPS |
| `STEAM_DOMAINS` | 否 | 空 | 只同步指定域名，英文逗号分隔；空表示全部同步 |
| `STEAM_RULE_REMARK` | 否 | `QingLong Steam Hosts` | Steam 规则的备注前缀 |

### 同步多个 Landscape

配置 `LANDSCAPE_TARGETS` 后，脚本会忽略上表中的单路由账号变量。值为 JSON 数组，例如：

```json
[
  {
    "name": "主路由",
    "url": "https://192.168.10.1:6443",
    "username": "admin",
    "password": "主路由密码",
    "tlsVerify": false,
    "applyFlows": []
  },
  {
    "name": "备用路由",
    "url": "https://192.168.20.1:6443",
    "username": "admin",
    "password": "备用路由密码",
    "tlsVerify": false,
    "applyFlows": [0],
    "remarkPrefix": "QingLong GitHub Hosts",
    "steamRemarkPrefix": "QingLong Steam Hosts"
  }
]
```

字段 `name` 仅用于日志；`tlsVerify` 默认为 `false`，`applyFlows` 默认为空数组，`remarkPrefix` 默认为 `QingLong GitHub Hosts`。Steam 任务使用 `steamRemarkPrefix`，未配置时默认为 `QingLong Steam Hosts`。青龙环境变量中应填写单行 JSON。

例如仅同步常用的网页、API、静态资源和下载域名：

```text
GITHUB_DOMAINS=github.com,api.github.com,raw.githubusercontent.com,github.githubassets.com,objects.githubusercontent.com,codeload.github.com
```

## 订阅仓库

仓库发布到 GitHub 或其他 Git 服务后，可以在青龙面板的“订阅管理”中添加：

| 配置项 | 值 |
| --- | --- |
| 名称 | `Landscape GitHub Hosts` |
| 类型 | `公开仓库` |
| 链接 | `https://github.com/TianTianHang/qinglong-scripts.git` |
| 分支 | `main` |
| 定时类型 | `crontab` |
| 定时规则 | `7 3 * * *` |
| 白名单 | `github_fastest_ip.js|steam_hosts_sync.js|hosts_sync.js` |

也可以在青龙容器中通过命令创建仓库拉取任务：

```bash
ql repo 'https://github.com/TianTianHang/qinglong-scripts.git' 'github_fastest_ip.js|steam_hosts_sync.js|hosts_sync.js' '' '' 'main'
```

这里的订阅定时 `7 3 * * *` 只负责每天拉取一次仓库代码。环境变量仍保存在青龙面板中，不应提交到仓库。

## 定时任务

脚本头部已经包含青龙任务元数据：

```javascript
// cron "17 0,6,12,18 * * *"
// new Env("GitHub Hosts DNS 重定向");
```

青龙识别元数据后，业务任务每天在 `00:17`、`06:17`、`12:17`、`18:17` 运行。若当前青龙版本只拉取脚本而未自动创建任务，可手动添加：

```text
task github_fastest_ip.js
```

定时规则：

```text
17 0,6,12,18 * * *
```

Steam 任务命令为 `task steam_hosts_sync.js`，每天在 `00:23`、`06:23`、`12:23`、`18:23` 运行：

```text
23 0,6,12,18 * * *
```

## 同步行为

- 每个订阅域名对应一条 Landscape DNS 重定向规则。
- 规则备注格式为 `QingLong GitHub Hosts: 域名`，用于幂等更新和清理过期域名。
- 订阅解析不足 10 个域名、下载失败或创建规则失败时，不删除现有规则。
- 新增和变化的规则先通过 batch API 创建，成功后再删除旧规则。
- `hosts_single` 提供项目维护者选择的单个 IP，脚本不再执行本地 DoH 查询或二次测速。
- 多个 Landscape 并行同步；其中一个失败不会中止其他目标，但任务最终会返回失败并列出目标名称。

## 本地试运行

```bash
LANDSCAPE_URL='https://192.168.10.1:6443' \
LANDSCAPE_USERNAME='你的用户名' \
LANDSCAPE_PASSWORD='你的密码' \
node github_fastest_ip.js
```

Steam 任务使用相同的 Landscape 登录变量：

```bash
LANDSCAPE_URL='https://192.168.10.1:6443' \
LANDSCAPE_USERNAME='你的用户名' \
LANDSCAPE_PASSWORD='你的密码' \
node steam_hosts_sync.js
```
