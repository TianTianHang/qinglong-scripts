// Steam hosts -> Landscape DNS 重定向
// cron "23 0,6,12,18 * * *"
// new Env("Steam Hosts DNS 重定向");

'use strict';

const { runHostsSync } = require('./hosts_sync');

runHostsSync({
  label: 'Steam',
  userAgent: 'qinglong-steam-hosts/1.0',
  sourceEnv: 'STEAM_HOSTS_SOURCE',
  defaultSourceUrl: 'https://cdn.jsdelivr.net/gh/Clov614/SteamHostSync@main/Hosts_steam',
  domainsEnv: 'STEAM_DOMAINS',
  remarkEnv: 'STEAM_RULE_REMARK',
  defaultRemarkPrefix: 'QingLong Steam Hosts',
  targetRemarkProperty: 'steamRemarkPrefix',
}).catch((error) => {
  console.error(`[失败] ${error.message}`);
  process.exitCode = 1;
});
