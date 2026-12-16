import path from 'node:path';

// explorer.exe loses the #pair= part of a link, so the page opened unconnected. The Windows URL handler passes it on whole.
export function browserCommand(url, platform = process.platform, env = process.env) {
  if (platform === 'win32') return [path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]];
  return [platform === 'darwin' ? 'open' : 'xdg-open', [url]];
}
