
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function browserExecutable(env = process.env, platform = process.platform) {
  const installed = platform === 'win32'
    ? [
        ['ProgramFiles', 'Google', 'Chrome', 'Application', 'chrome.exe'],
        ['ProgramFiles(x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'],
        ['LOCALAPPDATA', 'Google', 'Chrome', 'Application', 'chrome.exe'],
      ].flatMap(([name, ...segments]) => env[name] ? [join(env[name], ...segments)] : [])
    : ['/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const candidates = env.RANGE_FOLIO_CHROMIUM ? [env.RANGE_FOLIO_CHROMIUM] : installed;
  const executable = candidates.find(existsSync);
  if (!executable) throw new Error('请以 RANGE_FOLIO_CHROMIUM 指定本机 Chromium 系浏览器程序。');
  return executable;
}
