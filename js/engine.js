/* Gemeinsame Spiel-Engine: Entschlüsselung, Sprache, Klänge, Spielstand. */
window.ESC = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  let muted = false;

  function norm(s) {
    s = String(s).toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ẞ/g, 'SS');
    s = s.normalize('NFKD');
    return s.replace(/[^A-Z0-9]/g, '');
  }
  function b64d(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const b = atob(s); const u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  async function tryEnc(e, answer) {
    const a = norm(answer);
    if (!a) return null;
    const base = await crypto.subtle.importKey('raw', enc.encode(a), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64d(e.salt), iterations: e.iter, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    for (const c of e.c) {
      try {
        const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(c.iv) }, key, b64d(c.ct));
        return JSON.parse(dec.decode(pt));
      } catch (err) { }
    }
    return null;
  }
  async function rawDecrypt(blob, keyStr) {
    const key = await crypto.subtle.importKey('raw', b64d(keyStr), 'AES-GCM', false, ['decrypt']);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(blob.iv) }, key, b64d(blob.ct));
    return JSON.parse(dec.decode(pt));
  }

  /* ---------- Sprache ---------- */
  let voices = [];
  function loadVoices() { try { voices = speechSynthesis.getVoices(); } catch (e) { } }
  if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
  function pickVoice(pref) {
    const de = voices.filter(v => /^de/i.test(v.lang));
    if (!de.length) return null;
    if (pref === 'kira') return de.find(v => /hedda|katja|anna|petra|female|helena|marlene/i.test(v.name)) || de[0];
    return de.find(v => /stefan|conrad|male|google/i.test(v.name)) || de[0];
  }
  function speak(text, opt = {}) {
    if (!text || muted || !('speechSynthesis' in window)) return Promise.resolve();
    const parts = String(text).split(/(?<=[.!?…])\s+/).filter(Boolean);
    let last;
    parts.forEach(p => {
      const u = new SpeechSynthesisUtterance(p);
      u.lang = 'de-DE';
      const v = pickVoice(opt.voice); if (v) u.voice = v;
      u.pitch = opt.pitch ?? 1; u.rate = opt.rate ?? 1; u.volume = 1;
      if (opt.onstart) u.onstart = opt.onstart;
      speechSynthesis.speak(u); last = u;
    });
    return new Promise(res => {
      if (!last) return res();
      last.onend = () => { opt.onend && opt.onend(); res(); };
      last.onerror = () => { opt.onend && opt.onend(); res(); };
      setTimeout(res, Math.min(60000, 2500 + String(text).length * 90));
    });
  }

  /* ---------- Klänge ---------- */
  let ctx;
  function ac() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function tone(freq, start, dur, type = 'sine', vol = 0.2) {
    if (muted) return;
    const c = ac(); const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    const t0 = c.currentTime + start;
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  const sfx = {
    unlock() { tone(660, 0, .15, 'triangle'); tone(880, .12, .3, 'triangle'); },
    wrong() { tone(190, 0, .22, 'sawtooth', .1); tone(150, .2, .3, 'sawtooth', .1); },
    gong() { tone(784, 0, 1.4, 'sine', .3); tone(523.25, .5, 1.8, 'sine', .3); },
    stamp() { tone(110, 0, .12, 'square', .2); tone(80, .04, .25, 'square', .18); },
    alarm() { for (let i = 0; i < 4; i++) { tone(880, i * .32, .15, 'square', .1); tone(660, i * .32 + .16, .15, 'square', .1); } },
    key() { tone(1400, 0, .025, 'square', .03); },
    win() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * .14, .5, 'triangle', .2)); }
  };
  const N = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, Bb4: 466.16, B4: 493.88, C5: 523.25, D5: 587.33 };
  const MEL = {
    tannenbaum: [['C4', 1], ['F4', .75], ['F4', .25], ['F4', 1.5], ['G4', .5], ['A4', .75], ['A4', .25], ['A4', 1.5], ['A4', .5], ['G4', .5], ['A4', .5], ['Bb4', 1], ['E4', 1], ['G4', 1], ['F4', 2]],
    jingle: [['E4', 1], ['E4', 1], ['E4', 2], ['E4', 1], ['E4', 1], ['E4', 2], ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', .5], ['E4', 4], ['F4', 1], ['F4', 1], ['F4', 1.5], ['F4', .5], ['F4', 1], ['E4', 1], ['E4', 1], ['E4', .5], ['E4', .5], ['E4', 1], ['D4', 1], ['D4', 1], ['E4', 1], ['D4', 2], ['G4', 2]]
  };
  function melody(name, opt = {}) {
    const m = MEL[name]; let t = 0; const tempo = opt.tempo || .45;
    m.forEach(([n, d], i) => {
      let f = N[n];
      if (opt.dying) f *= (1 - 0.4 * i / m.length);
      tone(f, t, d * tempo * .95, opt.type || 'triangle', .2);
      if (opt.bass && i % 2 === 0) tone(f / 2, t, d * tempo * .9, 'sine', .12);
      t += d * tempo * (opt.dying ? 1 + i * .05 : 1);
    });
    return t;
  }

  /* ---------- Spielstand ---------- */
  function load(id) {
    try { return JSON.parse(localStorage.getItem('escape_' + id)) || null; } catch (e) { return null; }
  }
  function save(id, st) { try { localStorage.setItem('escape_' + id, JSON.stringify(st)); } catch (e) { } }
  function clear(id) { try { localStorage.removeItem('escape_' + id); } catch (e) { } }
  function fmt(ms) {
    const neg = ms < 0; ms = Math.abs(ms);
    const s = Math.floor(ms / 1000), m = Math.floor(s / 60), r = s % 60;
    return (neg ? '+' : '') + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }
  function tel(text, key) {
    const c = window.ESCAPE_CONFIG || {};
    const num = (c[key] && !/^\s*$/.test(c[key])) ? c[key] : '(Nummer fehlt – Spielleitung fragen)';
    return String(text).replace(/\{\{TEL\}\}/g, num);
  }

  /* ---------- Spiellogik ---------- */
  function Game(G, hooks) {
    const st = load(G.id) || { started: null, finished: null, solved: {}, log: [], wrong: 0 };
    const byId = Object.fromEntries(G.locks.map(l => [l.id, l]));
    function isOpen(l) {
      if (l.open) return true;
      return Object.values(st.solved).some(p => (p.open || []).includes(l.id));
    }
    function openLocks() { return G.locks.filter(l => !l.auto && !st.solved[l.id] && isOpen(l)); }
    async function apply(lid, p, quiet) {
      st.solved[lid] = p; save(G.id, st);
      if (!quiet) await hooks.onSolve(lid, p);
      // Auto-Schlösser prüfen
      for (const l of G.locks) {
        if (l.auto && !st.solved[l.id] && l.requires.every(r => st.solved[r])) {
          const key = l.requires.map(r => st.solved[r].token).join('');
          const q = await tryEnc(l.enc, key);
          if (q) await apply(l.id, q, quiet);
        }
      }
    }
    async function attempt(input, onlyLock) {
      const cands = onlyLock ? [byId[onlyLock]] : openLocks();
      for (const l of cands) {
        const p = await tryEnc(l.enc, input);
        if (p) { await apply(l.id, p); return l.id; }
      }
      st.wrong++; save(G.id, st);
      return null;
    }
    function start() { st.started = Date.now(); save(G.id, st); }
    function finish() { if (!st.finished) { st.finished = Date.now(); save(G.id, st); } }
    function log(entry) { st.log.push(entry); save(G.id, st); }
    return { st, byId, isOpen, openLocks, attempt, start, finish, log, apply };
  }

  return {
    norm, tryEnc, rawDecrypt, speak, tone, sfx, melody, load, save, clear, fmt, tel, Game, ac,
    setMuted(v) { muted = v; if (v && 'speechSynthesis' in window) speechSynthesis.cancel(); }, get muted() { return muted; }
  };
})();
