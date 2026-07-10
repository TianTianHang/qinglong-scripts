// GitHub hosts_single -> Landscape DNS 重定向
// cron "17 0,6,12,18 * * *"
// new Env("GitHub Hosts DNS 重定向");

'use strict';

const { runHostsSync } = require('./hosts_sync');

runHostsSync({
  label: 'GitHub',
  userAgent: 'qinglong-github-hosts/1.0',
  sourceEnv: 'GITHUB_HOSTS_SOURCE',
  defaultSourceUrl: 'https://cdn.jsdelivr.net/gh/ittuann/GitHub-IP-hosts@main/hosts_single',
  domainsEnv: 'GITHUB_DOMAINS',
  remarkEnv: 'LANDSCAPE_RULE_REMARK',
  defaultRemarkPrefix: 'QingLong GitHub Hosts',
  targetRemarkProperty: 'remarkPrefix',
}).catch((error) => {
  console.error(`[失败] ${error.message}`);
  process.exitCode = 1;
});
