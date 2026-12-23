/* ==========================================================================
   StudyHub Local C99 IDE & Split-Output Self-Tester
   - Zero external CDN dependencies (100% static / offline / file:/// ready)
   - Powered by vendored tyfkda/xcc WebAssembly C99 compiler (MIT License)
   - Blob Web Worker execution with timeout protection & 64 KB output cap
   - Automatic main-thread fallback if Worker is blocked (e.g. strict sandbox)
   - Unified StudyHub Endfield industrial minimalist UI (light / eye / dark)
   ========================================================================== */
(function (global) {
  'use strict';

  const DRAFTS_KEY = 'studyhub_c_ide_drafts_v1';
  const COMPILE_TIMEOUT_MS = 8000;
  const RUN_TIMEOUT_MS = 4000;
  const MAX_OUT_BYTES = 65536;

  // Resolve shared/wcc/wcc-bundle.js relative to this script's own URL
  const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
  const BUNDLE_URL = SCRIPT_SRC
    ? new URL('wcc/wcc-bundle.js', SCRIPT_SRC).href
    : '../shared/wcc/wcc-bundle.js';

  const DEFAULT_STARTER = `#include <stdio.h>

int main(void) {
    /* 在此编写或粘贴你的 C99 代码 */

    return 0;
}
`;

  // Inline 1.8px stroke SVG icons (no emojis)
  const ICONS = {
    play: '<svg class="cide-ic" viewBox="0 0 24 24" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/></svg>',
    code: '<svg class="cide-ic" viewBox="0 0 24 24" aria-hidden="true"><polyline points="8 7 3 12 8 17"/><polyline points="16 7 21 12 16 17"/><line x1="14" y1="4" x2="10" y2="20"/></svg>',
    tpl: '<svg class="cide-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="14 3 14 9 20 9"/></svg>',
    reset: '<svg class="cide-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/></svg>',
    term: '<svg class="cide-ic" viewBox="0 0 24 24" aria-hidden="true"><polyline points="5 8 10 12 5 16"/><line x1="12" y1="16" x2="19" y2="16"/></svg>',
    check: '<svg class="cide-ic" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
    alert: '<svg class="cide-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20L12 3z"/><line x1="12" y1="10" x2="12" y2="14"/><circle cx="12" cy="17.2" r="0.8" fill="currentColor" stroke="none"/></svg>'
  };

  /* ------------------------------------------------------------------------
     1. Scoped Endfield UI CSS (inherits light / eye / dark theme CSS vars)
     ------------------------------------------------------------------------ */
  function injectStyles() {
    if (document.getElementById('studyhub-c-ide-styles')) return;
    const style = document.createElement('style');
    style.id = 'studyhub-c-ide-styles';
    style.textContent = `
.cide-root {
  border: 1px solid var(--border-strong, var(--border, #c8c6bd));
  border-top: 3px solid var(--signal, var(--yellow, #ffdb00));
  background: var(--surface, #fffefa);
  color: var(--text, #151719);
  font-family: var(--sans, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  margin: 0;
  border-radius: 0;
}
.cide-root * { box-sizing: border-box; }
.cide-ic {
  width: 13px; height: 13px; flex-shrink: 0;
  fill: none; stroke: currentColor; stroke-width: 1.8;
  stroke-linecap: square; stroke-linejoin: miter;
}
.cide-bar {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; flex-wrap: wrap;
  padding: 8px 12px;
  background: #17181a; color: #f3f1ea;
  border-bottom: 1px solid #2c2e33;
}
.cide-bar-left {
  display: inline-flex; align-items: center; gap: 8px; min-width: 0;
}
.cide-mark { width: 3px; height: 14px; background: #ffdb00; flex-shrink: 0; }
.cide-label {
  font-family: var(--mono, ui-monospace, Consolas, monospace);
  font-size: 11px; font-weight: 700; letter-spacing: 0.7px;
  color: #f3f1ea; white-space: nowrap;
}
.cide-status {
  font-family: var(--mono, ui-monospace, Consolas, monospace);
  font-size: 10.5px; color: #9fa3a9;
  padding: 1px 6px; border: 1px solid #35383e; background: #222428;
  white-space: nowrap;
}
.cide-status.ready { color: #7ae5a8; border-color: #2f5b43; }
.cide-status.busy { color: #ffdb00; border-color: #6b5f19; }
.cide-status.err { color: #ff9c90; border-color: #6d342d; }

.cide-actions {
  display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
}
.cide-btn {
  display: inline-flex; align-items: center; gap: 4px;
  height: 28px; padding: 0 9px;
  border: 1px solid #393c42; background: #232529; color: #dedcd4;
  font-size: 11.5px; font-weight: 600; cursor: pointer;
  border-radius: 0; white-space: nowrap;
  transition: border-color .14s, color .14s, background .14s;
}
.cide-btn:hover:not(:disabled) { border-color: #ffdb00; color: #ffffff; }
.cide-btn:disabled { opacity: .48; cursor: not-allowed; }
.cide-run-btn {
  display: inline-flex; align-items: center; gap: 5px;
  height: 28px; padding: 0 13px 0 11px;
  border: 0; background: #ffdb00; color: #171819;
  font-size: 12px; font-weight: 800; cursor: pointer;
  border-radius: 0; white-space: nowrap;
  clip-path: polygon(0 0, calc(100% - 6px) 0, 100% 6px, 100% 100%, 0 100%);
  transition: filter .14s;
}
.cide-run-btn:hover:not(:disabled) { filter: brightness(.92); }
.cide-run-btn:disabled { opacity: .55; cursor: wait; }

.cide-editor-wrap {
  display: grid; grid-template-columns: 42px minmax(0, 1fr);
  height: 260px; min-height: 160px; max-height: 520px;
  resize: vertical; overflow: hidden;
  border-bottom: 1px solid var(--border, #dfded7);
  background: var(--bg, #f4f2ec);
}
.cide-gutter {
  margin: 0; padding: 10px 6px 10px 4px; height: 100%;
  text-align: right; user-select: none; overflow: hidden;
  font-family: var(--mono, ui-monospace, Consolas, monospace);
  font-size: 13px; line-height: 1.55;
  color: var(--muted, #83898d);
  background: var(--surface-2, #edece6);
  border-right: 1px solid var(--border, #dfded7);
}
.cide-code {
  width: 100%; height: 100%; min-height: 0; resize: none;
  margin: 0; padding: 10px 12px; border: 0; outline: none;
  font-family: var(--mono, ui-monospace, Consolas, monospace);
  font-size: 13px; line-height: 1.55; tab-size: 4;
  background: var(--surface, #fffefa);
  color: var(--text, #151719);
  white-space: pre; overflow-x: auto; overflow-y: auto;
}
.cide-code:focus {
  box-shadow: inset 2px 0 0 var(--signal, #ffdb00);
}

.cide-stdin-wrap {
  padding: 9px 12px 10px;
  background: var(--surface-2, #edece6);
  border-bottom: 1px solid var(--border, #dfded7);
}
.cide-stdin-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; flex-wrap: wrap; margin-bottom: 6px;
}
.cide-stdin-title {
  display: inline-flex; align-items: center; gap: 5px;
  font-family: var(--mono, ui-monospace, Consolas, monospace);
  font-size: 11px; font-weight: 700; color: var(--text-soft, #454a4d);
}
.cide-stdin-btns { display: flex; gap: 5px; }
.cide-mini-btn {
  padding: 2px 8px; font-size: 11px; font-weight: 600; cursor: pointer;
  border: 1px solid var(--border-strong, #c8c6bd);
  background: var(--surface, #fffefa); color: var(--text-soft, #454a4d);
  border-radius: 0;
}
.cide-mini-btn:hover { border-color: var(--text, #151719); color: var(--text, #151719); }
.cide-stdin {
  width: 100%; min-height: 46px; max-height: 160px; resize: vertical;
  padding: 7px 9px; border: 1px solid var(--border-strong, #c8c6bd);
  border-radius: 0; outline: none;
  background: var(--surface, #fffefa); color: var(--text, #151719);
  font-family: var(--mono, ui-monospace, Consolas, monospace);
  font-size: 12.5px; line-height: 1.45;
}
.cide-stdin:focus { border-color: var(--text, #151719); }

.cide-results { display: none; padding: 11px 12px 12px; background: var(--surface, #fffefa); }
.cide-results.open { display: block; }

.cide-verdict {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; flex-wrap: wrap;
  padding: 7px 10px; margin-bottom: 10px;
  border: 1px solid var(--border, #dfded7);
  border-left: 3px solid var(--border-strong, #c8c6bd);
  background: var(--bg, #f4f2ec);
  font-size: 12.5px;
}
.cide-verdict-main { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; }
.cide-verdict-meta {
  font-family: var(--mono, ui-monospace, Consolas, monospace);
  font-size: 11px; color: var(--muted, #606669);
}
.cide-verdict.v-exact {
  border-color: var(--ok-border, #a9d5b8); border-left-color: var(--ok, #287447);
  background: var(--ok-bg, #eaf4ee); color: var(--ok, #287447);
}
.cide-verdict.v-core {
  border-color: #d6c278; border-left-color: var(--signal, #ffdb00);
  background: #fbf5e2; color: #7a5c00;
}
[data-theme="eye"] .cide-verdict.v-core { background: #f1eed8; color: #6c5409; border-color: #cfc48a; }
[data-theme="dark"] .cide-verdict.v-core { background: #362d14; color: #f8d86b; border-color: #6b5620; }
.cide-verdict.v-diff, .cide-verdict.v-err {
  border-color: rgba(181,53,40,.35); border-left-color: var(--danger, #b53528);
  background: var(--danger-bg, #faecea); color: var(--danger, #b53528);
}

.cide-split {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px;
}
.cide-pane {
  border: 1px solid var(--border-strong, #c8c6bd);
  background: var(--bg, #f4f2ec);
  display: flex; flex-direction: column; min-width: 0;
}
.cide-pane-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: 6px; padding: 6px 10px;
  font-size: 11.5px; font-weight: 700;
  border-bottom: 1px solid var(--border, #dfded7);
  background: var(--surface-2, #edece6);
  color: var(--text, #151719);
}
.cide-pane-tag {
  font-family: var(--mono, ui-monospace, Consolas, monospace);
  font-size: 10px; font-weight: 700; padding: 1px 5px;
  border: 1px solid var(--border-strong, #c8c6bd);
  color: var(--muted, #606669); background: var(--surface, #fffefa);
}
.cide-pane.user-err .cide-pane-head { color: var(--danger, #b53528); }
.cide-pane.user-ok .cide-pane-head { border-left: 3px solid var(--ok, #287447); }
.cide-pane.ref-pane .cide-pane-head { border-left: 3px solid var(--signal, #ffdb00); }
.cide-out {
  margin: 0; padding: 10px 11px; min-height: 76px; max-height: 260px;
  overflow: auto; white-space: pre-wrap; word-break: break-word;
  font-family: var(--mono, ui-monospace, Consolas, monospace);
  font-size: 12.5px; line-height: 1.5;
  color: var(--text, #151719);
}
.cide-out.is-empty { color: var(--muted, #83898d); font-style: italic; }
.cide-out.is-err { color: var(--danger, #b53528); }
.cide-foot-hint {
  margin-top: 8px; font-size: 11px; color: var(--muted, #83898d);
  display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap;
}
.ide-drawer-body, .ide-fold-bd { padding: 10px !important; }
@media (max-width: 760px) {
  .cide-split { grid-template-columns: 1fr; }
  .cide-bar { padding: 8px 10px; }
  .cide-code, .cide-gutter { font-size: 12.5px; }
  .cide-editor-wrap { grid-template-columns: 36px minmax(0, 1fr); height: 220px; }
}
`;
    document.head.appendChild(style);
  }

  /* ------------------------------------------------------------------------
     2. Draft Storage (sandbox-safe localStorage)
     ------------------------------------------------------------------------ */
  function readDrafts() {
    try {
      const raw = localStorage.getItem(DRAFTS_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === 'object' ? obj : {};
    } catch (_) {
      return {};
    }
  }
  function saveDraft(id, code) {
    try {
      const all = readDrafts();
      if (code === null) delete all[id];
      else all[id] = code;
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
    } catch (_) {}
  }

  /* ------------------------------------------------------------------------
     3. Lazy Bundle Loader (works on https://, http://, and file:///)
     ------------------------------------------------------------------------ */
  let bundlePromise = null;
  function ensureBundle() {
    if (global.__STUDYHUB_WCC_BUNDLE__) return Promise.resolve(global.__STUDYHUB_WCC_BUNDLE__);
    if (bundlePromise) return bundlePromise;
    bundlePromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = BUNDLE_URL;
      s.async = true;
      s.onload = () => {
        if (global.__STUDYHUB_WCC_BUNDLE__) resolve(global.__STUDYHUB_WCC_BUNDLE__);
        else {
          bundlePromise = null;
          reject(new Error('编译器包已加载，但未找到 __STUDYHUB_WCC_BUNDLE__'));
        }
      };
      s.onerror = () => {
        bundlePromise = null;
        reject(new Error('无法加载本地编译器 wcc-bundle.js（请确认 shared/wcc/wcc-bundle.js 存在）'));
      };
      document.head.appendChild(s);
    });
    return bundlePromise;
  }

  /* ------------------------------------------------------------------------
     4. Core WASM Runner Source (shared by Blob Worker & main-thread fallback)
     ------------------------------------------------------------------------ */
  function createRunnerEngine(bundle) {
    const MAX_OUT = 65536;
    const enc = new TextEncoder();
    const dec = new TextDecoder('utf-8');
    class ExitErr extends Error { constructor(c) { super('exit ' + c); this.code = c; } }

    const b64 = bundle.ccWasmBase64;
    const binStr = atob(b64);
    const ccBuf = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) ccBuf[i] = binStr.charCodeAt(i);

    const baseFiles = {};
    (function loadTree(prefix, node) {
      for (const k in node) {
        if (!Object.prototype.hasOwnProperty.call(node, k)) continue;
        const np = prefix + '/' + k;
        const v = node[k];
        if (typeof v === 'string') baseFiles[np] = enc.encode(v);
        else loadTree(np, v);
      }
    })('', bundle.libs);

    const wasmCache = new Map();

    function joinChunks(chunks) {
      let total = 0;
      for (let i = 0; i < chunks.length; i++) total += chunks[i].length;
      const out = new Uint8Array(total);
      let off = 0;
      for (let i = 0; i < chunks.length; i++) {
        out.set(chunks[i], off);
        off += chunks[i].length;
      }
      return dec.decode(out);
    }

    async function execWasm(wasmBytes, files, args, isUser, stdinStr) {
      const fds = ['stdin', 'stdout', 'stderr'];
      let memory = null;
      const cwd = '/home/wasm';
      const abs = p => (p && p[0] === '/') ? p : cwd + '/' + p;
      const outChunks = [];
      const errChunks = [];
      let outBytes = 0;
      let truncated = false;
      const inBytes = enc.encode(stdinStr || '');
      let inPos = 0;

      const decodeCStr = (ptr) => {
        const mem = new Uint8Array(memory.buffer, ptr);
        let i = 0;
        while (mem[i] !== 0) i++;
        return dec.decode(mem.subarray(0, i));
      };
      const commit = (fd) => {
        const d = fds[fd];
        if (!d || typeof d === 'string' || !d.write || !d.write.length) return;
        const o = new Uint8Array(d.writeTotal);
        let off = 0;
        for (let i = 0; i < d.write.length; i++) {
          o.set(d.write[i], off);
          off += d.write[i].length;
        }
        if (d.absPath) files[d.absPath] = o;
        else d.written = o;
        d.write = [];
        d.writeTotal = 0;
      };
      const pushOut = (src, target) => {
        if (target === outChunks && isUser) {
          if (outBytes >= MAX_OUT) { truncated = true; return; }
          const avail = MAX_OUT - outBytes;
          if (src.length > avail) {
            target.push(src.subarray(0, avail));
            outBytes += avail;
            truncated = true;
            return;
          }
          outBytes += src.length;
        }
        target.push(src);
      };

      const encArgs = args.map(a => enc.encode(a));
      const totalArgsBytes = encArgs.reduce((s, a) => s + a.length + 1, 0);

      const { instance } = await WebAssembly.instantiate(wasmBytes, {
        c: {
          args_sizes_get: (a, b) => {
            new Uint32Array(memory.buffer, a, 1)[0] = encArgs.length;
            new Uint32Array(memory.buffer, b, 1)[0] = totalArgsBytes;
          },
          args_get: (a, b) => {
            const av = new Uint32Array(memory.buffer, a, encArgs.length);
            const bf = new Uint8Array(memory.buffer, b, totalArgsBytes);
            let s = 0;
            for (let i = 0; i < encArgs.length; i++) {
              av[i] = b + s;
              bf.set(encArgs[i], s);
              bf[s + encArgs[i].length] = 0;
              s += encArgs[i].length + 1;
            }
          },
          read: (fd, ptr, len) => {
            const dst = new Uint8Array(memory.buffer, ptr, len);
            if (fd === 0) {
              if (!isUser || inPos >= inBytes.length) return 0;
              const n = Math.min(len, inBytes.length - inPos);
              dst.set(inBytes.subarray(inPos, inPos + n));
              inPos += n;
              return n;
            }
            const d = fds[fd];
            if (!d || typeof d === 'string') return 0;
            const src = d.absPath ? files[d.absPath] : d.written;
            if (!src || d.rp >= src.length) return 0;
            const n = Math.min(len, src.length - d.rp);
            dst.set(src.subarray(d.rp, d.rp + n));
            d.rp += n;
            return n;
          },
          write: (fd, ptr, len) => {
            const src = new Uint8Array(memory.buffer, ptr, len).slice(0);
            if (fd === 1) { pushOut(src, isUser ? outChunks : errChunks); return len; }
            if (fd === 2) { errChunks.push(src); return len; }
            const d = fds[fd];
            if (!d || typeof d === 'string') return 0;
            d.write.push(src);
            d.writeTotal += len;
            return len;
          },
          open: (pp, fl) => {
            if (!pp) return -1;
            const p = abs(decodeCStr(pp));
            if ((fl & 3) === 0 && !(p in files)) return -1;
            let fd = fds.indexOf(null);
            if (fd === -1) { fd = fds.length; fds.push(null); }
            const d = { absPath: p, rp: 0 };
            if ((fl & 3) !== 0) { d.write = []; d.writeTotal = 0; }
            fds[fd] = d;
            return fd;
          },
          close: (fd) => { if (!fds[fd]) return -1; commit(fd); fds[fd] = null; return 0; },
          lseek: (fd, off, whence) => {
            const d = fds[fd];
            if (!d || typeof d === 'string') return -1;
            commit(fd);
            d.rp = whence === 0 ? off : d.rp + off;
            return d.rp;
          },
          unlink: (pp) => { delete files[abs(decodeCStr(pp))]; return 0; },
          _tmpfile: () => {
            let fd = fds.indexOf(null);
            if (fd === -1) { fd = fds.length; fds.push(null); }
            fds[fd] = { absPath: null, rp: 0, write: [], writeTotal: 0 };
            return fd;
          },
          _getcwd: (ptr, len) => {
            const b = enc.encode(cwd);
            if (b.length + 1 > len) return -34;
            const dst = new Uint8Array(memory.buffer, ptr, b.length + 1);
            dst.set(b);
            dst[b.length] = 0;
            return b.length + 1;
          },
          sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan,
          asin: Math.asin, acos: Math.acos, atan2: Math.atan2,
          sqrt: Math.sqrt, log: Math.log, log10: Math.log10, exp: Math.exp,
          pow: Math.pow, fabs: Math.abs, floor: Math.floor, ceil: Math.ceil,
          round: Math.round, fmod: (a, b) => a % b,
          drand48: Math.random, erand48: Math.random,
          putstr: (ptr) => { pushOut(enc.encode(decodeCStr(ptr)), outChunks); },
          puti: (v) => { pushOut(enc.encode(String(v)), outChunks); },
          exit: (c) => { throw new ExitErr(c); },
          _memcpy: (d, s, n) => { new Uint8Array(memory.buffer).copyWithin(d, s, s + n); },
          _memset: (d, v, n) => { new Uint8Array(memory.buffer).fill(v, d, d + n); }
        }
      });
      memory = instance.exports.memory;
      let rc = 0;
      try {
        rc = instance.exports._start();
      } catch (e) {
        if (e instanceof ExitErr) rc = e.code;
        else return { rc: -1, stdout: joinChunks(outChunks), stderr: String(e && e.message ? e.message : e), truncated, crashed: true };
      }
      return { rc, stdout: joinChunks(outChunks), stderr: joinChunks(errChunks), truncated, crashed: false };
    }

    async function compile(code, cacheKey) {
      const files = Object.assign({}, baseFiles);
      files['/home/wasm/main.c'] = enc.encode(code || '');
      const t0 = performance.now();
      const cRes = await execWasm(ccBuf, files, ['cc', '-I/usr/include', '-L/usr/lib', 'main.c'], false, '');
      const compileMs = Math.round(performance.now() - t0);
      if (cRes.rc !== 0 || !files['/home/wasm/a.wasm']) {
        return { ok: false, phase: 'compile', stderr: (cRes.stderr || '编译失败（未生成可执行文件）').trim(), compileMs };
      }
      const wasm = files['/home/wasm/a.wasm'];
      if (cacheKey) wasmCache.set(cacheKey, wasm);
      return { ok: true, wasm, compileMs };
    }

    async function runWasmBytes(wasm, stdinStr) {
      const files = Object.assign({}, baseFiles);
      const t0 = performance.now();
      const rRes = await execWasm(wasm, files, ['a.wasm'], true, stdinStr || '');
      const runMs = Math.round(performance.now() - t0);
      let out = rRes.stdout;
      if (rRes.truncated) out += '\n...（输出超过 64 KB 已自动截断）';
      return {
        ok: !rRes.crashed,
        phase: rRes.crashed ? 'runtime' : 'done',
        rc: rRes.rc,
        stdout: out,
        stderr: rRes.stderr,
        truncated: rRes.truncated,
        runMs
      };
    }

    return {
      async compileAndRun(code, stdinStr) {
        const c = await compile(code, null);
        if (!c.ok) return c;
        const r = await runWasmBytes(c.wasm, stdinStr);
        r.compileMs = c.compileMs;
        return r;
      },
      async compileCached(key, code) {
        if (key !== '__sh_user_tmp__' && wasmCache.has(key)) return { ok: true, cached: true, compileMs: 0 };
        const c = await compile(code, key);
        if (!c.ok) return c;
        return { ok: true, cached: false, compileMs: c.compileMs };
      },
      async runCached(key, code, stdinStr) {
        let wasm = wasmCache.get(key);
        let compileMs = 0;
        if (!wasm) {
          const c = await compile(code, key);
          if (!c.ok) return c;
          wasm = c.wasm;
          compileMs = c.compileMs;
        }
        const r = await runWasmBytes(wasm, stdinStr);
        r.compileMs = compileMs;
        return r;
      }
    };
  }

  /* ------------------------------------------------------------------------
     5. Blob Web Worker Wrapper with Timeout Kill + Main-Thread Fallback
     ------------------------------------------------------------------------ */
  let worker = null;
  let workerBlobUrl = null;
  let workerDisabled = false;
  let fallbackEngine = null;
  let reqId = 0;
  const pending = new Map();

  function killWorker(reasonMsg) {
    if (worker) {
      try { worker.terminate(); } catch (_) {}
      worker = null;
    }
    pending.forEach((p) => {
      clearTimeout(p.timer);
      p.resolve({ ok: false, phase: 'timeout', stderr: reasonMsg, rc: -1, stdout: '', runMs: RUN_TIMEOUT_MS, compileMs: 0 });
    });
    pending.clear();
  }

  function ensureWorker(bundle) {
    if (workerDisabled) return null;
    if (worker) return worker;
    try {
      if (!workerBlobUrl) {
        const workerSrc = `
          let engine = null;
          const createRunnerEngine = ${createRunnerEngine.toString()};
          self.onmessage = async (ev) => {
            const msg = ev.data || {};
            const { id, action } = msg;
            try {
              if (action === 'init') {
                if (!engine) engine = createRunnerEngine(msg.bundle);
                self.postMessage({ id, ok: true });
                return;
              }
              if (!engine) throw new Error('Worker engine not initialized');
              let res;
              if (action === 'compileAndRun') res = await engine.compileAndRun(msg.code, msg.stdin);
              else if (action === 'compileCached') res = await engine.compileCached(msg.key, msg.code);
              else if (action === 'runCached') res = await engine.runCached(msg.key, msg.code, msg.stdin);
              else throw new Error('Unknown action: ' + action);
              self.postMessage({ id, ok: true, res });
            } catch (err) {
              self.postMessage({ id, ok: false, error: String(err && err.message ? err.message : err) });
            }
          };
        `;
        const blob = new Blob([workerSrc], { type: 'application/javascript' });
        workerBlobUrl = URL.createObjectURL(blob);
      }
      const w = new Worker(workerBlobUrl);
      w.onmessage = (ev) => {
        const d = ev.data || {};
        const p = pending.get(d.id);
        if (!p) return;
        pending.delete(d.id);
        clearTimeout(p.timer);
        if (d.ok) p.resolve(d.res !== undefined ? d.res : { ok: true });
        else p.resolve({ ok: false, phase: 'runtime', stderr: d.error || 'Worker 执行异常', stdout: '', rc: -1, runMs: 0, compileMs: 0 });
      };
      w.onerror = () => {
        // Disable worker and allow fallback on subsequent calls
        workerDisabled = true;
        killWorker('Web Worker 不可用，请重试（已自动切换为兼容模式）。');
      };
      worker = w;
      w.postMessage({ id: ++reqId, action: 'init', bundle });
      return worker;
    } catch (_) {
      workerDisabled = true;
      return null;
    }
  }

  async function callRuntime(action, payload, timeoutMs, timeoutMsg) {
    const bundle = await ensureBundle();
    const w = ensureWorker(bundle);
    if (!w) {
      if (!fallbackEngine) fallbackEngine = createRunnerEngine(bundle);
      if (action === 'compileAndRun') return fallbackEngine.compileAndRun(payload.code, payload.stdin);
      if (action === 'compileCached') return fallbackEngine.compileCached(payload.key, payload.code);
      if (action === 'runCached') return fallbackEngine.runCached(payload.key, payload.code, payload.stdin);
      throw new Error('Unknown action: ' + action);
    }
    return new Promise((resolve) => {
      const id = ++reqId;
      const timer = setTimeout(() => {
        if (!pending.has(id)) return;
        killWorker(timeoutMsg);
      }, timeoutMs);
      pending.set(id, { resolve, timer });
      w.postMessage(Object.assign({ id, action }, payload));
    });
  }

  async function compileAndRun(code, stdinStr) {
    const c = await callRuntime(
      'compileCached',
      { key: '__sh_user_tmp__', code },
      COMPILE_TIMEOUT_MS,
      '编译超时（超过 8 秒）。'
    );
    if (!c.ok) return c;
    const r = await callRuntime(
      'runCached',
      { key: '__sh_user_tmp__', code, stdin: stdinStr || '' },
      RUN_TIMEOUT_MS,
      '运行超时（超过 4 秒）：请检查是否存在死循环，或程序在等待更多键盘输入。'
    );
    r.compileMs = c.compileMs || 0;
    return r;
  }

  async function compileCached(key, code) {
    return callRuntime(
      'compileCached',
      { key, code },
      COMPILE_TIMEOUT_MS,
      '编译超时（超过 8 秒）。'
    );
  }

  async function runCached(key, code, stdinStr) {
    return callRuntime(
      'runCached',
      { key, code, stdin: stdinStr || '' },
      COMPILE_TIMEOUT_MS + RUN_TIMEOUT_MS,
      '参考答案运行超时（超过 4 秒）：请检查当前测试输入是否符合题目格式要求。'
    );
  }

  /* ------------------------------------------------------------------------
     6. Output Normalization & Split Comparison
     ------------------------------------------------------------------------ */
  function normalizeOut(s) {
    return String(s || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map(line => line.replace(/[ \t]+$/g, ''))
      .join('\n')
      .replace(/\n+$/g, '');
  }

  function stripPrompts(s) {
    return normalizeOut(s)
      .replace(/请输入[^:\n：]*[:：]\s*/g, '')
      .replace(/请输[^:\n：]*[:：]\s*/g, '')
      .replace(/[ \t]+$/gm, '')
      .replace(/^\n+|\n+$/g, '');
  }

  function findFirstDiffLine(a, b) {
    const la = a.split('\n');
    const lb = b.split('\n');
    const maxL = Math.max(la.length, lb.length);
    for (let i = 0; i < maxL; i++) {
      if ((la[i] === undefined ? '' : la[i]) !== (lb[i] === undefined ? '' : lb[i])) return i + 1;
    }
    return 0;
  }

  function compareOutputs(userOut, refOut) {
    const nu = normalizeOut(userOut);
    const nr = normalizeOut(refOut);
    if (nu === nr) return { verdict: 'exact', diffLine: 0 };
    const su = stripPrompts(nu);
    const sr = stripPrompts(nr);
    if (su && sr && su === sr) return { verdict: 'core', diffLine: 0 };
    return { verdict: 'diff', diffLine: findFirstDiffLine(nu, nr) };
  }

  /* ------------------------------------------------------------------------
     7. Fallback Input Inference Helper
     ------------------------------------------------------------------------ */
  function inferDefaultInput(code) {
    const src = String(code || '');
    if (!/\b(scanf|fgets|gets|getchar)\b/.test(src)) return '';
    const tokens = [];
    const rx = /scanf\s*\(\s*"([^"]*)"/g;
    let m;
    while ((m = rx.exec(src))) {
      const fmt = m[1];
      const spec = fmt.match(/%[-+ 0#]*\d*(?:hh|h|ll|l|L)?[diuoxXfFeEgGcs\[]/g) || [];
      for (let i = 0; i < spec.length; i++) {
        const ch = spec[i].slice(-1);
        if (ch === 'd' || ch === 'i' || ch === 'u') tokens.push('5');
        else if (ch === 'f' || ch === 'e' || ch === 'g' || ch === 'F' || ch === 'E' || ch === 'G') tokens.push('10.5');
        else if (ch === 'c') tokens.push('a');
        else if (ch === 's') tokens.push('hello');
        else tokens.push('1');
      }
    }
    if (tokens.length) return tokens.join(' ') + '\n';
    if (/\bfgets\b|\bgets\b|\bgetchar\b/.test(src)) return 'Hello World 123\n';
    return '';
  }

  /* ------------------------------------------------------------------------
     8. Mount Endfield IDE Widget
     ------------------------------------------------------------------------ */
  function updateGutter(textarea, gutter) {
    const lines = Math.max(1, textarea.value.split('\n').length);
    let txt = '';
    for (let i = 1; i <= lines; i++) txt += i + (i < lines ? '\n' : '');
    gutter.textContent = txt;
  }

  function mount(container, opts) {
    if (!container) return null;
    injectStyles();

    const id = opts.id || 'default';
    const refCode = String(opts.refCode || '').trim() + '\n';
    const starterCode = (opts.starterCode ? String(opts.starterCode).trim() + '\n' : DEFAULT_STARTER);
    const defaultInput = opts.defaultInput !== undefined && opts.defaultInput !== null
      ? String(opts.defaultInput)
      : inferDefaultInput(refCode);
    const noInput = opts.noInput !== undefined
      ? !!opts.noInput
      : !/\b(scanf|fgets|gets|getchar)\b/.test(refCode);

    const drafts = readDrafts();
    const initialCode = typeof drafts[id] === 'string' && drafts[id].length > 0 ? drafts[id] : starterCode;

    container.innerHTML = '';
    const root = document.createElement('div');
    root.className = 'cide-root';
    root.innerHTML =
      '<div class="cide-bar">' +
        '<div class="cide-bar-left">' +
          '<span class="cide-mark" aria-hidden="true"></span>' +
          '<span class="cide-label">LOCAL C99 IDE · WASM</span>' +
          '<span class="cide-status" data-role="status">按需加载</span>' +
        '</div>' +
        '<div class="cide-actions">' +
          '<button type="button" class="cide-btn" data-act="starter" title="载入空白代码框架">' + ICONS.tpl + '<span>载入模板</span></button>' +
          '<button type="button" class="cide-btn" data-act="ref" title="将标准参考代码填入编辑器">' + ICONS.code + '<span>载入参考代码</span></button>' +
          '<button type="button" class="cide-btn" data-act="reset" title="清空当前草稿并恢复默认输入">' + ICONS.reset + '<span>重置</span></button>' +
          '<button type="button" class="cide-run-btn" data-act="run" title="运行并对比正确答案（Ctrl+Enter）">' + ICONS.play + '<span>运行自测</span></button>' +
        '</div>' +
      '</div>' +
      '<div class="cide-editor-wrap">' +
        '<pre class="cide-gutter" data-role="gutter" aria-hidden="true">1</pre>' +
        '<textarea class="cide-code" data-role="code" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" aria-label="C99 代码编辑器"></textarea>' +
      '</div>' +
      '<div class="cide-stdin-wrap">' +
        '<div class="cide-stdin-head">' +
          '<span class="cide-stdin-title">' + ICONS.term + '<span>测试输入（stdin · 对应 scanf / fgets）</span></span>' +
          '<div class="cide-stdin-btns">' +
            '<button type="button" class="cide-mini-btn" data-act="restore-in">恢复默认样例</button>' +
            '<button type="button" class="cide-mini-btn" data-act="clear-in">清空</button>' +
          '</div>' +
        '</div>' +
        '<textarea class="cide-stdin" data-role="stdin" rows="2" aria-label="测试输入 stdin"></textarea>' +
      '</div>' +
      '<div class="cide-results" data-role="results">' +
        '<div class="cide-verdict" data-role="verdict">' +
          '<span class="cide-verdict-main" data-role="verdict-main"></span>' +
          '<span class="cide-verdict-meta" data-role="verdict-meta"></span>' +
        '</div>' +
        '<div class="cide-split">' +
          '<div class="cide-pane" data-role="user-pane">' +
            '<div class="cide-pane-head"><span>你的运行结果</span><span class="cide-pane-tag" data-role="user-tag">STDOUT</span></div>' +
            '<pre class="cide-out" data-role="user-out"></pre>' +
          '</div>' +
          '<div class="cide-pane ref-pane" data-role="ref-pane">' +
            '<div class="cide-pane-head"><span>参考答案输出（预期结果）</span><span class="cide-pane-tag">EXPECTED</span></div>' +
            '<pre class="cide-out" data-role="ref-out"></pre>' +
          '</div>' +
        '</div>' +
        '<div class="cide-foot-hint">' +
          '<span>两栏结果使用上方同一组测试输入（stdin）在浏览器本地独立编译运行生成</span>' +
          '<span>快捷键：Ctrl+Enter 运行 · Tab 缩进</span>' +
        '</div>' +
      '</div>';

    container.appendChild(root);

    const statusEl = root.querySelector('[data-role="status"]');
    const gutterEl = root.querySelector('[data-role="gutter"]');
    const codeEl = root.querySelector('[data-role="code"]');
    const stdinEl = root.querySelector('[data-role="stdin"]');
    const resultsEl = root.querySelector('[data-role="results"]');
    const verdictEl = root.querySelector('[data-role="verdict"]');
    const verdictMainEl = root.querySelector('[data-role="verdict-main"]');
    const verdictMetaEl = root.querySelector('[data-role="verdict-meta"]');
    const userPaneEl = root.querySelector('[data-role="user-pane"]');
    const userTagEl = root.querySelector('[data-role="user-tag"]');
    const userOutEl = root.querySelector('[data-role="user-out"]');
    const refOutEl = root.querySelector('[data-role="ref-out"]');
    const runBtn = root.querySelector('[data-act="run"]');

    codeEl.value = initialCode;
    stdinEl.value = defaultInput;
    stdinEl.placeholder = noInput
      ? '本题无需键盘输入，可直接点击「运行自测」'
      : '输入测试数据（空格或换行分隔，可自由修改）';
    updateGutter(codeEl, gutterEl);

    if (global.__STUDYHUB_WCC_BUNDLE__) {
      statusEl.textContent = '编译器就绪';
      statusEl.className = 'cide-status ready';
    }

    const setStatus = (text, cls) => {
      statusEl.textContent = text;
      statusEl.className = 'cide-status' + (cls ? ' ' + cls : '');
    };

    const syncDraft = () => {
      updateGutter(codeEl, gutterEl);
      saveDraft(id, codeEl.value);
    };

    codeEl.addEventListener('input', syncDraft);
    codeEl.addEventListener('scroll', () => { gutterEl.scrollTop = codeEl.scrollTop; });
    codeEl.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        runTest();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = codeEl.selectionStart;
        const end = codeEl.selectionEnd;
        const val = codeEl.value;
        if (e.shiftKey) {
          const lineStart = val.lastIndexOf('\n', start - 1) + 1;
          const linePrefix = val.slice(lineStart, lineStart + 4);
          const rm = linePrefix.match(/^ {1,4}/);
          if (rm) {
            codeEl.value = val.slice(0, lineStart) + val.slice(lineStart + rm[0].length);
            codeEl.selectionStart = Math.max(lineStart, start - rm[0].length);
            codeEl.selectionEnd = Math.max(lineStart, end - rm[0].length);
            syncDraft();
          }
        } else {
          codeEl.value = val.slice(0, start) + '    ' + val.slice(end);
          codeEl.selectionStart = codeEl.selectionEnd = start + 4;
          syncDraft();
        }
      }
    });

    stdinEl.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        runTest();
      }
    });

    function showOut(el, text, isErr) {
      el.classList.remove('is-empty', 'is-err');
      if (isErr) {
        el.textContent = text || '执行错误';
        el.classList.add('is-err');
      } else if (!text) {
        el.textContent = '(无输出)';
        el.classList.add('is-empty');
      } else {
        el.textContent = text;
      }
    }

    let running = false;
    async function runTest() {
      if (running) return;
      running = true;
      runBtn.disabled = true;
      setStatus('编译运行中...', 'busy');
      resultsEl.classList.add('open');
      verdictEl.className = 'cide-verdict';
      verdictMainEl.textContent = '正在本地编译并运行你的代码与参考答案...';
      verdictMetaEl.textContent = '';

      const userCode = codeEl.value;
      const stdinStr = stdinEl.value;

      try {
        await ensureBundle();

        // Run user code first, then cached reference solution on the exact same stdin
        const userRes = await compileAndRun(userCode, stdinStr);
        const refRes = await runCached(id, refCode, stdinStr);

        // Render reference output pane independently
        if (refRes.ok) {
          showOut(refOutEl, refRes.stdout, false);
        } else {
          showOut(refOutEl, refRes.stderr || '参考答案执行失败', true);
        }

        // Render user output pane + verdict
        userPaneEl.classList.remove('user-ok', 'user-err');
        if (!userRes.ok) {
          userPaneEl.classList.add('user-err');
          const label = userRes.phase === 'compile'
            ? '编译错误'
            : (userRes.phase === 'timeout' ? '运行超时' : '运行时错误');
          userTagEl.textContent = userRes.phase === 'compile' ? 'COMPILE ERR' : (userRes.phase === 'timeout' ? 'TIMEOUT' : 'RUNTIME ERR');
          verdictEl.className = 'cide-verdict v-err';
          verdictMainEl.innerHTML = ICONS.alert + '<span>' + label + '</span>';
          verdictMetaEl.textContent = userRes.compileMs ? ('耗时 ' + userRes.compileMs + ' ms') : '';
          showOut(userOutEl, userRes.stderr || label, true);
          setStatus(label, 'err');
        } else {
          userTagEl.textContent = 'STDOUT';
          showOut(userOutEl, userRes.stdout, false);
          const totalMs = (userRes.compileMs || 0) + (userRes.runMs || 0);
          const metaStr = '耗时 ' + totalMs + ' ms · 退出码 ' + userRes.rc;

          if (!refRes.ok) {
            verdictEl.className = 'cide-verdict v-core';
            verdictMainEl.innerHTML = ICONS.check + '<span>你的代码已运行完成（参考输出不可用）</span>';
            verdictMetaEl.textContent = metaStr;
            setStatus('运行完成', 'ready');
          } else {
            const cmp = compareOutputs(userRes.stdout, refRes.stdout);
            if (cmp.verdict === 'exact') {
              userPaneEl.classList.add('user-ok');
              verdictEl.className = 'cide-verdict v-exact';
              verdictMainEl.innerHTML = ICONS.check + '<span>完全一致</span>';
              verdictMetaEl.textContent = metaStr;
            } else if (cmp.verdict === 'core') {
              userPaneEl.classList.add('user-ok');
              verdictEl.className = 'cide-verdict v-core';
              verdictMainEl.innerHTML = ICONS.check + '<span>核心结果一致（输入提示语略有差异）</span>';
              verdictMetaEl.textContent = metaStr;
            } else {
              userPaneEl.classList.add('user-err');
              verdictEl.className = 'cide-verdict v-diff';
              verdictMainEl.innerHTML = ICONS.alert + '<span>输出存在差异（请对比下方两栏' + (cmp.diffLine ? ' · 首个差异在第 ' + cmp.diffLine + ' 行' : '') + '）</span>';
              verdictMetaEl.textContent = metaStr;
            }
            setStatus('编译器就绪', 'ready');
          }
        }
      } catch (err) {
        userPaneEl.classList.add('user-err');
        userTagEl.textContent = 'ERROR';
        verdictEl.className = 'cide-verdict v-err';
        verdictMainEl.innerHTML = ICONS.alert + '<span>IDE 加载失败</span>';
        verdictMetaEl.textContent = '';
        showOut(userOutEl, String(err && err.message ? err.message : err), true);
        showOut(refOutEl, '等待编译器加载成功', false);
        setStatus('加载失败', 'err');
      } finally {
        running = false;
        runBtn.disabled = false;
      }
    }

    root.querySelector('[data-act="starter"]').addEventListener('click', () => {
      codeEl.value = starterCode;
      syncDraft();
      codeEl.focus();
    });
    root.querySelector('[data-act="ref"]').addEventListener('click', () => {
      codeEl.value = refCode;
      syncDraft();
      codeEl.focus();
    });
    root.querySelector('[data-act="reset"]').addEventListener('click', () => {
      codeEl.value = starterCode;
      stdinEl.value = defaultInput;
      updateGutter(codeEl, gutterEl);
      saveDraft(id, null);
      resultsEl.classList.remove('open');
      codeEl.focus();
    });
    root.querySelector('[data-act="restore-in"]').addEventListener('click', () => {
      stdinEl.value = defaultInput;
      stdinEl.focus();
    });
    root.querySelector('[data-act="clear-in"]').addEventListener('click', () => {
      stdinEl.value = '';
      stdinEl.focus();
    });
    runBtn.addEventListener('click', runTest);

    return { root, run: runTest, setCode: (c) => { codeEl.value = c; syncDraft(); }, setInput: (s) => { stdinEl.value = s; } };
  }

  global.StudyHubCIDE = {
    mount,
    ensureBundle,
    compileAndRun,
    compileCached,
    runCached,
    compareOutputs,
    inferDefaultInput,
    normalizeOut
  };
})(window);
