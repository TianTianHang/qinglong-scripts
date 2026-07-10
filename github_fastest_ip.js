// GitHub hosts_single -> Landscape DNS 重定向
// cron "17 0,6,12,18 * * *"
// new Env("GitHub Hosts DNS 重定向");

'use strict';

const https = require('node:https');
const net = require('node:net');

const config = {
  sourceUrl: env(
    'GITHUB_HOSTS_SOURCE',
    'https://cdn.jsdelivr.net/gh/ittuann/GitHub-IP-hosts@main/hosts_single',
  ),
  domains: csvEnv('GITHUB_DOMAINS'),
  timeoutMs: positiveIntEnv('REQUEST_TIMEOUT_MS', 15000),
  targets: parseTargets(),
};

async function main() {
  validateConfig();

  console.log(`[订阅] ${config.sourceUrl}`);
  const hostsText = await fetchText(config.sourceUrl, { timeoutMs: config.timeoutMs });
  const allRecords = parseHosts(hostsText);
  if (allRecords.size < 10) {
    throw new Error(`订阅仅解析到 ${allRecords.size} 个域名，拒绝更新并保留现有规则`);
  }

  const records = filterRecords(allRecords, config.domains);
  if (!records.size) throw new Error('域名筛选后没有可同步的记录，保留现有规则');
  console.log(`[订阅] 解析 ${allRecords.size} 个域名，本次同步 ${records.size} 个`);

  const results = await Promise.allSettled(config.targets.map(async (target) => {
    console.log(`[${target.name}] 开始同步 ${target.url}`);
    const token = await login(target);
    await syncRedirectRules(target, token, records);
  }));
  const failures = results
    .map((result, index) => ({ result, target: config.targets[index] }))
    .filter(({ result }) => result.status === 'rejected');
  for (const { result, target } of failures) {
    console.error(`[${target.name}] 同步失败: ${result.reason.message}`);
  }
  if (failures.length) throw new Error(`${failures.length}/${config.targets.length} 个 Landscape 同步失败`);
}

function parseHosts(text) {
  const records = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    if (!line) continue;
    const [ip, domain, ...extra] = line.split(/\s+/);
    if (extra.length || net.isIP(ip) !== 4 || !isDomain(domain)) {
      console.warn(`[订阅] 忽略无效行: ${rawLine.slice(0, 160)}`);
      continue;
    }
    records.set(domain.toLowerCase(), ip);
  }
  return records;
}

function filterRecords(records, domains) {
  if (!domains.length) return records;
  const selected = new Map();
  for (const domain of domains) {
    const normalized = domain.toLowerCase();
    const ip = records.get(normalized);
    if (ip) selected.set(normalized, ip);
    else console.warn(`[订阅] 未找到配置域名: ${domain}`);
  }
  return selected;
}

async function login(target) {
  const response = await routerRequest(target, '/api/auth/login', {
    method: 'POST',
    body: { username: target.username, password: target.password },
  });
  if (!response.data?.success || !response.data.token) throw new Error('登录成功但响应中没有 token');
  return response.data.token;
}

async function syncRedirectRules(target, token, records) {
  const response = await routerRequest(target, '/api/v1/dns/redirects', { token });
  const currentRules = Array.isArray(response.data) ? response.data : [];
  const ownedRules = currentRules.filter((rule) => isOwnedRule(target, rule));
  const ownedByRemark = groupBy(ownedRules, (rule) => rule.remark);

  const desiredRules = [...records].map(([domain, ip]) => buildRule(target, domain, ip));
  const toCreate = [];
  const keepIds = new Set();

  for (const desired of desiredRules) {
    const candidates = ownedByRemark.get(desired.remark) || [];
    const matching = candidates.find((rule) => ruleMatches(rule, desired));
    if (matching?.id) keepIds.add(matching.id);
    else toCreate.push(desired);
  }

  if (toCreate.length) {
    await routerRequest(target, '/api/v1/dns/redirects/batch', {
      method: 'POST', token, body: toCreate,
    });
    console.log(`[${target.name}] 已创建 ${toCreate.length} 条新增或变化规则`);
  }

  const desiredRemarks = new Set(desiredRules.map((rule) => rule.remark));
  const toDelete = ownedRules.filter((rule) => {
    if (!rule.id || keepIds.has(rule.id)) return false;
    return !desiredRemarks.has(rule.remark) || toCreate.some((item) => item.remark === rule.remark)
      || (ownedByRemark.get(rule.remark)?.length || 0) > 1;
  });

  for (const rule of toDelete) {
    await routerRequest(target, `/api/v1/dns/redirects/${encodeURIComponent(rule.id)}`, {
      method: 'DELETE', token,
    });
  }
  if (toDelete.length) console.log(`[${target.name}] 已删除 ${toDelete.length} 条旧规则`);
  if (!toCreate.length && !toDelete.length) console.log(`[${target.name}] 所有规则已是最新，无需更新`);
  console.log(`[${target.name}] 完成，当前管理 ${desiredRules.length} 个 GitHub 域名`);
}

function buildRule(target, domain, ip) {
  return {
    remark: `${target.remarkPrefix}: ${domain}`,
    enable: true,
    match_rules: [{ t: 'config', match_type: 'full', value: domain }],
    answer_mode: 'static_ips',
    result_info: [ip],
    apply_flows: target.applyFlows,
  };
}

function isOwnedRule(target, rule) {
  return typeof rule.remark === 'string' && rule.remark.startsWith(`${target.remarkPrefix}: `);
}

