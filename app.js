/* Thessaloniki Trip — offline-first PWA. Vanilla JS, no dependencies, no network calls. */
(() => {
  'use strict';

  const KEY = 'thessaloniki-trip:v1';
  const SCHEMA = 2;
  const TZ = 'Europe/Athens';

  /* =====================================================================
     Time. All trip maths uses Athens wall-clock time expressed as
     "pseudo-UTC" milliseconds (Date.UTC(y,m,d,h,mi,s) of the Athens clock),
     so the phone's own timezone never matters.
     ===================================================================== */
  const pad = (n) => String(n).padStart(2, '0');
  let athensFmt = null;
  try {
    athensFmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  } catch (e) { athensFmt = null; }

  function athensWall(realMs) {
    if (athensFmt) {
      try {
        const p = {};
        for (const part of athensFmt.formatToParts(new Date(realMs))) p[part.type] = part.value;
        const v = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);
        if (Number.isFinite(v)) return v;
      } catch (e) { /* fall back below */ }
    }
    return Math.floor(realMs / 1000) * 1000 + 2 * 3600e3; // EET = UTC+2 (right for December)
  }

  // Preview helper: ?now=2026-12-17T10:00 simulates the Athens clock (it keeps ticking).
  let simOffset = 0;
  try {
    const q = new URLSearchParams(location.search).get('now');
    const m = q && /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(q);
    if (m) simOffset = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - athensWall(Date.now());
  } catch (e) { simOffset = 0; }
  const now = () => athensWall(Date.now()) + simOffset;

  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayKey = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const keyToMs = (k) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const hhmm = (ms) => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const niceDay = (ms) => { const d = new Date(ms); return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };

  const TRIP_DAY = Date.UTC(2026, 11, 17, 0, 0, 0);
  const TRIP_START = Date.UTC(2026, 11, 17, 8, 0, 0);
  const TRIP_BACK = Date.UTC(2026, 11, 17, 14, 0, 0);
  const TRIP_END = Date.UTC(2026, 11, 17, 16, 0, 0);

  /** pre → dep (trip day, before bus) → away → back (14–16h) → done */
  function stage(n) {
    if (n < TRIP_DAY) return 'pre';
    if (n < TRIP_START) return 'dep';
    if (n < TRIP_BACK) return 'away';
    if (n < TRIP_END) return 'back';
    return 'done';
  }
  const isTrip = (st) => st === 'dep' || st === 'away' || st === 'back';

  /* =====================================================================
     Money — integer cents; accepts "4,50", "4.50", "€ 1.234,50", ",5".
     ===================================================================== */
  function parseMoney(input) {
    let s = String(input == null ? '' : input).trim().replace(/[€\s ]/g, '').replace(/^eur/i, '');
    if (!s) return null;
    const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
    if (c > -1 && d > -1) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (c > -1) s = s.replace(',', '.');
    s = s.replace(/\.$/, '');
    if (!s || !/^\d{0,7}(\.\d{1,2})?$/.test(s) || s === '.') return null;
    const v = Math.round(parseFloat(s) * 100);
    return Number.isFinite(v) ? v : null;
  }
  function fmtMoney(cents) {
    const neg = cents < 0, a = Math.abs(cents);
    const euros = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${neg ? '−' : ''}€${euros},${pad(a % 100)}`;
  }
  const centsToInput = (c) => `${Math.floor(c / 100)},${pad(c % 100)}`;

  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  const clip = (s, n = 32) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  /* =====================================================================
     State + storage (one versioned key, everything wrapped in try/catch)
     ===================================================================== */
  /** Items added in schema v2 (laptop + UGREEN power bank). Stable ids so
      existing v1 data gets them once, and a deliberate delete stays deleted. */
  const V2_ITEMS = [
    ['montue', 'v2-ugreen-get', 'Get the UGREEN 48,000 mAh power bank + charge it fully (takes hours)'],
    ['montue', 'v2-usbc-test', 'Test: does the Lenovo charge from the UGREEN over USB-C?'],
    ['montue', 'v2-bus-media', 'Download movies/shows/music for the bus (offline)'],
    ['montue', 'v2-code-offline', 'Pull code projects + install dependencies on home Wi-Fi'],
    ['wed', 'v2-laptop-charge', 'Charge the Lenovo to 100% + top up the UGREEN'],
    ['pack-tech', 'v2-laptop', 'Lenovo V15 G4 laptop'],
    ['pack-tech', 'v2-ugreen', 'UGREEN 48,000 mAh power bank + 100 W USB-C to USB-C cable'],
  ];
  function addV2Items(groups) {
    for (const [gid, id, text] of V2_ITEMS) {
      const g = groups.find((x) => x.id === gid);
      if (g && !g.items.some((it) => it.id === id)) g.items.push({ id, text, done: false });
    }
    return groups;
  }

  function defaultGroups() {
    const mk = (id, emoji, title, sub, days, items) =>
      ({ id, emoji, title, sub, days, items: items.map((text) => ({ id: uid(), text, done: false })) });
    return addV2Items([
      mk('sun', '🛠️', 'Sunday', '13 Dec', ['2026-12-13', '2026-12-13'], [
        'Free 10+ GB on iPhone (offload to NAS)',
        'Install DJI Mimo, Blackmagic Camera, Skroutz',
        'Pair Osmo + test a 360° pan in a dark room',
      ]),
      mk('montue', '💶', 'Mon–Tue', '14–15 Dec', ['2026-12-14', '2026-12-15'], [
        'Get cash in small notes',
        'Decide gift list',
        'Empty Nikon SD card + charge battery',
      ]),
      mk('wed', '🌙', 'Wednesday night', '16 Dec', ['2026-12-16', '2026-12-16'], [
        'Charge 2 phones, Apple Watch, power bank, Osmo, Nikon',
        'Pack bag',
        'Check COSMOTE data',
        'Turn off auto-upload',
        'Set alarm + outfit ready',
      ]),
      mk('thu', '🚌', 'Thursday morning', '17 Dec', ['2026-12-17', '2026-12-17'], [
        'Unplug everything at 100%',
        'Cash, ID, cards in bag',
        'At school by 07:30',
      ]),
      mk('pack-tech', '🎒', 'Packing – Tech', '', null, [
        'iPhone 13 Pro',
        'Honor 200 Pro',
        'Apple Watch',
        'Power bank + USB-C + Lightning cables',
        'DJI Osmo Mobile 7 + clamp',
        'Nikon Coolpix S8100',
        'Earbuds',
      ]),
      mk('pack-money', '💳', 'Packing – Money/docs', '', null, [
        'Cash in small notes',
        'Bank card (kept separate)',
        'Student ID',
        'Permission form',
      ]),
      mk('pack-comfort', '🧣', 'Packing – Comfort', '', null, [
        'Warm jacket',
        'Comfy shoes',
        'Water + snack',
        'Tissues / sanitiser',
        'Foldable tote bag',
      ]),
    ]);
  }

  function defaultState() {
    return {
      v: SCHEMA,
      groups: defaultGroups(),
      cash: { start: null, log: [] },
      gifts: [],
      meet: null,
      ui: { collapsed: {}, alerts: true, offlineToast: false },
    };
  }

  const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const isDayKey = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const isCents = (v) => Number.isInteger(v) && v >= 0 && v <= 1e9;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  /** Coerce anything (old versions, imports, hand-edited JSON) into a valid state. */
  function normalize(raw) {
    const out = defaultState();
    if (!isObj(raw)) return out;
    const seen = new Set();
    const id = (v) => {
      let x = typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : uid();
      if (seen.has(x)) x = uid();
      seen.add(x);
      return x;
    };

    if (Array.isArray(raw.groups)) {
      const groups = raw.groups.slice(0, 30).map((g) => {
        if (!isObj(g)) return null;
        const days = Array.isArray(g.days) && isDayKey(g.days[0]) && isDayKey(g.days[1]) && g.days[0] <= g.days[1]
          ? [g.days[0], g.days[1]] : null;
        const items = (Array.isArray(g.items) ? g.items : []).slice(0, 300).map((it) => {
          if (!isObj(it) || !str(it.text)) return null;
          return { id: id(it.id), text: str(it.text), done: it.done === true };
        }).filter(Boolean);
        return { id: id(g.id), emoji: str(g.emoji, 16), title: str(g.title, 60) || 'List', sub: str(g.sub, 40), days, items };
      }).filter(Boolean);
      if (groups.length) out.groups = (typeof raw.v === 'number' ? raw.v : 1) < 2 ? addV2Items(groups) : groups;
    }

    if (isObj(raw.cash)) {
      out.cash.start = isCents(raw.cash.start) ? raw.cash.start : null;
      if (Array.isArray(raw.cash.log)) {
        out.cash.log = raw.cash.log.slice(0, 2000).map((e) => (isObj(e) && isCents(e.cents) && e.cents > 0
          ? { id: id(e.id), what: str(e.what, 80) || 'Purchase', cents: e.cents, t: Number.isFinite(e.t) ? e.t : 0 }
          : null)).filter(Boolean);
      }
    }

    if (Array.isArray(raw.gifts)) {
      out.gifts = raw.gifts.slice(0, 300).map((g) => (isObj(g) && str(g.name, 80)
        ? { id: id(g.id), name: str(g.name, 80), max: isCents(g.max) ? g.max : null, bought: g.bought === true }
        : null)).filter(Boolean);
    }

    if (isObj(raw.meet) && typeof raw.meet.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.meet.time) && isDayKey(raw.meet.date)) {
      const f = isObj(raw.meet.fired) ? raw.meet.fired : {};
      out.meet = { time: raw.meet.time, date: raw.meet.date, fired: { m15: f.m15 === true, m5: f.m5 === true, m0: f.m0 === true } };
    }

    if (isObj(raw.ui)) {
      if (isObj(raw.ui.collapsed)) {
        for (const k of Object.keys(raw.ui.collapsed)) {
          if (raw.ui.collapsed[k] === true && /^[A-Za-z0-9-]{1,40}$/.test(k)) out.ui.collapsed[k] = true;
        }
      }
      if (typeof raw.ui.alerts === 'boolean') out.ui.alerts = raw.ui.alerts;
      if (raw.ui.offlineToast === true) out.ui.offlineToast = true;
    }
    return out;
  }

  let storageOK = true;
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { storageOK = false; return defaultState(); }
    if (!raw) return defaultState();
    try { return normalize(JSON.parse(raw)); } catch (e) {
      try { localStorage.setItem(KEY + ':corrupt-backup', raw); } catch (_) { /* ignore */ }
      return defaultState();
    }
  }
  let S = load();

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(S));
      storageOK = true;
      return true;
    } catch (e) {
      if (storageOK) toast('⚠️ Couldn’t save on this device (storage full or private browsing).');
      storageOK = false;
      return false;
    }
  }

  /* =====================================================================
     DOM helpers (no innerHTML with user data — everything via textContent)
     ===================================================================== */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const PROPS = new Set(['value', 'checked', 'disabled', 'open', 'hidden', 'readOnly', 'required']);
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (PROPS.has(k)) el[k] = v;
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : String(kid));
    }
    return el;
  }
  /** Replace a container's children; flattens arrays and skips null/false. */
  function fill(el, ...kids) {
    el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  }
  /** Only ever called with static strings from this file. */
  function staticHTML(markup) {
    const t = document.createElement('template');
    t.innerHTML = markup.trim();
    return t.content.firstElementChild;
  }
  const focusSel = (sel) => { const el = $(sel); if (el) el.focus(); return !!el; };

  /* ----- Toast (with optional Undo) ----- */
  let toastTimer = 0;
  function toast(msg, undo) {
    const t = $('#toast');
    if (!t) return;
    clearTimeout(toastTimer);
    const kids = [h('span', { text: msg })];
    if (undo) kids.push(h('button', { class: 'btn small', type: 'button', text: 'Undo', onclick: () => { hideToast(); undo(); } }));
    t.replaceChildren(...kids);
    t.classList.add('show');
    toastTimer = setTimeout(hideToast, undo ? 8000 : 3500);
  }
  function hideToast() {
    const t = $('#toast');
    t.classList.remove('show');
    setTimeout(() => { if (!t.classList.contains('show')) t.replaceChildren(); }, 250);
  }

  /* ----- Confirm dialog (native <dialog>, falls back to confirm()) ----- */
  function confirmBox(title, body, okText = 'OK', danger = false) {
    const d = $('#dlg');
    if (!d || typeof d.showModal !== 'function') return Promise.resolve(window.confirm(`${title}\n\n${body}`));
    $('#dlgTitle').textContent = title;
    $('#dlgBody').textContent = body;
    const ok = $('#dlgOk');
    ok.textContent = okText;
    ok.className = 'btn' + (danger ? ' danger' : '');
    return new Promise((resolve) => {
      d.returnValue = '';
      d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
      d.showModal();
      (danger ? d.querySelector('button[value="cancel"]') : ok).focus();
    });
  }

  /* ----- Progress ----- */
  const stats = (done, total) => ({ done, total, pct: total ? Math.round((done / total) * 100) : 0 });
  function statsFor(key) {
    if (key === 'all') { const all = S.groups.flatMap((g) => g.items); return stats(all.filter((i) => i.done).length, all.length); }
    if (key === 'gifts') return stats(S.gifts.filter((g) => g.bought).length, S.gifts.length);
    if (key.startsWith('g:')) {
      const g = S.groups.find((x) => x.id === key.slice(2));
      return g ? stats(g.items.filter((i) => i.done).length, g.items.length) : null;
    }
    return null;
  }
  function progressBar(key, label, { thick = false, decorative = false } = {}) {
    const attrs = decorative
      ? { class: 'bar' + (thick ? ' thick' : ''), 'aria-hidden': 'true', 'data-prog': key }
      : { class: 'bar' + (thick ? ' thick' : ''), role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label, 'data-prog': key };
    return h('div', attrs, h('span', { class: 'fill' }));
  }
  function syncProgress(root = document) {
    for (const el of $$('[data-prog]', root)) {
      const s = statsFor(el.dataset.prog);
      if (!s) continue;
      if (el.getAttribute('role') === 'progressbar') {
        el.setAttribute('aria-valuenow', String(s.pct));
        el.setAttribute('aria-valuetext', `${s.done} of ${s.total} done (${s.pct}%)`);
      }
      el.classList.toggle('full', s.total > 0 && s.done === s.total);
      el.firstElementChild.style.width = s.pct + '%';
    }
    for (const el of $$('[data-count]', root)) { const s = statsFor(el.dataset.count); if (s) el.textContent = `${s.done}/${s.total}`; }
    for (const el of $$('[data-pct]', root)) { const s = statsFor(el.dataset.pct); if (s) el.textContent = `${s.pct}%`; }
  }

  /* =====================================================================
     Checklist items
     ===================================================================== */
  let editMode = false;

  function checkItem(g, it) {
    const input = h('input', {
      type: 'checkbox', checked: it.done,
      onchange: (e) => {
        it.done = e.target.checked;
        save();
        syncProgress();
        if (it.done) {
          buzz(12);
          if (g.items.length && g.items.every((x) => x.done)) toast(`🎉 ${g.title} — all done!`);
        }
      },
    });
    return h('li', null, h('label', { class: 'check' },
      input, h('span', { class: 'box', 'aria-hidden': 'true' }), h('span', { class: 'txt', text: it.text })));
  }

  function editItem(g, it, idx) {
    const last = g.items.length - 1;
    return h('li', { class: 'edit-item', 'data-id': it.id },
      h('input', {
        type: 'text', value: it.text, maxlength: 200, 'aria-label': `Edit item ${idx + 1} of ${g.title}`,
        onchange: (e) => { const v = e.target.value.trim(); if (v) { it.text = v.slice(0, 200); save(); } else e.target.value = it.text; },
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
      }),
      h('button', { class: 'iconbtn', type: 'button', 'data-act': 'up', disabled: idx === 0, 'aria-label': `Move up: ${it.text}`, text: '↑', onclick: () => moveItem(g, it.id, -1) }),
      h('button', { class: 'iconbtn', type: 'button', 'data-act': 'down', disabled: idx === last, 'aria-label': `Move down: ${it.text}`, text: '↓', onclick: () => moveItem(g, it.id, 1) }),
      h('button', { class: 'iconbtn del', type: 'button', 'data-act': 'del', 'aria-label': `Delete: ${it.text}`, text: '🗑', onclick: () => deleteItem(g, it.id) }));
  }

  function moveItem(g, id, dir) {
    const i = g.items.findIndex((x) => x.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= g.items.length) return;
    [g.items[i], g.items[j]] = [g.items[j], g.items[i]];
    save();
    render('checklist');
    const li = $(`#view-checklist [data-id="${id}"]`);
    if (li) {
      let b = li.querySelector(`[data-act="${dir < 0 ? 'up' : 'down'}"]`);
      if (!b || b.disabled) b = li.querySelector(`[data-act="${dir < 0 ? 'down' : 'up'}"]`);
      if (b) b.focus();
    }
  }

  function deleteItem(g, id) {
    const i = g.items.findIndex((x) => x.id === id);
    if (i < 0) return;
    const [it] = g.items.splice(i, 1);
    save();
    render('checklist');
    const next = g.items[Math.min(i, g.items.length - 1)];
    if (!(next && focusSel(`#view-checklist [data-id="${next.id}"] [data-act="del"]`))) focusSel(`[data-add="${g.id}"] input`);
    toast(`🗑️ Deleted “${clip(it.text)}”`, () => {
      g.items.splice(Math.min(i, g.items.length), 0, it);
      save();
      render(current);
    });
  }

  function addItemForm(g) {
    const input = h('input', { type: 'text', placeholder: 'Add an item…', maxlength: 200, 'aria-label': `New item for ${g.title}`, enterkeyhint: 'done', autocomplete: 'off' });
    return h('form', {
      class: 'edit-item', 'data-add': g.id, novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const t = input.value.trim();
        if (!t) { input.focus(); return; }
        g.items.push({ id: uid(), text: t.slice(0, 200), done: false });
        save();
        render('checklist');
        focusSel(`[data-add="${g.id}"] input`);
      },
    }, input, h('button', { class: 'btn small', type: 'submit', text: 'Add' }));
  }

  function groupCard(g, today) {
    const isToday = !!(g.days && g.days[0] <= today && today <= g.days[1]);
    const det = h('details', { class: 'card group' + (isToday ? ' today' : ''), 'data-group': g.id });
    det.open = !S.ui.collapsed[g.id];
    det.addEventListener('toggle', () => {
      if (det.open) delete S.ui.collapsed[g.id]; else S.ui.collapsed[g.id] = true;
      save();
    });
    det.append(
      h('summary', null,
        h('span', { class: 'g-emoji', 'aria-hidden': 'true', text: g.emoji || '•' }),
        h('span', null,
          h('span', { class: 'g-title', text: g.title }),
          g.sub ? h('span', { class: 'g-sub', text: g.sub }) : null,
          isToday ? h('span', { class: 'badge', text: 'Today' }) : null),
        h('span', { class: 'g-right' },
          h('span', { class: 'g-count', 'data-count': 'g:' + g.id }),
          h('span', { class: 'chev', 'aria-hidden': 'true', text: '▾' })),
        progressBar('g:' + g.id, '', { decorative: true })),
      h('div', { class: 'g-body' },
        g.items.length
          ? h('ul', { class: 'items' }, g.items.map((it, i) => (editMode ? editItem(g, it, i) : checkItem(g, it))))
          : h('p', { class: 'empty', text: editMode ? 'No items yet — add one below.' : 'No items yet. Tap “Edit lists” to add some.' }),
        editMode ? addItemForm(g) : null));
    return det;
  }

  function renderChecklist(v) {
    const today = dayKey(now());
    fill(v,
      h('div', { class: 'row' },
        h('h1', { class: 'view-title grow' }, 'Checklist'),
        h('button', {
          class: 'btn small subtle', type: 'button', id: 'editToggle', 'aria-pressed': String(editMode),
          text: editMode ? '✓ Done editing' : '✏️ Edit lists',
          onclick: () => { editMode = !editMode; render('checklist'); focusSel('#editToggle'); },
        })),
      h('section', { class: 'card', 'aria-label': 'Overall progress' },
        h('div', { class: 'prog-line' },
          h('span', null, h('strong', null, 'Overall'), ' · ', h('span', { class: 'muted', 'data-count': 'all' }), h('span', { class: 'muted' }, ' ticked')),
          h('span', { class: 'big-pct', 'data-pct': 'all' })),
        progressBar('all', 'Overall checklist progress', { thick: true })),
      editMode ? h('p', { class: 'small muted', text: 'Edit mode: rename items, reorder with ↑ ↓, delete with 🗑, or add new ones at the bottom of each list.' }) : null,
      S.groups.map((g) => groupCard(g, today)));
  }

  /* =====================================================================
     Home
     ===================================================================== */
  const HERO_ART = `
<svg class="hero-art" viewBox="0 0 230 230" aria-hidden="true" focusable="false">
  <defs><mask id="moonCut"><rect width="230" height="230" fill="#fff"/><circle cx="126" cy="106" r="17" fill="#000"/></mask></defs>
  <g class="spin" fill="none" stroke-linecap="round">
    <path d="M115 30 A85 85 0 1 1 30 115" stroke="#6f9bff" stroke-width="7" opacity=".28"/>
    <path d="M115 52 A63 63 0 1 1 52 115" stroke="#9db8ff" stroke-width="5" opacity=".4"/>
    <path d="M115 74 A41 41 0 1 1 74 115" stroke="#f4c95d" stroke-width="4" opacity=".55"/>
    <path d="M200 115 A85 85 0 0 1 160 187" stroke="#f4c95d" stroke-width="3" opacity=".35"/>
  </g>
  <circle cx="115" cy="115" r="34" fill="#f4c95d" opacity=".12"/>
  <circle cx="115" cy="115" r="20" fill="#f4c95d" mask="url(#moonCut)"/>
  <g fill="#ffe29a">
    <path transform="translate(40 52)" d="M0-7L1.8-1.8 7 0 1.8 1.8 0 7-1.8 1.8-7 0-1.8-1.8Z"/>
    <path transform="translate(186 70) scale(.7)" d="M0-7L1.8-1.8 7 0 1.8 1.8 0 7-1.8 1.8-7 0-1.8-1.8Z"/>
    <path transform="translate(70 190) scale(.8)" d="M0-7L1.8-1.8 7 0 1.8 1.8 0 7-1.8 1.8-7 0-1.8-1.8Z"/>
  </g>
</svg>`;

  let cd = null;        // live countdown refs
  let homeKey = '';     // re-render home when stage or day changes

  function countdown(target, label, withDays) {
    const units = withDays ? [['d', 'days'], ['h', 'hours'], ['m', 'min'], ['s', 'sec']] : [['h', 'hours'], ['m', 'min'], ['s', 'sec']];
    const els = {};
    const box = h('div', { class: 'cd' + (withDays ? '' : ' three'), role: 'timer' },
      units.map(([k, u]) => h('div', { class: 'tile' }, (els[k] = h('span', { class: 'num', text: '00' })), h('span', { class: 'unit', text: u }))));
    cd = { target, els, box, withDays, last: '' };
    updateCountdown(now());
    return [h('p', { class: 'cd-label', text: label }), box];
  }

  function updateCountdown(n) {
    if (!cd || !cd.box.isConnected) return;
    let s = Math.max(0, Math.floor((cd.target - n) / 1000));
    const d = Math.floor(s / 86400);
    const hr = cd.withDays ? Math.floor((s % 86400) / 3600) : Math.floor(s / 3600);
    const mi = Math.floor((s % 3600) / 60);
    s %= 60;
    if (cd.els.d) cd.els.d.textContent = pad(d);
    cd.els.h.textContent = pad(hr);
    cd.els.m.textContent = pad(mi);
    cd.els.s.textContent = pad(s);
    const label = `${cd.withDays ? `${d} days, ` : ''}${hr} hours, ${mi} minutes left`;
    if (label !== cd.last) { cd.box.setAttribute('aria-label', label); cd.last = label; }
  }

  function hero(st) {
    cd = null;
    const cls = 'hero' + (st === 'done' ? ' done' : isTrip(st) ? ' trip' : '');
    const inner = h('div', { class: 'hero-inner' });
    if (st === 'pre') {
      inner.append(
        h('p', { class: 'eyebrow', text: 'School trip · Thu 17 Dec 2026' }),
        h('h1', null, 'Thessaloniki ', h('span', { class: 'accent', text: 'awaits' })),
        h('p', { class: 'sub', text: 'Bus leaves school at 08:00 · back around 14:00' }),
        ...countdown(TRIP_START, '🚌 Bus leaves in', true));
    } else if (st === 'dep') {
      inner.append(
        h('p', { class: 'eyebrow', text: '🚌 Trip mode · it’s today!' }),
        h('h1', null, 'Trip ', h('span', { class: 'accent', text: 'day!' })),
        h('p', { class: 'sub', text: 'Be at school by 07:30 — the bus leaves at 08:00.' }),
        ...countdown(TRIP_START, 'Bus leaves in', false));
    } else if (st === 'away') {
      inner.append(
        h('p', { class: 'eyebrow', text: '🚌 Trip mode' }),
        h('h1', null, 'Enjoy ', h('span', { class: 'accent', text: 'Thessaloniki' })),
        h('p', { class: 'sub', text: 'Back at school around 14:00.' }),
        ...countdown(TRIP_BACK, 'Back at school in about', false));
    } else if (st === 'back') {
      inner.append(
        h('p', { class: 'eyebrow', text: '🚌 Trip mode' }),
        h('h1', null, 'Heading ', h('span', { class: 'accent', text: 'home 🏠' })),
        h('p', { class: 'sub', text: 'Should be back at school around now.' }),
        ...countdown(TRIP_END, 'Trip mode ends in', false));
    } else {
      inner.append(
        h('p', { class: 'eyebrow', text: 'Thu 17 Dec 2026' }),
        h('h1', { class: 'hero-done-title', text: 'Trip done ✅' }),
        h('p', { class: 'sub', text: 'Hope it was amazing. Here’s your wrap-up 👇' }));
    }
    return h('section', { class: cls, 'aria-label': 'Trip countdown' }, staticHTML(HERO_ART), inner);
  }

  function todayCard(n) {
    const t = dayKey(n);
    let groups = S.groups.filter((g) => g.days && g.days[0] <= t && t <= g.days[1]);
    let label = 'Today', meta = niceDay(n);
    if (!groups.length) {
      const next = S.groups.filter((g) => g.days && g.days[0] > t)
        .sort((a, b) => (a.days[0] < b.days[0] ? -1 : a.days[0] > b.days[0] ? 1 : 0))[0];
      if (next) { groups = [next]; label = 'Coming up'; meta = niceDay(keyToMs(next.days[0])); }
    }
    const card = h('section', { class: 'card stack', 'aria-labelledby': 'todayH' },
      h('div', { class: 'card-head' }, h('h2', { id: 'todayH', text: `📅 ${label}` }), h('span', { class: 'meta', text: meta })));
    if (!groups.length) {
      card.append(h('p', { class: 'empty', text: 'Nothing scheduled for today 🎒' }));
    }
    for (const g of groups) {
      card.append(
        h('div', { class: 'prog-line' },
          h('h3', null, `${g.emoji} ${g.title}`),
          h('span', { class: 'g-count', 'data-count': 'g:' + g.id })),
        progressBar('g:' + g.id, `${g.title} progress`),
        g.items.length
          ? h('ul', { class: 'items' }, g.items.map((it) => checkItem(g, it)))
          : h('p', { class: 'empty', text: 'No items in this list.' }));
    }
    card.append(h('a', { class: 'btn ghost block', href: '#checklist', text: 'All checklists →' }));
    return card;
  }

  function overallCard() {
    return h('a', { class: 'card stack link-card', href: '#checklist', 'aria-label': 'Overall prep progress — open checklists' },
      h('div', { class: 'prog-line' },
        h('span', null, h('strong', null, '✨ Overall prep'), h('br'), h('span', { class: 'muted small', 'data-count': 'all' }), h('span', { class: 'muted small' }, ' items ticked')),
        h('span', { class: 'big-pct', 'data-pct': 'all' })),
      progressBar('all', '', { thick: true, decorative: true }));
  }

  function packingCard() {
    const packs = S.groups.filter((g) => !g.days);
    if (!packs.length) return null;
    return h('section', { class: 'card stack', 'aria-labelledby': 'packH' },
      h('h2', { id: 'packH', text: '🎒 Packing' }),
      packs.map((g) => h('a', { class: 'pack-row', href: '#checklist' },
        h('span', { class: 'prog-line' }, h('span', { text: `${g.emoji} ${g.title.replace(/^Packing\s*[–-]\s*/, '')}` }), h('span', { class: 'g-count', 'data-count': 'g:' + g.id })),
        progressBar('g:' + g.id, `${g.title} progress`))));
  }

  function cashTotals() {
    const spent = S.cash.log.reduce((a, e) => a + e.cents, 0);
    const start = S.cash.start;
    return { spent, start, left: start == null ? null : start - spent };
  }

  function cashSummary() {
    const { spent, left } = cashTotals();
    const neg = left != null && left < 0;
    return h('div', { class: 'money-tiles' },
      h('div', { class: 'money' }, h('div', { class: 'lbl', text: 'Spent' }), h('div', { class: 'val', text: fmtMoney(spent) })),
      h('div', { class: 'money' + (neg ? ' neg' : '') },
        h('div', { class: 'lbl', text: 'Cash left' }),
        h('div', { class: 'val', text: left == null ? '—' : fmtMoney(left) }),
        neg ? h('div', { class: 'note', text: `⚠️ Over by ${fmtMoney(-left)}` })
          : left == null ? h('div', { class: 'small muted', text: 'Set starting cash' }) : null));
  }

  function purchaseForm(prefix) {
    const err = h('p', { class: 'err', role: 'alert' });
    const what = h('input', { type: 'text', id: prefix + 'What', placeholder: 'e.g. Bougatsa', maxlength: 80, autocomplete: 'off', enterkeyhint: 'next' });
    const amt = h('input', { type: 'text', id: prefix + 'Amt', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', enterkeyhint: 'done' });
    return h('form', {
      class: 'form-grid', novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const c = parseMoney(amt.value);
        if (c == null || c <= 0) { err.textContent = 'Enter an amount like 3,50'; amt.focus(); return; }
        S.cash.log.push({ id: uid(), what: what.value.trim().slice(0, 80) || 'Purchase', cents: c, t: now() });
        save();
        toast(`➕ ${fmtMoney(c)} logged`);
        render(current);
        focusSel('#' + prefix + 'What');
      },
    },
    h('label', { class: 'field' }, 'What', what),
    h('label', { class: 'field' }, 'Amount €', amt),
    h('button', { class: 'btn full', type: 'submit', text: '➕ Log purchase' }),
    h('div', { class: 'full' }, err));
  }

  function cashQuickCard() {
    return h('section', { class: 'card stack', 'aria-labelledby': 'cashQH' },
      h('div', { class: 'card-head' }, h('h2', { id: 'cashQH', text: '💶 Cash' }), h('a', { class: 'meta', href: '#cash', text: 'Full log →' })),
      cashSummary(),
      purchaseForm('home'));
  }

  function wrapUpCard() {
    const { spent } = cashTotals();
    const gifts = statsFor('gifts');
    const all = statsFor('all');
    return h('section', { class: 'card stack', 'aria-labelledby': 'wrapH' },
      h('h2', { id: 'wrapH', text: '📊 Wrap-up' }),
      cashSummary(),
      h('ul', { class: 'quick wide' },
        h('li', null, h('b', null, '🧾 Purchases'), `${S.cash.log.length} · ${fmtMoney(spent)}`),
        h('li', null, h('b', null, '🎁 Gifts'), `${gifts.done}/${gifts.total} bought`),
        h('li', null, h('b', null, '✅ Checklist'), `${all.pct}% done`)));
  }

  /* ----- Meet-up timer ----- */
  function meetTarget() {
    if (!S.meet) return null;
    const [H, M] = S.meet.time.split(':').map(Number);
    return keyToMs(S.meet.date) + (H * 60 + M) * 60000;
  }
  const fmtDur = (s) => {
    const hr = Math.floor(s / 3600), mi = Math.floor((s % 3600) / 60), se = s % 60;
    return hr ? `${hr}:${pad(mi)}:${pad(se)}` : `${pad(mi)}:${pad(se)}`;
  };
  const LEVEL_TEXT = {
    ok: '😌 Plenty of time',
    warn: '🟠 15 minutes or less — start heading back',
    bad: '🔴 5 minutes or less — go to the meeting point now!',
    over: '⏰ Time’s up — you should be at the meeting point!',
  };

  function notifyLine() {
    let text, btn = null;
    const canVibrate = 'vibrate' in navigator;
    if (!('Notification' in window)) text = 'Notifications aren’t available here — sound' + (canVibrate ? ', vibration' : '') + ' and colours still work.';
    else if (Notification.permission === 'granted') text = '🔔 Notifications on.';
    else if (Notification.permission === 'denied') text = '🔕 Notifications blocked — sound' + (canVibrate ? ', vibration' : '') + ' and colours still work.';
    else {
      text = 'Want a notification too?';
      btn = h('button', { class: 'btn small subtle', type: 'button', text: 'Allow notifications', onclick: () => askNotify(true) });
    }
    const extra = canVibrate ? '' : ' (This phone can’t vibrate from web apps.)';
    return h('div', { class: 'row small muted', id: 'notifyLine' }, h('span', { class: 'grow', text: text + extra }), btn);
  }

  function meetCard() {
    const m = S.meet;
    const card = h('section', { class: 'card stack meet-card', id: 'meetCard', 'aria-labelledby': 'meetH' });
    card.append(h('div', { class: 'card-head' },
      h('h2', { id: 'meetH', text: '⏱️ Meet-up timer' }),
      m ? h('span', { class: 'meta', text: `Meet at ${m.time}` }) : null));
    if (!m) {
      const err = h('p', { class: 'err', role: 'alert' });
      const input = h('input', { type: 'time', id: 'meetTime', 'aria-describedby': 'meetHelp', value: meetPrefill || '' });
      card.append(h('form', {
        class: 'stack', novalidate: true,
        onsubmit: (e) => { e.preventDefault(); startMeet(input.value, err, input); },
      },
      h('label', { class: 'field', for: 'meetTime', text: 'What time did the teacher say?' }),
      input, err,
      h('button', { class: 'btn block', type: 'submit', text: '▶️ Start countdown' }),
      h('p', { class: 'small muted', id: 'meetHelp', text: 'Turns orange at 15 min and red at 5 min, with alerts at 15, 5 and 0 min while this app is open. Keep it on screen 🔆' })));
      return card;
    }
    card.append(
      h('div', { class: 'meet-big', id: 'meetBig', role: 'timer', tabindex: '-1', 'aria-label': `Time until meet-up at ${m.time}` }, '--:--'),
      h('p', { class: 'meet-status', id: 'meetStatus', 'aria-live': 'polite' }),
      h('p', { class: 'small muted', id: 'meetOver', hidden: true, style: null }),
      h('div', { class: 'row' },
        h('button', { class: 'btn subtle grow', type: 'button', text: '✎ Change time', onclick: () => clearMeet(m.time) }),
        h('button', { class: 'btn ghost grow', type: 'button', text: '✕ Stop timer', onclick: () => clearMeet('') })),
      h('label', { class: 'switch' },
        h('input', {
          type: 'checkbox', checked: S.ui.alerts,
          onchange: (e) => { S.ui.alerts = e.target.checked; save(); if (S.ui.alerts) unlockAudio(); },
        }),
        h('span', null, 'Sound & vibration alerts')),
      notifyLine());
    meetLevel = '';
    return card;
  }

  let meetPrefill = '';
  let meetLevel = '';

  function startMeet(val, err, input) {
    if (!/^([01]\d|2[0-3]):[0-5]\d/.test(val || '')) { err.textContent = 'Pick a time first.'; input.focus(); return; }
    val = val.slice(0, 5);
    const n = now();
    const [H, M] = val.split(':').map(Number);
    const date = dayKey(n);
    const target = keyToMs(date) + (H * 60 + M) * 60000;
    if (target <= n) { err.textContent = `${val} has already passed today — double-check the time.`; input.focus(); return; }
    const rem = target - n;
    S.meet = { time: val, date, fired: { m15: rem <= 15 * 60e3, m5: rem <= 5 * 60e3, m0: false } };
    meetPrefill = '';
    save();
    unlockAudio();
    askNotify(false);
    requestWake();
    render('home');
    updateMeet(now());
    focusSel('#meetBig');
  }

  function clearMeet(prefill) {
    S.meet = null;
    meetPrefill = prefill || '';
    save();
    releaseWake();
    render('home');
    updateMeet(now());
    focusSel('#meetTime');
  }

  function updateMeet(n) {
    const chip = $('#meetChip');
    const t = meetTarget();
    if (t == null) { if (chip) chip.hidden = true; return; }
    const remS = Math.ceil((t - n) / 1000);
    const level = remS <= 0 ? 'over' : remS <= 300 ? 'bad' : remS <= 900 ? 'warn' : 'ok';
    const text = remS <= 0 ? '00:00' : fmtDur(remS);

    const f = S.meet.fired;
    if (remS <= 0 && !f.m0) { f.m0 = f.m5 = f.m15 = true; save(); fireAlert(0); }
    else if (remS <= 300 && remS > 0 && !f.m5) { f.m5 = f.m15 = true; save(); fireAlert(5); }
    else if (remS <= 900 && remS > 300 && !f.m15) { f.m15 = true; save(); fireAlert(15); }

    const card = $('#meetCard');
    const big = $('#meetBig');
    if (card && big) {
      big.textContent = text;
      if (level !== meetLevel) {
        card.classList.remove('ok', 'warn', 'bad', 'over');
        card.classList.add(level);
        $('#meetStatus').textContent = LEVEL_TEXT[level];
        meetLevel = level;
      }
      const over = $('#meetOver');
      if (remS < 0) { over.hidden = false; over.textContent = `Over by ${fmtDur(-remS)}`; } else over.hidden = true;
    }
    if (chip) {
      chip.hidden = current === 'home';
      chip.textContent = `⏱ ${remS <= 0 ? 'Now!' : text}`;
      chip.className = 'meet-chip ' + level;
      chip.setAttribute('aria-label', remS <= 0 ? 'Meet-up time is now — open timer' : `Meet-up in ${text} — open timer`);
    }
    if (remS < -15 * 60) releaseWake();
  }

  /* ----- Alerts: vibration, sound (Web Audio), notifications — all optional ----- */
  function buzz(pattern) { try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* unsupported */ } }

  let audioCtx = null;
  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      g.gain.value = 0;
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.02);
    } catch (e) { /* no audio */ }
  }
  function beep(times, freq) {
    try {
      if (!audioCtx) unlockAudio();
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t0 = audioCtx.currentTime + 0.05;
      for (let i = 0; i < times; i++) {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        const s = t0 + i * 0.45;
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.5, s + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.35);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(s); o.stop(s + 0.4);
      }
    } catch (e) { /* no audio */ }
  }
  function askNotify(fromButton) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'default') return;
      const p = Notification.requestPermission();
      if (p && typeof p.then === 'function') {
        p.then(() => { const line = $('#notifyLine'); if (line) line.replaceWith(notifyLine()); })
          .catch(() => { if (fromButton) toast('Notifications aren’t available here.'); });
      }
    } catch (e) { if (fromButton) toast('Notifications aren’t available here.'); }
  }
  function notify(title, body) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      const opts = { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'meetup', renotify: true };
      const fallback = () => { try { new Notification(title, opts); } catch (e) { /* not allowed */ } };
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready.then((r) => r.showNotification(title, opts)).catch(fallback);
      } else fallback();
    } catch (e) { /* ignore */ }
  }
  function fireAlert(min) {
    const at = S.meet ? S.meet.time : '';
    const msg = min === 0 ? `⏰ Time’s up! Meet-up was ${at}.` : `⏱️ ${min} minutes until meet-up (${at})`;
    toast(msg);
    if (!S.ui.alerts) return;
    buzz(min === 0 ? [500, 200, 500, 200, 800] : min === 5 ? [300, 150, 300] : [250]);
    beep(min === 0 ? 3 : min === 5 ? 2 : 1, min === 0 ? 880 : 660);
    notify(min === 0 ? 'Meet-up time!' : `Meet-up in ${min} min`, msg);
  }

  /* ----- Keep the screen awake while a meet-up timer runs (if supported) ----- */
  let wakeLock = null;
  async function requestWake() {
    try {
      if (!S.meet || wakeLock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (e) { wakeLock = null; }
  }
  function releaseWake() {
    if (!wakeLock) return;
    try { wakeLock.release(); } catch (e) { /* ignore */ }
    wakeLock = null;
  }

  function renderHome(v) {
    const n = now(), st = stage(n);
    homeKey = st + dayKey(n);
    let parts;
    if (st === 'pre') parts = [hero(st), todayCard(n), overallCard(), packingCard(), meetCard()];
    else if (st === 'dep') parts = [hero(st), todayCard(n), packingCard(), meetCard(), cashQuickCard()];
    else if (st === 'away' || st === 'back') parts = [hero(st), meetCard(), cashQuickCard(), todayCard(n)];
    else parts = [hero(st), wrapUpCard()];
    fill(v, parts);
  }

  /* =====================================================================
     Cash
     ===================================================================== */
  let lastCashDel = null;

  function deleteCash(id) {
    const i = S.cash.log.findIndex((e) => e.id === id);
    if (i < 0) return;
    const [entry] = S.cash.log.splice(i, 1);
    lastCashDel = { entry, i };
    save();
    render('cash');
    focusSel('#logH');
    toast(`🗑️ Deleted ${entry.what} (${fmtMoney(entry.cents)})`, undoCash);
  }
  function undoCash() {
    if (!lastCashDel) return;
    S.cash.log.splice(Math.min(lastCashDel.i, S.cash.log.length), 0, lastCashDel.entry);
    lastCashDel = null;
    save();
    render(current);
    toast('↩️ Restored');
  }

  function renderCash(v) {
    const start = S.cash.start;
    const errS = h('p', { class: 'err', role: 'alert' });
    const startIn = h('input', { type: 'text', inputmode: 'decimal', id: 'startCash', placeholder: 'e.g. 50', value: start == null ? '' : centsToInput(start), autocomplete: 'off' });
    const log = [...S.cash.log].reverse();
    fill(v,
      h('h1', { class: 'view-title' }, '💶 Cash'),
      h('p', { class: 'lede', text: 'Log what you spend so you never run dry mid-trip.' }),
      h('section', { class: 'card', 'aria-label': 'Cash summary', 'aria-live': 'polite' }, cashSummary()),
      h('section', { class: 'card stack', 'aria-labelledby': 'startH' },
        h('h2', { id: 'startH', text: 'Starting cash' }),
        h('form', {
          class: 'form-grid', novalidate: true,
          onsubmit: (e) => {
            e.preventDefault();
            const c = parseMoney(startIn.value);
            if (c == null) { errS.textContent = 'Enter an amount like 50 or 42,50'; startIn.focus(); return; }
            S.cash.start = c;
            save();
            toast(`💶 Starting cash set to ${fmtMoney(c)}`);
            render('cash');
            focusSel('#cashWhat');
          },
        },
        h('label', { class: 'field' }, 'Cash in your wallet (€)', startIn),
        h('button', { class: 'btn', type: 'submit', text: start == null ? 'Set' : 'Update' }),
        h('div', { class: 'full' }, errS))),
      h('section', { class: 'card stack', 'aria-labelledby': 'addH' },
        h('h2', { id: 'addH', text: 'Log a purchase' }),
        purchaseForm('cash')),
      h('section', { class: 'card stack', 'aria-labelledby': 'logH' },
        h('div', { class: 'card-head' },
          h('h2', { id: 'logH', tabindex: '-1', text: 'Purchases' }),
          h('span', { class: 'meta', text: `${log.length} ${log.length === 1 ? 'item' : 'items'}` })),
        lastCashDel ? h('button', { class: 'btn subtle small', type: 'button', text: `↩️ Undo delete (${clip(lastCashDel.entry.what, 18)})`, onclick: undoCash }) : null,
        log.length
          ? h('ul', { class: 'log' }, log.map((e) => h('li', null,
            h('span', { class: 'what' }, e.what, e.t ? h('span', { class: 'when', text: `${niceDay(e.t)} · ${hhmm(e.t)}` }) : null),
            h('span', { class: 'amt', text: fmtMoney(e.cents) }),
            h('button', { class: 'iconbtn del', type: 'button', 'aria-label': `Delete ${e.what}, ${fmtMoney(e.cents)}`, text: '🗑', onclick: () => deleteCash(e.id) }))))
          : h('p', { class: 'empty', text: 'No purchases yet. Bougatsa counts 🥐' })));
  }

  /* =====================================================================
     Gifts
     ===================================================================== */
  let giftEditId = null;

  function giftBudgetText() {
    const planned = S.gifts.reduce((a, g) => a + (g.max || 0), 0);
    const toBuy = S.gifts.filter((g) => !g.bought).reduce((a, g) => a + (g.max || 0), 0);
    return planned ? `Budget ${fmtMoney(planned)} · ${fmtMoney(toBuy)} still to buy` : 'Add a max € to plan your budget';
  }

  function giftRow(g) {
    if (giftEditId === g.id) {
      const n = h('input', { type: 'text', value: g.name, maxlength: 80, 'aria-label': 'Gift name', id: 'giftEditName' });
      const m = h('input', { type: 'text', inputmode: 'decimal', value: g.max == null ? '' : centsToInput(g.max), placeholder: 'max €', 'aria-label': 'Max €' });
      const err = h('p', { class: 'err', role: 'alert' });
      return h('li', { 'data-id': g.id }, h('form', {
        class: 'form-grid edit-box', novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const name = n.value.trim();
          const mx = m.value.trim() ? parseMoney(m.value) : null;
          if (!name) { err.textContent = 'Give it a name.'; n.focus(); return; }
          if (m.value.trim() && mx == null) { err.textContent = 'Max should be an amount like 15 or 9,90.'; m.focus(); return; }
          g.name = name.slice(0, 80); g.max = mx;
          giftEditId = null;
          save();
          render('gifts');
          focusSel(`#view-gifts [data-id="${g.id}"] input`);
        },
      }, n, m,
      h('div', { class: 'row full' },
        h('button', { class: 'btn small', type: 'submit', text: 'Save' }),
        h('button', { class: 'btn small ghost', type: 'button', text: 'Cancel', onclick: () => { giftEditId = null; render('gifts'); focusSel(`#view-gifts [data-id="${g.id}"] input`); } })),
      h('div', { class: 'full' }, err)));
    }
    return h('li', { class: 'row-item', 'data-id': g.id },
      h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', checked: g.bought,
          onchange: (e) => { g.bought = e.target.checked; save(); syncProgress(); const b = $('#giftBudget'); if (b) b.textContent = giftBudgetText(); if (g.bought) buzz(12); },
        }),
        h('span', { class: 'box', 'aria-hidden': 'true' }),
        h('span', { class: 'txt' }, g.name, g.max != null ? h('span', { class: 'sub-line', text: `max ${fmtMoney(g.max)}` }) : null)),
      h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Edit ${g.name}`, text: '✎', onclick: () => { giftEditId = g.id; render('gifts'); focusSel('#giftEditName'); } }),
      h('button', {
        class: 'iconbtn del', type: 'button', 'aria-label': `Delete ${g.name}`, text: '🗑',
        onclick: () => {
          const i = S.gifts.findIndex((x) => x.id === g.id);
          if (i < 0) return;
          const [gone] = S.gifts.splice(i, 1);
          save();
          render('gifts');
          focusSel('#giftName');
          toast(`🗑️ Deleted “${clip(gone.name)}”`, () => { S.gifts.splice(Math.min(i, S.gifts.length), 0, gone); save(); render(current); });
        },
      }));
  }

  function renderGifts(v) {
    const nameIn = h('input', { type: 'text', id: 'giftName', placeholder: 'e.g. Mum – loukoumi', maxlength: 80, autocomplete: 'off' });
    const maxIn = h('input', { type: 'text', inputmode: 'decimal', placeholder: '10', autocomplete: 'off' });
    const err = h('p', { class: 'err', role: 'alert' });
    fill(v,
      h('h1', { class: 'view-title' }, '🎁 Gifts'),
      h('section', { class: 'card stack', 'aria-label': 'Gift progress' },
        h('div', { class: 'prog-line' },
          h('strong', null, h('span', { 'data-count': 'gifts' }), ' bought'),
          h('span', { class: 'big-pct', 'data-pct': 'gifts' })),
        progressBar('gifts', 'Gifts bought', { thick: true }),
        h('p', { class: 'small muted', id: 'giftBudget', style: null, text: giftBudgetText() })),
      h('section', { class: 'card stack', 'aria-labelledby': 'giftAddH' },
        h('h2', { id: 'giftAddH', text: 'Add a gift' }),
        h('form', {
          class: 'form-grid', novalidate: true,
          onsubmit: (e) => {
            e.preventDefault();
            const name = nameIn.value.trim();
            const mx = maxIn.value.trim() ? parseMoney(maxIn.value) : null;
            if (!name) { err.textContent = 'Who’s it for / what is it?'; nameIn.focus(); return; }
            if (maxIn.value.trim() && mx == null) { err.textContent = 'Max should be an amount like 15 or 9,90.'; maxIn.focus(); return; }
            S.gifts.push({ id: uid(), name: name.slice(0, 80), max: mx, bought: false });
            save();
            render('gifts');
            focusSel('#giftName');
          },
        },
        h('label', { class: 'field' }, 'Name', nameIn),
        h('label', { class: 'field' }, 'Max €', maxIn),
        h('button', { class: 'btn full', type: 'submit', text: '＋ Add gift' }),
        h('div', { class: 'full' }, err))),
      h('section', { class: 'card stack', 'aria-labelledby': 'giftListH' },
        h('h2', { id: 'giftListH', text: 'Gift list' }),
        S.gifts.length
          ? h('ul', { class: 'items' }, S.gifts.map(giftRow))
          : h('p', { class: 'empty', text: 'No gifts yet — who are you bringing something back for? 💝' })));
  }

  /* =====================================================================
     Camera cheat-sheet (static)
     ===================================================================== */
  const CAMS = [
    { emoji: '📸', name: 'Honor 200 Pro', role: 'Photos', tips: [
      ['Flash off', ' — it flattens faces and bounces off glass.'],
      ['Lower the exposure', ' a little: tap the subject, then drag the ☀️ slider down so bright lights don’t blow out.'],
    ] },
    { emoji: '🎬', name: 'iPhone 13 Pro on DJI Osmo Mobile 7', role: 'Video', tips: [
      ['4K at 30 fps', ' — Settings › Camera › Record Video.'],
      ['0.5×', ' for wide shots: streets, the waterfront, the whole group.'],
      ['Slow, smooth pans', ' — let the Osmo do the work.'],
    ] },
    { emoji: '📷', name: 'Nikon Coolpix S8100', role: 'Retro shots', tips: [
      ['Outside the show', ' only — street scenes, friends, group photos.'],
      ['Go for the vibe', ' — that nostalgic 2010s look is the whole point.'],
    ] },
    { emoji: '💡', name: 'Projector flicker fix', role: 'Blackmagic Camera', tips: [
      ['Shoot 25 fps', ' in Blackmagic Camera when filming projected screens.'],
      ['Shutter 1/50 (180°)', ' matches Greece’s 50 Hz mains, which usually kills the flicker.'],
      ['Still banding?', ' Try 1/100, or nudge the shutter until the bands stop.'],
    ] },
    { emoji: '💻', name: 'Lenovo V15 G4', role: 'Edit · watch · code', tips: [
      ['Copy, don’t move', ' clips off the iPhone (Lightning cable) — keep the originals until you’re home.'],
      ['Edit light', ' — 4K is heavy for a budget laptop: use your editor’s proxy / optimized-media option or a 1080p timeline.'],
      ['iPhone clips won’t play?', ' They’re HEVC. On Windows, get Microsoft’s HEVC Video Extensions before the trip — or set iPhone Settings › Camera › Formats › Most Compatible (bigger files).'],
      ['Battery', ' — dim the screen and plug into the UGREEN while editing; rendering drains it fast.'],
      ['Don’t hotspot downloads', ' over COSMOTE — movies, repos and dependencies come from home Wi-Fi.'],
    ] },
  ];

  function renderCamera(v) {
    fill(v,
      h('h1', { class: 'view-title' }, '📷 Camera'),
      h('section', { class: 'card stack', 'aria-labelledby': 'whoH' },
        h('h2', { id: 'whoH', text: 'Who shoots what' }),
        h('ul', { class: 'quick' },
          h('li', null, h('b', null, 'Photos'), 'Honor 200 Pro'),
          h('li', null, h('b', null, 'Video'), 'iPhone 13 Pro on Osmo'),
          h('li', null, h('b', null, 'Retro'), 'Nikon (outside the show)'),
          h('li', null, h('b', null, 'Screens'), 'Blackmagic Camera · 25 fps'),
          h('li', null, h('b', null, 'Editing'), 'Lenovo V15 G4 + UGREEN'))),
      CAMS.map((c) => h('section', { class: 'card cam', 'aria-label': c.name },
        h('span', { class: 'cam-emoji', 'aria-hidden': 'true', text: c.emoji }),
        h('span', { class: 'role', text: c.role }),
        h('h2', { text: c.name }),
        h('ul', null, c.tips.map(([b, rest]) => h('li', null, h('strong', null, b), rest))))));
  }

  /* =====================================================================
     Settings: export / import / reset
     ===================================================================== */
  let swState = 'unsupported';
  const exportJSON = () => JSON.stringify(Object.assign({ app: 'thessaloniki-trip', exportedAt: new Date().toISOString() }, S), null, 2);

  async function copyText(text, ta) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch (e) { /* fall back */ }
    try {
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      return document.execCommand('copy');
    } catch (e) { return false; }
  }

  function renderSettings(v) {
    const json = exportJSON();
    const out = h('textarea', { id: 'exportBox', readOnly: true, rows: 6, 'aria-label': 'Exported data (JSON)' });
    out.value = json;
    const inp = h('textarea', { id: 'importBox', rows: 6, placeholder: 'Paste exported JSON here…', 'aria-label': 'Data to import (JSON)', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' });
    const impErr = h('p', { class: 'err', role: 'alert' });
    const swText = {
      ready: '✅ Ready to work offline',
      installing: '⏳ Preparing offline mode…',
      error: '⚠️ Offline mode couldn’t start (open it once over https).',
      unsupported: '⚠️ Offline mode needs https (or localhost).',
    }[swState];

    fill(v,
      h('div', { class: 'row' },
        h('h1', { class: 'view-title grow' }, '⚙️ Settings'),
        h('a', { class: 'btn small ghost', href: '#home', text: '← Back' })),
      h('section', { class: 'card stack', 'aria-labelledby': 'expH' },
        h('h2', { id: 'expH', text: 'Export / backup' }),
        h('p', { class: 'small muted', text: 'Copies everything (checklists, cash, gifts, timer) as JSON. Paste it into Notes to keep a backup.' }),
        h('button', {
          class: 'btn block', type: 'button', text: '📋 Copy all data',
          onclick: async () => { const ok = await copyText(exportJSON(), out); toast(ok ? '📋 Copied to clipboard' : 'Couldn’t copy — select the text below and copy it manually'); },
        }),
        out),
      h('section', { class: 'card stack', 'aria-labelledby': 'impH' },
        h('h2', { id: 'impH', text: 'Import' }),
        h('p', { class: 'small muted', text: 'Replaces all current data with a backup.' }),
        inp, impErr,
        h('button', {
          class: 'btn subtle block', type: 'button', text: '📥 Import data',
          onclick: async () => {
            impErr.textContent = '';
            let parsed;
            try { parsed = JSON.parse(inp.value); } catch (e) { impErr.textContent = 'That isn’t valid JSON — paste the whole export.'; inp.focus(); return; }
            if (!isObj(parsed) || (parsed.app && parsed.app !== 'thessaloniki-trip') || !['groups', 'cash', 'gifts', 'meet'].some((k) => k in parsed)) {
              impErr.textContent = 'This doesn’t look like a Thessaloniki Trip export.'; inp.focus(); return;
            }
            if (!(await confirmBox('Import backup?', 'This replaces everything currently in the app.', 'Import', true))) return;
            S = normalize(parsed);
            S.ui.offlineToast = true;
            editMode = false; giftEditId = null; lastCashDel = null;
            save();
            toast('✅ Data imported');
            render('settings');
          },
        })),
      h('section', { class: 'card stack', 'aria-labelledby': 'resetH' },
        h('h2', { id: 'resetH', text: 'Reset' }),
        h('p', { class: 'small muted', text: 'Back to the original checklists. Deletes cash log, gifts and timer.' }),
        h('button', {
          class: 'btn danger block', type: 'button', text: '🧹 Reset everything',
          onclick: async () => {
            if (!(await confirmBox('Reset everything?', 'All ticks, edits, purchases and gifts will be deleted. Tip: copy a backup first.', 'Reset', true))) return;
            S = defaultState();
            S.ui.offlineToast = true;
            editMode = false; giftEditId = null; lastCashDel = null; meetPrefill = '';
            releaseWake();
            save();
            toast('🧹 Reset done');
            location.hash = '#home';
          },
        })),
      h('section', { class: 'card stack', 'aria-labelledby': 'aboutH' },
        h('h2', { id: 'aboutH', text: 'About' }),
        h('ul', { class: 'quick small' },
          h('li', null, h('b', null, 'Offline'), swText),
          h('li', null, h('b', null, 'Storage'), storageOK ? '✅ Saved on this device only' : '⚠️ Not saving (private mode?)'),
          h('li', null, h('b', null, 'Clock'), `Athens time ${niceDay(now())} ${hhmm(now())}${simOffset ? ' (preview)' : ''}`)),
        h('p', { class: 'small muted', text: 'Preview trip mode: add ?now=2026-12-17T10:00 to the address. Nothing ever leaves your phone — no accounts, no tracking.' })));
  }

  /* =====================================================================
     Router + main loop
     ===================================================================== */
  const VIEWS = ['home', 'checklist', 'cash', 'gifts', 'camera', 'settings'];
  const TITLES = { home: '', checklist: 'Checklist', cash: 'Cash', gifts: 'Gifts', camera: 'Camera', settings: 'Settings' };
  const renderers = { home: renderHome, checklist: renderChecklist, cash: renderCash, gifts: renderGifts, camera: renderCamera, settings: renderSettings };
  let current = 'home';

  function render(name) {
    const v = document.getElementById('view-' + name);
    if (!v) return;
    renderers[name](v);
    syncProgress(v);
  }

  function route(initial) {
    let name = (location.hash || '').slice(1);
    if (name === 'main') return; // skip-link
    if (!VIEWS.includes(name)) name = 'home';
    current = name;
    for (const n of VIEWS) document.getElementById('view-' + n).hidden = n !== name;
    for (const a of $$('.tabbar a')) {
      if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    const sb = $('#settingsBtn');
    if (name === 'settings') sb.setAttribute('aria-current', 'page'); else sb.removeAttribute('aria-current');
    document.title = (TITLES[name] ? TITLES[name] + ' · ' : '') + 'Thessaloniki Trip';
    render(name);
    updateMeet(now());
    if (!initial) {
      window.scrollTo(0, 0);
      $('#main').focus({ preventScroll: true });
    }
  }

  function tick() {
    const n = now();
    if (current === 'home' && !document.hidden) {
      if (stage(n) + dayKey(n) !== homeKey) {
        // don't wipe a half-typed form at a stage change; try again next second
        const typing = document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && $('#view-home').contains(document.activeElement);
        if (!typing) render('home');
      } else updateCountdown(n);
    }
    updateMeet(n);
  }
  function loop() { tick(); setTimeout(loop, 1000 - (Date.now() % 1000) + 10); }

  function init() {
    $('.skip').addEventListener('click', (e) => { e.preventDefault(); $('#main').focus(); });
    window.addEventListener('hashchange', () => route(false));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { tick(); requestWake(); }
    });
    // iOS only allows sound after a user gesture: unlock on the first tap if a timer is running.
    const unlockOnce = () => { if (S.meet) { unlockAudio(); document.removeEventListener('pointerdown', unlockOnce, true); } };
    document.addEventListener('pointerdown', unlockOnce, true);

    route(true);
    loop();
    if (S.meet) requestWake();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      swState = 'installing';
      navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => {
        swState = 'ready';
        if (current === 'settings') render('settings');
        if (!S.ui.offlineToast) {
          S.ui.offlineToast = true;
          save();
          toast('✅ Saved for offline use — works without internet now');
        }
      }).catch(() => { swState = 'error'; if (current === 'settings') render('settings'); });
    }

    // Test/debug hook (harmless): lets automated tests read state.
    window.__trip = { get state() { return S; }, parseMoney, fmtMoney, now, stage };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
