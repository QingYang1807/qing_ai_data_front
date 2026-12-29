// Only send the supported share ID and extraction code, never unrelated pasted text.
export function parseQuarkShare(text: string, extractionCode = '') {
  const links = [...text.matchAll(/https:\/\/pan\.quark\.cn\/s\/([a-z0-9]{1,64})(?=[/?#\s，。；：、）】》」』"'<>]|$)(?:\/?\?([^\s，。；、）】》」』"'<>]+))?/gi)];
  if (new Set(links.map(match => match[1])).size !== 1) return null;
  const match = links[0];
  const query = new URLSearchParams(match[2] ?? '');
  const codePattern = /(?:提取码|访问码|密码|passcode)\s*[:：=]?\s*([a-z0-9]{4,12})(?![a-z0-9])/i;
  const pastedCode = text.slice(match.index + match[0].length).match(codePattern)?.[1]
    ?? text.slice(0, match.index).match(codePattern)?.[1];
  const passcode = extractionCode.trim() || query.get('pwd') || query.get('passcode') || pastedCode || '';
  if (passcode && !/^[a-z0-9]{1,32}$/i.test(passcode)) return null;
  return { url: 'https://pan.quark.cn/s/' + match[1], ...(passcode && { passcode }) };
}