function ruleMatches(current, desired) {
  return current.enable === desired.enable
    && current.answer_mode === desired.answer_mode
    && sameJson(current.match_rules, desired.match_rules)
    && sameJson(current.result_info, desired.result_info)
    && sameJson(current.apply_flows, desired.apply_flows);
}

function routerRequest(target, path, options = {}) {
  return fetchJson(`${target.url}${path}`, {
    ...options,
    rejectUnauthorized: target.tlsVerify,
    timeoutMs: config.timeoutMs,
  });
}

async function fetchJson(url, options = {}) {
  const response = await request(url, options);
  let parsed;
  try { parsed = response.text ? JSON.parse(response.text) : {}; } catch { parsed = null; }
  if (parsed === null) throw new Error(`${response.url.pathname} 返回了非 JSON 响应`);
  if (parsed.error_id) throw new Error(`${parsed.error_id}: ${parsed.message || 'API 请求失败'}`);
  return parsed;
}

async function fetchText(url, options = {}, redirects = 0) {
  const response = await request(url, options, true);
  if (response.redirect) {
    if (redirects >= 3) throw new Error('订阅地址重定向次数过多');
    return fetchText(new URL(response.redirect, response.url).toString(), options, redirects + 1);
  }
  return response.text;
}

function request(url, options = {}, allowRedirect = false) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (target.protocol !== 'https:') return reject(new Error(`只允许 HTTPS 地址: ${target}`));
    const body = options.body === undefined ? null : JSON.stringify(options.body);
    const req = https.request(target, {
      method: options.method || 'GET',
      rejectUnauthorized: options.rejectUnauthorized !== false,
      timeout: options.timeoutMs,
      headers: {
        accept: allowRedirect ? 'text/plain' : 'application/json',
        'user-agent': 'qinglong-github-hosts/1.0',
        ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (allowRedirect && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve({ text, url: target, redirect: res.headers.location });
          return;
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          let message = text.slice(0, 300) || '无响应内容';
          try { message = JSON.parse(text).message || message; } catch {}
          reject(new Error(`${options.method || 'GET'} ${target.pathname} 返回 HTTP ${res.statusCode}: ${message}`));
          return;
        }
        resolve({ text, url: target });
      });
    });
    req.on('timeout', () => req.destroy(new Error(`${target.hostname} 请求超时`)));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function validateConfig() {
  if (!config.targets.length) throw new Error('至少需要配置一个 Landscape');
  for (const target of config.targets) {
    if (!target.name || !target.url || !target.username || !target.password) {
      throw new Error('每个 Landscape 必须配置 name、url、username、password');
    }
    if (!Array.isArray(target.applyFlows)
      || target.applyFlows.some((value) => !Number.isInteger(value) || value < 0)) {
      throw new Error(`${target.name} 的 applyFlows 必须是非负整数数组`);
    }
  }
}

function parseTargets() {
  const raw = process.env.LANDSCAPE_TARGETS?.trim();
  if (!raw) {
    return [{
      name: env('LANDSCAPE_NAME', 'landscape'),
      url: trimSlash(env('LANDSCAPE_URL')),
      username: env('LANDSCAPE_USERNAME'),
      password: env('LANDSCAPE_PASSWORD'),
      tlsVerify: boolEnv('LANDSCAPE_TLS_VERIFY', false),
      applyFlows: csvEnv('LANDSCAPE_APPLY_FLOWS').map(Number),
      remarkPrefix: env('LANDSCAPE_RULE_REMARK', 'QingLong GitHub Hosts'),
    }];
  }

  let values;
  try { values = JSON.parse(raw); } catch (error) {
    throw new Error(`LANDSCAPE_TARGETS 不是有效 JSON: ${error.message}`);
  }
  if (!Array.isArray(values)) throw new Error('LANDSCAPE_TARGETS 必须是 JSON 数组');
  return values.map((value, index) => ({
    name: String(value.name || `landscape-${index + 1}`).trim(),
    url: trimSlash(String(value.url || '').trim()),
    username: String(value.username || '').trim(),
    password: String(value.password || ''),
    tlsVerify: value.tlsVerify === true,
    applyFlows: Array.isArray(value.applyFlows ?? [])
      ? (value.applyFlows ?? []).map(Number)
      : value.applyFlows,
    remarkPrefix: String(value.remarkPrefix || 'QingLong GitHub Hosts').trim(),
  }));
}

function isDomain(value) {
  return typeof value === 'string' && value.length <= 253
    && /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value);
}

function groupBy(items, keyFn) {
  const result = new Map();
  for (const item of items) {
    const key = keyFn(item);
    result.set(key, [...(result.get(key) || []), item]);
  }
  return result;
}

function env(name, fallback = '') { return process.env[name]?.trim() || fallback; }
function csvEnv(name) {
  return (process.env[name] || '').split(',').map((item) => item.trim()).filter(Boolean);
}
function boolEnv(name, fallback) {
  const raw = process.env[name];
  return raw === undefined ? fallback : /^(1|true|yes)$/i.test(raw);
}
function positiveIntEnv(name, fallback) {
  const value = Number.parseInt(process.env[name] || String(fallback), 10);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} 必须是正整数`);
  return value;
}
function trimSlash(value) { return value.replace(/\/+$/, ''); }
function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

main().catch((error) => {
  console.error(`[失败] ${error.message}`);
  process.exitCode = 1;
});
