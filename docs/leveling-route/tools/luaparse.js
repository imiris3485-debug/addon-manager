// 아주 작은 Lua 테이블 리터럴 파서(SavedVariables 용). 변수 대입 "Name = { ... }" 을 읽어 JS 객체로 돌려준다.
function parseLua(src) {
  let i = 0;
  const ws = () => { for (;;) { while (i < src.length && /\s/.test(src[i])) i++; if (src.startsWith('--', i)) { while (i < src.length && src[i] !== '\n') i++; } else break; } };
  const str = () => {
    const q = src[i++]; let out = '';
    while (src[i] !== q) { if (src[i] === '\\') { i++; const c = src[i++]; out += c === 'n' ? '\n' : c === 't' ? '\t' : c; } else out += src[i++]; }
    i++; return out;
  };
  const value = () => {
    ws(); const c = src[i];
    if (c === '{') return table();
    if (c === '"' || c === "'") return str();
    const m = /^(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false|nil)/.exec(src.slice(i, i + 40));
    if (!m) throw new Error('파싱 실패 @' + i + ': ' + src.slice(i, i + 30));
    i += m[0].length;
    return m[0] === 'true' ? true : m[0] === 'false' ? false : m[0] === 'nil' ? null : +m[0];
  };
  const table = () => {
    i++; const obj = {}; let idx = 1;
    for (;;) {
      ws();
      if (src[i] === '}') { i++; return obj; }
      let key;
      if (src[i] === '[') { i++; key = value(); ws(); i++; ws(); i++; /* ] = */ obj[key] = value(); }
      else {
        const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(src.slice(i, i + 80));
        if (m) { i += m[0].length; obj[m[1]] = value(); } else { obj[idx++] = value(); }
      }
      ws(); if (src[i] === ',' || src[i] === ';') i++;
    }
  };
  const out = {};
  for (;;) {
    ws(); if (i >= src.length) break;
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(src.slice(i, i + 80));
    if (!m) break;
    i += m[0].length; out[m[1]] = value();
  }
  return out;
}
module.exports = { parseLua };
