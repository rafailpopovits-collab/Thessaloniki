/* Thessaloniki Trip: offline-first PWA. Vanilla JS, no dependencies, no network calls. */
(() => {
  'use strict';

  const KEY = 'thessaloniki-trip:v1';
  const SCHEMA = 3;
  const VERSION = '10';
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

  // Preview: ?now=2026-12-17T10:00 runs the app on a simulated Athens clock (it keeps ticking).
  // Nothing is saved while previewing, so real data is never touched.
  let simOffset = 0;
  let previewing = false;
  try {
    const q = new URLSearchParams(location.search).get('now');
    const m = q && /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(q);
    if (m) {
      const target = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
      if (Number.isFinite(target)) { simOffset = target - athensWall(Date.now()); previewing = true; }
    }
  } catch (e) { simOffset = 0; previewing = false; }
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

  /** pre → dep (trip day, before the bus) → away → back (14–16h) → done */
  function stage(n) {
    if (n < TRIP_DAY) return 'pre';
    if (n < TRIP_START) return 'dep';
    if (n < TRIP_BACK) return 'away';
    if (n < TRIP_END) return 'back';
    return 'done';
  }

  /* =====================================================================
     Money: integer cents; accepts "4,50", "4.50", "€ 1.234,50", ",5".
     ===================================================================== */
  function parseMoney(input) {
    let s = String(input == null ? '' : input).trim().replace(/[€\s ]/g, '').replace(/^eur/i, '');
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

  /** Lists added in schema v3. They stay out of the "ready for the trip" total. */
  const EXTRA_GROUPS = new Set(['shots', 'after']);
  const V3_GROUPS = [
    ['shots', 'Shot list', 'Clips to film', null, ['The bus ride', 'White Tower', 'Waterfront walk', 'Aristotelous Square', 'Street food close-up', 'Group shot']],
    ['after', 'After the trip', '18 Dec', ['2026-12-18', '2026-12-18'], ['Copy iPhone and Nikon footage to the laptop or NAS', 'Back it up a second time', 'Check the copies open, then free space on the phone', 'Send friends their photos', 'Give out the gifts']],
  ];
  function addV3Groups(groups) {
    for (const [id, title, sub, days, items] of V3_GROUPS) {
      if (groups.some((g) => g.id === id)) continue;
      groups.push({ id, title, sub, days, items: items.map((text) => ({ id: uid(), text, done: false })) });
    }
    return groups;
  }
  const defaultPlan = () => [['07:30', 'Be at school'], ['08:00', 'Bus leaves'], ['14:00', 'Back at school']]
    .map(([time, what]) => ({ id: uid(), time, what }));

  function defaultGroups() {
    const mk = (id, title, sub, days, items) =>
      ({ id, title, sub, days, items: items.map((text) => ({ id: uid(), text, done: false })) });
    return addV3Groups(addV2Items([
      mk('sun', 'Sunday', '13 Dec', ['2026-12-13', '2026-12-13'], [
        'Free 10+ GB on iPhone (offload to NAS)',
        'Install DJI Mimo, Blackmagic Camera, Skroutz',
        'Pair Osmo + test a 360° pan in a dark room',
      ]),
      mk('montue', 'Mon–Tue', '14–15 Dec', ['2026-12-14', '2026-12-15'], [
        'Get cash in small notes',
        'Decide gift list',
        'Empty Nikon SD card + charge battery',
      ]),
      mk('wed', 'Wednesday night', '16 Dec', ['2026-12-16', '2026-12-16'], [
        'Charge 2 phones, Apple Watch, power bank, Osmo, Nikon',
        'Pack bag',
        'Check COSMOTE data',
        'Turn off auto-upload',
        'Set alarm + outfit ready',
      ]),
      mk('thu', 'Thursday morning', '17 Dec', ['2026-12-17', '2026-12-17'], [
        'Unplug everything at 100%',
        'Cash, ID, cards in bag',
        'At school by 07:30',
      ]),
      mk('pack-tech', 'Packing – Tech', '', null, [
        'iPhone 13 Pro',
        'Honor 200 Pro',
        'Apple Watch',
        'Power bank + USB-C + Lightning cables',
        'DJI Osmo Mobile 7 + clamp',
        'Nikon Coolpix S8100',
        'Earbuds',
      ]),
      mk('pack-money', 'Packing – Money/docs', '', null, [
        'Cash in small notes',
        'Bank card (kept separate)',
        'Student ID',
        'Permission form',
      ]),
      mk('pack-comfort', 'Packing – Comfort', '', null, [
        'Warm jacket',
        'Comfy shoes',
        'Water + snack',
        'Tissues / sanitiser',
        'Foldable tote bag',
      ]),
    ]));
  }

  /** Starting budget: €120 saved + dad's usual €20. Editable in the Cash tab. */
  function defaultBudget() {
    return [
      { id: 'budget-food', what: 'Food and drinks, on the trip', cents: 2000 },
      { id: 'budget-shoes', what: 'Shoes and clothes, after the trip', cents: 12000 },
    ];
  }

  function defaultState() {
    return {
      v: SCHEMA,
      groups: defaultGroups(),
      cash: { start: null, log: [], budget: defaultBudget() },
      gifts: [],
      meet: null,
      plan: defaultPlan(),
      contacts: [],
      bus: null,
      ui: { collapsed: {}, alerts: true, offlineToast: false },
    };
  }

  const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const isDayKey = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const isCents = (v) => Number.isInteger(v) && v >= 0 && v <= 1e9;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
  const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  /** Digits, spaces and a leading +; empty when it can't be a phone number. */
  function cleanPhone(v) {
    const s = str(v, 24).replace(/[^\d+ ]/g, '').replace(/(?!^)\+/g, '').trim();
    return s.replace(/\D/g, '').length >= 3 ? s : '';
  }

  /** Coerce anything (old versions, imports, hand-edited JSON) into a valid state. */
  function normalize(raw) {
    const out = defaultState();
    if (!isObj(raw)) return out;
    const seen = new Set();
    const id = (v) => {
      let x = typeof v === 'string' && ID_RE.test(v) ? v : uid();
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
        return { id: id(g.id), title: str(g.title, 60) || 'List', sub: str(g.sub, 40), days, items };
      }).filter(Boolean);
      const ver = typeof raw.v === 'number' ? raw.v : 1;
      if (groups.length) {
        if (ver < 2) addV2Items(groups);
        if (ver < 3) addV3Groups(groups);
        out.groups = groups;
      }
    }

    if (isObj(raw.cash)) {
      out.cash.start = isCents(raw.cash.start) ? raw.cash.start : null;
      if (Array.isArray(raw.cash.log)) {
        out.cash.log = raw.cash.log.slice(0, 2000).map((e) => (isObj(e) && isCents(e.cents) && e.cents > 0
          ? { id: id(e.id), what: str(e.what, 80) || 'Purchase', cents: e.cents, t: Number.isFinite(e.t) ? e.t : 0 }
          : null)).filter(Boolean);
      }
      if (Array.isArray(raw.cash.budget)) {
        out.cash.budget = raw.cash.budget.slice(0, 100).map((e) => (isObj(e) && isCents(e.cents) && e.cents > 0 && str(e.what, 60)
          ? { id: id(e.id), what: str(e.what, 60), cents: e.cents }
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
      out.meet = {
        time: raw.meet.time, date: raw.meet.date, place: str(raw.meet.place, 60),
        fired: { m15: f.m15 === true, m5: f.m5 === true, m0: f.m0 === true },
      };
    }

    if (Array.isArray(raw.plan)) {
      out.plan = raw.plan.slice(0, 100).map((p) => (isObj(p) && isTime(p.time) && str(p.what, 80)
        ? { id: id(p.id), time: p.time, what: str(p.what, 80) } : null)).filter(Boolean);
    }
    if (Array.isArray(raw.contacts)) {
      out.contacts = raw.contacts.slice(0, 50).map((c) => (isObj(c) && str(c.name, 40) && cleanPhone(c.phone)
        ? { id: id(c.id), name: str(c.name, 40), phone: cleanPhone(c.phone) } : null)).filter(Boolean);
    }
    const b = raw.bus;
    if (isObj(b) && Number.isFinite(b.lat) && Number.isFinite(b.lon) && Math.abs(b.lat) <= 90 && Math.abs(b.lon) <= 180) {
      out.bus = { lat: b.lat, lon: b.lon, acc: Number.isFinite(b.acc) ? b.acc : 0, t: Number.isFinite(b.t) ? b.t : 0, note: str(b.note, 60) };
    }

    if (isObj(raw.ui)) {
      if (isObj(raw.ui.collapsed)) {
        for (const k of Object.keys(raw.ui.collapsed)) {
          if (raw.ui.collapsed[k] === true && ID_RE.test(k)) out.ui.collapsed[k] = true;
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
    if (previewing) return true; // previews never overwrite real data
    try {
      localStorage.setItem(KEY, JSON.stringify(S));
      storageOK = true;
      return true;
    } catch (e) {
      if (storageOK) toast('Couldn’t save on this phone. Storage may be full, or this is a private tab.');
      storageOK = false;
      return false;
    }
  }

  /* =====================================================================
     DOM helpers (no innerHTML with user data; text goes in via textContent)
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

  /* ----- Line icons: 24px grid, 1.5px stroke, drawn for this app ----- */
  const ICONS = {
    check: '<path d="M5 12.5l4.25 4.25L19 7"/>',
    chevron: '<path d="M6.5 9.25 12 14.75l5.5-5.5"/>',
    up: '<path d="M12 19.25V4.75M6.25 10.5 12 4.75l5.75 5.75"/>',
    down: '<path d="M12 4.75v14.5M6.25 13.5 12 19.25l5.75-5.75"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    edit: '<path d="M4.5 19.5l1-4L16 5a2.1 2.1 0 0 1 3 3L8.5 18.5z"/><path d="M14.5 6.5l3 3"/>',
    trash: '<path d="M4.5 6.75h15M9.25 6.75v-2h5.5v2"/><path d="M6.5 6.75l.9 12.6a1 1 0 0 0 1 .9h7.2a1 1 0 0 0 1-.9l.9-12.6"/><path d="M10.25 10.5v6M13.75 10.5v6"/>',
    undo: '<path d="M9 13.75 4.25 9 9 4.25"/><path d="M4.25 9h10a5.5 5.5 0 0 1 0 11H10.5"/>',
    copy: '<rect x="8.25" y="8.25" width="11.5" height="11.5" rx="1.5"/><path d="M15.75 8.25v-2.5a1.5 1.5 0 0 0-1.5-1.5h-8.5a1.5 1.5 0 0 0-1.5 1.5v8.5a1.5 1.5 0 0 0 1.5 1.5h2.5"/>',
    download: '<path d="M12 4.25v11M7.25 10.5 12 15.25l4.75-4.75M4.75 19.75h14.5"/>',
    file: '<path d="M13.75 3.75H7a1.5 1.5 0 0 0-1.5 1.5v13.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z"/><path d="M13.75 3.75V8.5h4.75"/>',
    clock: '<circle cx="12" cy="12" r="8.25"/><path d="M12 7.5V12l3 2"/>',
    stop: '<rect x="6.75" y="6.75" width="10.5" height="10.5" rx="1.5"/>',
    bell: '<path d="M6.25 16.75V11a5.75 5.75 0 0 1 11.5 0v5.75l1.5 1.75H4.75z"/><path d="M10 20.5a2.1 2.1 0 0 0 4 0"/>',
    pin: '<path d="M12 20.75s-6.25-5.6-6.25-10.5a6.25 6.25 0 0 1 12.5 0c0 4.9-6.25 10.5-6.25 10.5z"/><circle cx="12" cy="10.25" r="2.25"/>',
    phone: '<rect x="6.75" y="2.75" width="10.5" height="18.5" rx="1.75"/><path d="M12 7.5v7M9.25 12 12 14.75 14.75 12"/>',
    refresh: '<path d="M19.25 12a7.25 7.25 0 1 1-2.1-5.1"/><path d="M19.25 4.75v4.5h-4.5"/>',
    reset: '<path d="M4.75 12a7.25 7.25 0 1 0 2.1-5.1"/><path d="M4.75 4.75v4.5h4.5"/>',
    eye: '<path d="M2.75 12S6 5.75 12 5.75 21.25 12 21.25 12 18 18.25 12 18.25 2.75 12 2.75 12z"/><circle cx="12" cy="12" r="2.75"/>',
  };
  function icon(name, cls) {
    return staticHTML(`<svg class="icon${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`);
  }

  /* ----- Toast: one message, optional action; pauses while touched or focused ----- */
  let toastTimer = 0, toastEnds = 0, toastLeft = 0, toastHeld = false;
  function toast(msg, action) {
    const t = $('#toast');
    if (!t) return;
    const act = typeof action === 'function' ? { label: 'Undo', icon: 'undo', fn: action } : action || null;
    const kids = [h('span', { class: 'toast-msg', text: msg })];
    if (act) {
      kids.push(h('button', { class: 'btn small', type: 'button', onclick: () => { hideToast(); act.fn(); } },
        act.icon ? icon(act.icon) : null, act.label));
    }
    toastHeld = false;
    t.replaceChildren(...kids);
    armToast(act ? 8000 : 4000);
  }
  function armToast(ms) { clearTimeout(toastTimer); toastEnds = Date.now() + ms; toastTimer = setTimeout(hideToast, ms); }
  function hideToast() {
    clearTimeout(toastTimer);
    toastHeld = false;
    const t = $('#toast');
    if (t) t.replaceChildren();
  }
  function holdToast() {
    const t = $('#toast');
    if (toastHeld || !t || !t.firstChild) return;
    toastHeld = true;
    clearTimeout(toastTimer);
    toastLeft = Math.max(2500, toastEnds - Date.now());
  }
  function releaseToast() {
    if (!toastHeld) return;
    toastHeld = false;
    const t = $('#toast');
    if (t && t.firstChild) armToast(toastLeft);
  }

  /* ----- Confirm dialog (native <dialog>, falls back to confirm()) ----- */
  function confirmBox(title, body, okText, danger) {
    const d = $('#dlg');
    if (!d || typeof d.showModal !== 'function') return Promise.resolve(window.confirm(`${title}\n\n${body}`));
    if (d.open) return Promise.resolve(false);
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
    if (key === 'all') { const all = S.groups.filter((g) => !EXTRA_GROUPS.has(g.id)).flatMap((g) => g.items); return stats(all.filter((i) => i.done).length, all.length); }
    if (key === 'gifts') return stats(S.gifts.filter((g) => g.bought).length, S.gifts.length);
    if (key.startsWith('g:')) {
      const g = S.groups.find((x) => x.id === key.slice(2));
      return g ? stats(g.items.filter((i) => i.done).length, g.items.length) : null;
    }
    return null;
  }
  const isComplete = (key) => { const s = statsFor(key); return !!s && s.total > 0 && s.done === s.total; };
  function progressBar(key, label) {
    const attrs = { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label, 'data-prog': key };
    return h('div', attrs, h('span', { class: 'fill' }));
  }
  const countEl = (key) => h('span', { class: 'count', 'data-count': key });
  function syncProgress(root = document) {
    for (const el of $$('[data-prog]', root)) {
      const s = statsFor(el.dataset.prog);
      if (!s) continue;
      el.setAttribute('aria-valuenow', String(s.pct));
      el.setAttribute('aria-valuetext', `${s.done} of ${s.total} done`);
      el.firstElementChild.style.width = s.pct + '%';
    }
    for (const el of $$('[data-count]', root)) {
      const s = statsFor(el.dataset.count);
      if (!s) continue;
      const complete = s.total > 0 && s.done === s.total;
      el.classList.toggle('complete', complete);
      el.replaceChildren(...(complete ? [icon('check')] : []),
        h('span', { class: 'num', 'aria-hidden': 'true', text: `${s.done}/${s.total}` }),
        h('span', { class: 'sr-only', text: `${s.done} of ${s.total} done` }));
    }
    for (const el of $$('[data-tally]', root)) { const s = statsFor(el.dataset.tally); if (s) el.textContent = `${s.done} of ${s.total}`; }
    for (const el of $$('[data-pct]', root)) { const s = statsFor(el.dataset.pct); if (s) el.textContent = `${s.pct}%`; }
    for (const el of $$('[data-when-complete]', root)) el.hidden = !el.dataset.whenComplete.split(' ').every(isComplete);
  }

  /* =====================================================================
     Checklist items
     ===================================================================== */
  let editMode = false;
  const allDone = () => isComplete('all');

  function checkItem(g, it) {
    return h('li', null, h('label', { class: 'check' },
      h('input', {
        type: 'checkbox', id: 'chk-' + it.id, checked: it.done,
        onchange: (e) => {
          it.done = e.target.checked;
          save();
          syncProgress();
          if (!it.done) return;
          buzz(12);
          if (!EXTRA_GROUPS.has(g.id) && allDone()) toast('Everything is ticked. You’re ready for Thessaloniki.');
          else if (g.items.every((x) => x.done)) toast(`${g.title}: all done.`);
        },
      }),
      h('span', { class: 'box', 'aria-hidden': 'true' }, icon('check')),
      h('span', { class: 'txt', text: it.text })));
  }

  /** Grow a one-line textarea to fit its text (skipped while it is hidden). */
  function fitText(t) {
    if (!t.offsetParent) return;
    t.style.height = 'auto';
    t.style.height = t.scrollHeight + 2 + 'px'; // + the 1px borders
  }
  const fitAll = (root = document) => { for (const t of $$('textarea.item-text', root)) fitText(t); };

  function editItem(g, it, idx) {
    const last = g.items.length - 1;
    return h('li', { class: 'edit-row', 'data-id': it.id },
      h('textarea', {
        class: 'item-text', id: 'ed-' + it.id, value: it.text, rows: 1, maxlength: 200, enterkeyhint: 'done',
        'aria-label': `Item ${idx + 1} in ${g.title}`,
        oninput: (e) => fitText(e.target),
        onchange: (e) => {
          const v = e.target.value.replace(/\s+/g, ' ').trim();
          if (v) { it.text = v.slice(0, 200); save(); }
          e.target.value = it.text;
          fitText(e.target);
        },
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
      }),
      h('button', { class: 'iconbtn', type: 'button', 'data-act': 'up', disabled: idx === 0, 'aria-label': `Move up: ${it.text}`, onclick: () => moveItem(g, it.id, -1) }, icon('up')),
      h('button', { class: 'iconbtn', type: 'button', 'data-act': 'down', disabled: idx === last, 'aria-label': `Move down: ${it.text}`, onclick: () => moveItem(g, it.id, 1) }, icon('down')),
      h('button', { class: 'iconbtn del', type: 'button', 'data-act': 'del', 'aria-label': `Delete: ${it.text}`, onclick: () => deleteItem(g, it.id) }, icon('trash')));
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
    toast(`Deleted “${clip(it.text)}”.`, () => {
      g.items.splice(Math.min(i, g.items.length), 0, it);
      save();
      render(current);
      focusSel(`#view-checklist [data-id="${it.id}"] input`);
    });
  }

  function addItemForm(g) {
    const input = h('input', { type: 'text', placeholder: 'New item', maxlength: 200, 'aria-label': `New item for ${g.title}`, enterkeyhint: 'done', autocomplete: 'off' });
    return h('form', {
      class: 'add-row', 'data-add': g.id, novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const t = input.value.trim();
        if (!t) { input.focus(); return; }
        g.items.push({ id: uid(), text: t.slice(0, 200), done: false });
        save();
        render('checklist');
        focusSel(`[data-add="${g.id}"] input`);
      },
    }, input, h('button', { class: 'btn small quiet', type: 'submit' }, icon('plus'), 'Add'));
  }

  function setGroupOpen(id, open) {
    const t = document.getElementById('gt-' + id), b = document.getElementById('gb-' + id);
    if (!t || !b) return;
    t.setAttribute('aria-expanded', String(open));
    b.hidden = !open;
    if (open) fitAll(b);
    if (open) delete S.ui.collapsed[id]; else S.ui.collapsed[id] = true;
    save();
  }

  /** A plain section: heading button (disclosure), thin divider, bar, items. */
  function groupSection(g, today) {
    const isToday = !!(g.days && g.days[0] <= today && today <= g.days[1]);
    const open = !S.ui.collapsed[g.id];
    const bodyId = 'gb-' + g.id;
    const toggle = h('button', {
      class: 'g-toggle', type: 'button', id: 'gt-' + g.id, 'aria-expanded': String(open), 'aria-controls': bodyId,
      onclick: () => setGroupOpen(g.id, toggle.getAttribute('aria-expanded') !== 'true'),
    },
    h('span', { class: 'g-name' }, g.title, h('span', { class: 'g-sub', text: [g.sub, isToday ? 'today' : ''].filter(Boolean).join(', ') })),
    countEl('g:' + g.id),
    icon('chevron', 'chev'));
    return h('section', { class: 'group', 'data-group': g.id },
      h('h2', { class: 'g-head' }, toggle),
      h('div', { class: 'g-body', id: bodyId, hidden: !open },
        g.items.length
          ? h('ul', { class: 'items' }, g.items.map((it, i) => (editMode ? editItem(g, it, i) : checkItem(g, it))))
          : h('p', { class: 'empty', text: editMode ? 'This list is empty. Add an item below.' : 'This list is empty. Tap Edit to add items.' }),
        editMode ? addItemForm(g) : null));
  }

  function renderChecklist(v) {
    const today = dayKey(now());
    fill(v,
      h('div', { class: 'title-row' },
        h('h1', null, 'Checklist'),
        h('button', {
          class: 'btn small quiet', type: 'button', id: 'editToggle',
          onclick: () => { editMode = !editMode; render('checklist'); focusSel('#editToggle'); },
        }, icon(editMode ? 'check' : 'edit'), editMode ? 'Done' : 'Edit')),
      h('div', { class: 'overall' },
        h('p', { class: 'overall-line' },
          h('span', { class: 'big accent', 'data-pct': 'all' }),
          h('span', { class: 'muted' }, h('span', { 'data-tally': 'all' }), ' ticked')),
        progressBar('all', 'All checklists')),
      editMode ? h('p', { class: 'hint', text: 'Rename items, move them up or down, or delete them. New items go at the end of each list.' }) : null,
      S.groups.map((g) => groupSection(g, today)));
    if (editMode) fitAll(v);
  }

  /* =====================================================================
     Home: the countdown and today's checklist, nothing else
     ===================================================================== */
  const HOME = {
    pre: { title: 'Bus leaves in', line: 'Thu 17 Dec · bus 08:00', target: TRIP_START },
    dep: { title: 'It’s trip day. Bus leaves in', line: 'Be at school by 07:30 · bus 08:00', target: TRIP_START },
    away: { title: 'Back at school in about', line: 'Thu 17 Dec · back around 14:00', target: TRIP_BACK },
    back: { title: 'Heading home', line: 'Back at school around 14:00', target: null },
    done: { title: 'Trip done', line: 'Thu 17 Dec · Thessaloniki', target: null },
  };

  let cd = null;      // live countdown refs
  let homeKey = '';   // re-render home when the stage or day changes

  function flipTile() {
    const face = h('span', { class: 'flip-face', text: '00' });
    return { el: h('span', { class: 'flip' }, face), face };
  }
  /** Set a tile's digits; flip only when they change (CSS drops the flip for reduced motion). */
  function setFlip(face, val, animate) {
    if (face.textContent === val) return;
    face.textContent = val;
    if (!animate) return;
    face.classList.remove('flipping');
    void face.offsetWidth; // restart the animation
    face.classList.add('flipping');
  }

  function countdownSection(st) {
    cd = null;
    const c = HOME[st];
    const sec = h('section', { class: 'countdown', 'aria-labelledby': 'cdH' }, h('h1', { id: 'cdH', text: c.title }));
    if (c.target != null) {
      const faces = {};
      const row = h('div', { class: 'flips', role: 'timer' },
        ['d', 'h', 'm', 's'].map((k) => {
          const t = flipTile();
          faces[k] = t.face;
          return h('span', { class: 'flip-unit', 'aria-hidden': 'true' }, t.el, h('span', { class: 'flip-suffix', text: k }));
        }));
      sec.append(row);
      cd = { target: c.target, faces, row, label: '' };
      updateCountdown(now(), false);
    }
    sec.append(h('p', { class: 'trip-line', text: c.line }));
    return sec;
  }

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function updateCountdown(n, animate = true) {
    if (!cd || (animate && !cd.row.isConnected)) return;
    let s = Math.max(0, Math.floor((cd.target - n) / 1000));
    const d = Math.floor(s / 86400), hr = Math.floor((s % 86400) / 3600), mi = Math.floor((s % 3600) / 60);
    s %= 60;
    setFlip(cd.faces.d, pad(d), animate);
    setFlip(cd.faces.h, pad(hr), animate);
    setFlip(cd.faces.m, pad(mi), animate);
    setFlip(cd.faces.s, pad(s), animate);
    const label = `${plural(d, 'day', 'days')}, ${plural(hr, 'hour', 'hours')}, ${plural(mi, 'minute', 'minutes')}`;
    if (label !== cd.label) { cd.row.setAttribute('aria-label', label); cd.label = label; }
  }

  function nextGroupAfter(t) {
    return S.groups.filter((g) => g.days && g.days[0] > t)
      .sort((a, b) => (a.days[0] < b.days[0] ? -1 : a.days[0] > b.days[0] ? 1 : 0))[0] || null;
  }

  function todaySection(n, st) {
    const t = dayKey(n);
    const over = st === 'done'; // after the trip no list is "today", not even Thursday's
    const todays = over
      ? S.groups.filter((g) => g.id === 'after' && t <= '2026-12-18')
      : S.groups.filter((g) => g.days && g.days[0] <= t && t <= g.days[1]);
    const next = over ? null : nextGroupAfter(t);
    const groups = todays.length ? todays : next ? [next] : [];
    const upcoming = !todays.length && !!next;
    const sec = h('section', { class: 'today', 'aria-labelledby': 'todayH' },
      h('div', { class: 'sec-head' },
        h('h2', { id: 'todayH', text: upcoming ? 'Next up' : 'Today' }),
        h('span', { class: 'meta', text: upcoming ? niceDay(keyToMs(next.days[0])) : niceDay(n) })));
    if (!groups.length) sec.append(h('p', { class: 'empty', text: st === 'done' ? 'No more lists.' : 'Nothing on the list for today.' }));
    for (const g of groups) {
      sec.append(h('div', { class: 'today-group' },
        h('div', { class: 'row-between' }, h('h3', { text: g.title }), countEl('g:' + g.id)),
        g.items.length
          ? h('ul', { class: 'items' }, g.items.map((it) => checkItem(g, it)))
          : h('p', { class: 'empty', text: 'This list is empty.' })));
    }
    if (todays.length) {
      sec.append(h('div', { class: 'all-done', 'data-when-complete': todays.map((g) => 'g:' + g.id).join(' '), hidden: true },
        h('p', { class: 'all-done-line' }, icon('check'), h('span', { text: 'All done for today.' })),
        next ? h('a', { class: 'more', href: '#checklist/' + next.id }, `Next up: ${next.title}, ${niceDay(keyToMs(next.days[0]))}`) : null));
    }
    sec.append(h('a', { class: 'more', href: '#checklist' }, 'All checklists'));
    return sec;
  }

  function renderHome(v) {
    const n = now(), st = stage(n);
    homeKey = homeStamp(n);
    const onTrip = dayKey(n) === TRIP_KEY && st !== 'done';
    const today = todaySection(n, st);
    fill(v, countdownSection(st), onTrip ? [planSection(), today] : [today, planSection()],
      h('a', { class: 'more', href: '#meet' }, 'Find the bus and important numbers'));
  }

  /* =====================================================================
     Day plan (Home)
     ===================================================================== */
  const TRIP_KEY = '2026-12-17';
  let planEdit = false;

  const sortedPlan = () => [...S.plan].sort((a, b) => a.time.localeCompare(b.time));
  const nextPlan = (n) => (dayKey(n) === TRIP_KEY ? sortedPlan().find((p) => p.time >= hhmm(n)) || null : null);
  const homeStamp = (n) => stage(n) + dayKey(n) + (nextPlan(n) ? nextPlan(n).id : '');
  /** Swap one section in place, so the rest of the screen keeps what was typed into it. */
  function redraw(id, build, focus) {
    const old = document.getElementById(id);
    if (old) old.replaceWith(build());
    if (focus) focusSel(focus);
  }

  function planSection() {
    const n = now(), next = nextPlan(n), onDay = dayKey(n) === TRIP_KEY;
    const again = (focus) => redraw('planSec', planSection, focus);
    const rows = sortedPlan().map((p) => h('li', { class: onDay && p.time < hhmm(n) ? 'past' : null },
      h('span', { class: 'amt', text: p.time }),
      h('span', { class: 'what', text: p.what }),
      next && next.id === p.id ? h('span', { class: 'meta', text: 'Next' }) : null,
      planEdit ? h('button', {
        class: 'iconbtn del', type: 'button', 'aria-label': `Delete ${p.time} ${p.what}`,
        onclick: () => {
          S.plan = S.plan.filter((x) => x.id !== p.id);
          save(); again('#planEditBtn');
          toast(`Deleted “${clip(p.what)}”.`, () => { S.plan.push(p); save(); again(); });
        },
      }, icon('trash')) : null));
    let form = null;
    if (planEdit) {
      const what = h('input', { type: 'text', id: 'planWhat', maxlength: 80, placeholder: 'e.g. Lunch at Modiano', autocomplete: 'off' });
      const time = h('input', { type: 'time', id: 'planTime' });
      const err = h('p', { class: 'err', role: 'alert' });
      form = h('form', {
        class: 'form-grid', novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const w = what.value.trim().slice(0, 80), at = time.value.slice(0, 5);
          if (!w) { err.textContent = 'Say what happens.'; what.focus(); return; }
          if (!isTime(at)) { err.textContent = 'Pick a time.'; time.focus(); return; }
          S.plan.push({ id: uid(), time: at, what: w });
          save(); again('#planWhat');
        },
      },
      h('label', { class: 'field' }, 'What', what),
      h('label', { class: 'field' }, 'Time', time),
      h('button', { class: 'btn quiet full', type: 'submit' }, icon('plus'), 'Add to plan'),
      h('div', { class: 'full' }, err));
    }
    return h('section', { class: 'sec', id: 'planSec', 'aria-labelledby': 'planH' },
      h('div', { class: 'title-row' },
        h('h2', { id: 'planH', text: 'Thursday plan' }),
        h('button', { class: 'btn small quiet', type: 'button', id: 'planEditBtn', onclick: () => { planEdit = !planEdit; again('#planEditBtn'); } },
          icon(planEdit ? 'check' : 'edit'), planEdit ? 'Done' : 'Edit')),
      rows.length ? h('ul', { class: 'log' }, rows) : h('p', { class: 'empty', text: 'Nothing planned yet. Tap Edit to add something.' }),
      form);
  }

  /* =====================================================================
     Where the bus is, and numbers to call (Meet-up screen)
     ===================================================================== */
  let busBusy = false;
  let busMsg = '';

  function locate(done) {
    if (!('geolocation' in navigator)) { busMsg = 'This phone can’t share its location here.'; redraw('busSec', busSection); return; }
    busBusy = true;
    busMsg = 'Finding you…';
    redraw('busSec', busSection);
    navigator.geolocation.getCurrentPosition(
      (pos) => { busBusy = false; busMsg = ''; done(pos.coords); redraw('busSec', busSection); },
      (e) => {
        busBusy = false;
        busMsg = e.code === 1 ? 'Location is blocked. Allow it for this app in your phone’s settings.' : 'Couldn’t find you. Step outside and try again.';
        redraw('busSec', busSection);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }

  function wayTo(from, to) {
    const rad = Math.PI / 180;
    const y = (to.lon - from.longitude) * rad * Math.cos(((to.lat + from.latitude) / 2) * rad);
    const x = (to.lat - from.latitude) * rad;
    const m = Math.hypot(x, y) * 6371000;
    if (m <= Math.max(25, from.accuracy || 0)) return 'You’re about there.';
    const dir = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][(Math.round(Math.atan2(y, x) / rad / 45) + 8) % 8];
    const far = m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
    return `About ${far} to the ${dir}, in a straight line.`;
  }

  function busSection() {
    const b = S.bus;
    let body;
    if (!b) {
      const note = h('input', { type: 'text', id: 'busNote', maxlength: 60, placeholder: 'e.g. By the port, blue bus', autocomplete: 'off' });
      body = [
        h('p', { class: 'hint', text: 'Save the spot when you get off. Works without internet.' }),
        h('label', { class: 'field' }, 'Note (optional)', note),
        h('button', {
          class: 'btn quiet', type: 'button', disabled: busBusy,
          onclick: () => {
            const text = str(note.value, 60);
            locate((c) => { S.bus = { lat: c.latitude, lon: c.longitude, acc: c.accuracy || 0, t: now(), note: text }; save(); });
          },
        }, icon('pin'), 'Save where the bus is'),
      ];
    } else {
      const maps = isIOS() ? `https://maps.apple.com/?daddr=${b.lat},${b.lon}&dirflg=w` : `https://www.google.com/maps/dir/?api=1&destination=${b.lat},${b.lon}&travelmode=walking`;
      body = [
        h('p', { class: 'place' }, icon('pin'), h('span', { text: [b.note, `saved ${niceDay(b.t)}, ${hhmm(b.t)}`, b.acc > 50 ? `only accurate to ${Math.round(b.acc)} m` : ''].filter(Boolean).join(', ') })),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn quiet grow', type: 'button', disabled: busBusy, onclick: () => locate((c) => { busMsg = wayTo(c, b); }) }, 'How far am I?'),
          h('a', { class: 'btn quiet grow', href: maps, target: '_blank', rel: 'noopener noreferrer' }, 'Open in Maps')),
        h('button', {
          class: 'linkbtn', type: 'button',
          onclick: () => {
            S.bus = null; busMsg = ''; save(); redraw('busSec', busSection, '#busNote');
            toast('Bus spot removed.', () => { S.bus = b; save(); redraw('busSec', busSection); });
          },
        }, 'Forget this spot'),
      ];
    }
    return h('section', { class: 'sec', id: 'busSec', 'aria-labelledby': 'busH' },
      h('h2', { id: 'busH', text: 'Where’s the bus' }),
      body,
      h('p', { class: 'meet-status', 'aria-live': 'polite', text: busMsg }));
  }

  function contactsSection() {
    const again = (focus) => redraw('contactsSec', contactsSection, focus);
    const row = (name, phone, del) => h('li', null,
      h('span', { class: 'what' }, name, h('span', { class: 'when', text: phone })),
      h('a', { class: 'btn small quiet', href: 'tel:' + phone.replace(/ /g, ''), 'aria-label': `Call ${name}` }, 'Call'),
      del);
    const name = h('input', { type: 'text', id: 'conName', maxlength: 40, placeholder: 'e.g. Teacher', autocomplete: 'off' });
    const phone = h('input', { type: 'tel', id: 'conPhone', maxlength: 24, autocomplete: 'off' });
    const err = h('p', { class: 'err', role: 'alert' });
    return h('section', { class: 'sec', id: 'contactsSec', 'aria-labelledby': 'conH' },
      h('h2', { id: 'conH', text: 'Important numbers' }),
      h('ul', { class: 'log' },
        row('Emergency', '112'),
        S.contacts.map((c) => row(c.name, c.phone, h('button', {
          class: 'iconbtn del', type: 'button', 'aria-label': `Delete ${c.name}`,
          onclick: () => {
            S.contacts = S.contacts.filter((x) => x.id !== c.id);
            save(); again('#conName');
            toast(`Deleted ${clip(c.name)}.`, () => { S.contacts.push(c); save(); again(); });
          },
        }, icon('trash'))))),
      h('form', {
        class: 'form-grid even', novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const who = name.value.trim().slice(0, 40), num = cleanPhone(phone.value);
          if (!who) { err.textContent = 'Whose number is it?'; name.focus(); return; }
          if (!num) { err.textContent = 'Enter a phone number.'; phone.focus(); return; }
          S.contacts.push({ id: uid(), name: who, phone: num });
          save(); again('#conName');
        },
      },
      h('label', { class: 'field' }, 'Name', name),
      h('label', { class: 'field' }, 'Phone', phone),
      h('button', { class: 'btn quiet full', type: 'submit' }, icon('plus'), 'Add number'),
      h('div', { class: 'full' }, err)),
      h('p', { class: 'hint', text: 'Numbers stay on this phone.' }));
  }

  /* =====================================================================
     Meet-up timer (own screen; the top-bar button shows it everywhere)
     ===================================================================== */
  let meetPrefill = null;  // { time, place } when changing a running timer
  let meetLevel = '';
  let meetView = null;     // live refs while the meet-up screen shows a timer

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
    ok: 'Plenty of time.',
    warn: '15 minutes or less. Start heading back.',
    bad: '5 minutes or less. Go to the meeting point now.',
    over: 'Time’s up. You should be at the meeting point.',
  };

  function meetForm() {
    const p = meetPrefill || {};
    const err = h('p', { class: 'err', role: 'alert' });
    const time = h('input', { type: 'time', id: 'meetTime', value: p.time || '', 'aria-describedby': 'meetHelp' });
    const place = h('input', { type: 'text', id: 'meetPlace', value: p.place || '', maxlength: 60, placeholder: 'e.g. White Tower, main door', autocomplete: 'off', enterkeyhint: 'go' });
    const go = h('button', { class: 'btn block', type: 'submit' }, icon('clock'), 'Start countdown');
    const quick = h('div', { class: 'quick', role: 'group', 'aria-labelledby': 'quickL' },
      [15, 30, 45, 60].map((mins) => h('button', {
        class: 'btn small quiet', type: 'button',
        onclick: () => {
          time.value = hhmm(Math.ceil((now() + mins * 60000) / 60000) * 60000);
          err.textContent = '';
          go.focus();
        },
      }, mins === 60 ? '1 hour' : `${mins} min`)));
    return h('form', {
      class: 'stack', novalidate: true,
      onsubmit: (e) => { e.preventDefault(); startMeet(time.value, place.value, err, time); },
    },
    h('label', { class: 'field', for: 'meetTime' }, 'Meet-up time'), time,
    h('p', { class: 'field-label', id: 'quickL' }, 'Or count from now'), quick,
    h('label', { class: 'field', for: 'meetPlace' }, 'Where (optional)'), place,
    err, go,
    h('p', { class: 'hint', id: 'meetHelp', text: 'Turns orange at 15 minutes and red at 5, with a beep, a buzz and a notification each time. Keep the app open.' }));
  }

  function notifyLine() {
    const canVibrate = 'vibrate' in navigator;
    const fallback = canVibrate ? 'You still get the beep, the buzz and the colours.' : 'You still get the beep and the colours.';
    let text, btn = null;
    if (!('Notification' in window)) text = `Notifications don’t work here. ${fallback}`;
    else if (Notification.permission === 'granted') text = 'Notifications are on.';
    else if (Notification.permission === 'denied') text = `Notifications are blocked. ${fallback}`;
    else {
      text = 'Also show a notification at 15, 5 and 0 minutes.';
      btn = h('button', { class: 'btn small quiet', type: 'button', onclick: () => askNotify(true) }, icon('bell'), 'Allow notifications');
    }
    return h('div', { class: 'notify', id: 'notifyLine' }, h('p', { class: 'hint', text }), btn);
  }

  function renderMeet(v) {
    meetView = null;
    meetLevel = '';
    const m = S.meet;
    if (!m) { fill(v, h('h1', null, 'Meet-up'), meetForm(), busSection(), contactsSection()); return; }
    const faces = {};
    const tile = (k) => { const t = flipTile(); faces[k] = t.face; return t.el; };
    const hTile = tile('h'), mTile = tile('m'), sTile = tile('s');
    const sepH = h('span', { class: 'flip-sep', 'aria-hidden': 'true', text: ':' });
    hTile.setAttribute('aria-hidden', 'true'); mTile.setAttribute('aria-hidden', 'true'); sTile.setAttribute('aria-hidden', 'true');
    const box = h('div', { class: 'flips big', id: 'meetBig', role: 'timer', tabindex: '-1' },
      hTile, sepH, mTile, h('span', { class: 'flip-sep', 'aria-hidden': 'true', text: ':' }), sTile);
    const status = h('p', { class: 'meet-status', id: 'meetStatus', 'aria-live': 'polite' });
    const over = h('p', { class: 'meet-over', id: 'meetOver', hidden: true });
    fill(v,
      h('div', { class: 'meet', id: 'meetCard' },
        h('h1', null, `Meet-up at ${m.time}`),
        m.place ? h('p', { class: 'place' }, icon('pin'), h('span', { text: m.place })) : null,
        box, status, over,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn quiet grow', type: 'button', onclick: () => clearMeet({ time: m.time, place: m.place }) }, icon('edit'), 'Change time'),
          h('button', { class: 'btn quiet grow', type: 'button', onclick: () => clearMeet(null) }, icon('stop'), 'Stop timer'))),
      h('section', { class: 'sec', 'aria-labelledby': 'alertsH' },
        h('h2', { id: 'alertsH', text: 'Alerts' }),
        h('label', { class: 'check setting' },
          h('input', {
            type: 'checkbox', id: 'alertsToggle', checked: S.ui.alerts,
            onchange: (e) => { S.ui.alerts = e.target.checked; save(); if (S.ui.alerts) unlockAudio(); },
          }),
          h('span', { class: 'box', 'aria-hidden': 'true' }, icon('check')),
          h('span', { class: 'txt', text: 'Beep and buzz at 15, 5 and 0 minutes' })),
        notifyLine()),
      busSection(),
      contactsSection());
    meetView = { box, faces, hTile, sepH, status, over, label: '', fresh: true };
    updateMeet(now());
  }

  function startMeet(val, place, err, input) {
    if (!/^([01]\d|2[0-3]):[0-5]\d/.test(val || '')) { err.textContent = 'Pick a time first.'; input.focus(); return; }
    val = val.slice(0, 5);
    const n = now();
    const [H, M] = val.split(':').map(Number);
    let date = dayKey(n);
    let target = keyToMs(date) + (H * 60 + M) * 60000;
    if (target <= n) {
      // Just after midnight counts as tomorrow; anything else in the past is a mistake.
      if (n - target > 12 * 3600e3) { target += 86400e3; date = dayKey(target); }
      else { err.textContent = `${val} has already passed. Check the time.`; input.focus(); return; }
    }
    const rem = target - n;
    S.meet = { time: val, date, place: str(place, 60), fired: { m15: rem <= 15 * 60e3, m5: rem <= 5 * 60e3, m0: false } };
    meetPrefill = null;
    save();
    unlockAudio();
    askNotify(false);
    requestWake();
    render('meet');
    focusSel('#meetBig');
  }

  function clearMeet(prefill) {
    S.meet = null;
    meetPrefill = prefill;
    save();
    releaseWake();
    render('meet');
    updateMeet(now());
    focusSel('#meetTime');
  }

  function setMeetBtn(level, text, label) {
    const b = $('#meetBtn'), t = $('#meetBtnText');
    if (!b || !t) return;
    const cls = 'top-btn' + (level ? ' running ' + level : '');
    if (b.className !== cls) b.className = cls;
    if (t.textContent !== text) t.textContent = text;
    if (label) { if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label); } else b.removeAttribute('aria-label');
  }

  function updateMeet(n) {
    const t = meetTarget();
    if (t == null) { setMeetBtn('', 'Meet-up', ''); return; }
    const remS = Math.ceil((t - n) / 1000);
    if (remS < -3600) { // an hour past: tidy the old timer away
      S.meet = null;
      save();
      releaseWake();
      setMeetBtn('', 'Meet-up', '');
      if (current === 'meet') render('meet');
      return;
    }
    const level = remS <= 0 ? 'over' : remS <= 300 ? 'bad' : remS <= 900 ? 'warn' : 'ok';
    const f = S.meet.fired;
    if (remS <= 0 && !f.m0) { f.m0 = f.m5 = f.m15 = true; save(); if (remS > -120) fireAlert(0, remS); }
    else if (remS <= 300 && remS > 0 && !f.m5) { f.m5 = f.m15 = true; save(); fireAlert(5, remS); }
    else if (remS <= 900 && remS > 300 && !f.m15) { f.m15 = true; save(); fireAlert(15, remS); }
    const text = remS <= 0 ? '00:00' : fmtDur(remS);

    if (meetView && meetView.box.isConnected) {
      const mv = meetView, s = Math.max(0, remS), animate = !mv.fresh;
      const hr = Math.floor(s / 3600), mi = Math.floor((s % 3600) / 60), se = s % 60;
      const showH = hr > 0;
      mv.hTile.hidden = !showH;
      mv.sepH.hidden = !showH;
      mv.sepH.textContent = showH ? ':' : '';
      mv.box.classList.toggle('has-h', showH);
      if (showH) setFlip(mv.faces.h, String(hr), animate); else mv.faces.h.textContent = '';
      setFlip(mv.faces.m, pad(mi), animate);
      setFlip(mv.faces.s, pad(se), animate);
      mv.fresh = false;
      const label = remS <= 0 ? `Meet-up time at ${S.meet.time} is now`
        : `${hr ? plural(hr, 'hour', 'hours') + ', ' : ''}${plural(mi, 'minute', 'minutes')} until meet-up at ${S.meet.time}`;
      if (label !== mv.label) { mv.box.setAttribute('aria-label', label); mv.label = label; }
      if (level !== meetLevel) {
        const card = $('#meetCard');
        card.classList.remove('ok', 'warn', 'bad', 'over');
        card.classList.add(level);
        mv.status.textContent = LEVEL_TEXT[level];
        meetLevel = level;
      }
      if (remS < 0) { mv.over.hidden = false; mv.over.textContent = `Over by ${fmtDur(-remS)}`; } else mv.over.hidden = true;
    }
    setMeetBtn(level, remS <= 0 ? 'Now' : text, remS <= 0 ? 'Meet-up time is now. Open the timer.' : `Meet-up in ${text}. Open the timer.`);
    if (remS < -15 * 60) releaseWake();
  }

  /* ----- Alerts: vibration, sound (Web Audio), notifications; all optional ----- */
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
          .catch(() => { if (fromButton) toast('Notifications don’t work here.'); });
      }
    } catch (e) { if (fromButton) toast('Notifications don’t work here.'); }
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
  function fireAlert(min, remS) {
    const m = S.meet;
    if (!m) return;
    const left = Math.max(1, Math.ceil(remS / 60));
    const where = m.place ? ` (${m.place})` : '';
    const msg = min === 0 ? `Time’s up. Meet-up was at ${m.time}${where}.` : `${plural(left, 'minute', 'minutes')} until meet-up at ${m.time}${where}.`;
    toast(msg);
    if (!S.ui.alerts) return;
    buzz(min === 0 ? [500, 200, 500, 200, 800] : min === 5 ? [300, 150, 300] : [250]);
    beep(min === 0 ? 3 : min === 5 ? 2 : 1, min === 0 ? 880 : 660);
    notify(min === 0 ? 'Meet-up time' : `Meet-up in ${left} min`, msg);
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

  /* =====================================================================
     Cash
     ===================================================================== */
  let lastCashDel = null;
  let lastBudgetDel = null;
  let editStart = false;

  function cashTotals() {
    const spent = S.cash.log.reduce((a, e) => a + e.cents, 0);
    const start = S.cash.start;
    return { spent, start, left: start == null ? null : start - spent };
  }

  function deleteCash(id) {
    const i = S.cash.log.findIndex((e) => e.id === id);
    if (i < 0) return;
    const [entry] = S.cash.log.splice(i, 1);
    lastCashDel = { entry, i };
    save();
    render('cash');
    focusSel('#logH');
    toast(`Deleted ${clip(entry.what, 24)}, ${fmtMoney(entry.cents)}.`, undoCash);
  }
  function undoCash() {
    if (!lastCashDel) return;
    S.cash.log.splice(Math.min(lastCashDel.i, S.cash.log.length), 0, lastCashDel.entry);
    lastCashDel = null;
    save();
    render(current);
    focusSel('#logH');
    toast('Purchase restored.');
  }

  function deleteBudget(id) {
    const i = S.cash.budget.findIndex((e) => e.id === id);
    if (i < 0) return;
    const [entry] = S.cash.budget.splice(i, 1);
    lastBudgetDel = { entry, i };
    save();
    render('cash');
    focusSel('#budgetH');
    toast(`Removed ${clip(entry.what, 24)} from the budget.`, undoBudget);
  }
  function undoBudget() {
    if (!lastBudgetDel) return;
    S.cash.budget.splice(Math.min(lastBudgetDel.i, S.cash.budget.length), 0, lastBudgetDel.entry);
    lastBudgetDel = null;
    save();
    render(current);
    focusSel('#budgetH');
    toast('Budget line restored.');
  }

  function budgetForm() {
    const err = h('p', { class: 'err', role: 'alert', id: 'budgetErr' });
    const what = h('input', { type: 'text', id: 'budgetWhat', placeholder: 'e.g. Hoodie', maxlength: 60, autocomplete: 'off', enterkeyhint: 'next' });
    const amt = h('input', { type: 'text', id: 'budgetAmt', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', enterkeyhint: 'done' });
    return h('form', {
      class: 'form-grid', novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const c = parseMoney(amt.value);
        const w = what.value.trim().slice(0, 60);
        if (!w) { err.textContent = 'Say what the money is for.'; what.focus(); return; }
        if (c == null || c <= 0) { err.textContent = 'Enter an amount like 25 or 12,50.'; amt.focus(); return; }
        S.cash.budget.push({ id: uid(), what: w, cents: c });
        save();
        toast(`Added ${clip(w, 24)}, ${fmtMoney(c)}.`);
        render('cash');
        focusSel('#budgetWhat');
      },
    },
    h('label', { class: 'field' }, 'For', what),
    h('label', { class: 'field' }, 'Amount (€)', amt),
    h('button', { class: 'btn full', type: 'submit' }, icon('plus'), 'Add to budget'),
    h('div', { class: 'full' }, err));
  }

  function budgetSection() {
    const budget = S.cash.budget;
    const total = budget.reduce((a, e) => a + e.cents, 0);
    return h('section', { class: 'sec', 'aria-labelledby': 'budgetH' },
      h('div', { class: 'sec-head' },
        h('h2', { id: 'budgetH', tabindex: '-1', text: 'Budget' }),
        h('span', { class: 'meta', id: 'budgetTotal', text: `${fmtMoney(total)} planned` })),
      lastBudgetDel ? h('button', { class: 'btn small quiet', type: 'button', onclick: undoBudget }, icon('undo'), `Undo remove: ${clip(lastBudgetDel.entry.what, 24)}`) : null,
      budget.length
        ? h('ul', { class: 'log budget' }, budget.map((e) => h('li', null,
          h('span', { class: 'what', text: e.what }),
          h('span', { class: 'amt', text: fmtMoney(e.cents) }),
          h('button', { class: 'iconbtn del', type: 'button', 'aria-label': `Remove ${e.what}, ${fmtMoney(e.cents)}`, onclick: () => deleteBudget(e.id) }, icon('trash')))))
        : h('p', { class: 'empty', text: 'No budget yet. Add what you want to spend on.' }),
      budgetForm());
  }

  function startBlock(start) {
    if (start != null && !editStart) {
      return h('p', { class: 'start-line' }, `You started with ${fmtMoney(start)}. `,
        h('button', { class: 'linkbtn', type: 'button', id: 'startEdit', onclick: () => { editStart = true; render('cash'); focusSel('#startCash'); } }, 'Change'));
    }
    const err = h('p', { class: 'err', role: 'alert' });
    const input = h('input', { type: 'text', inputmode: 'decimal', id: 'startCash', placeholder: 'e.g. 50', value: start == null ? '' : centsToInput(start), autocomplete: 'off', enterkeyhint: 'done' });
    return h('section', { class: 'sec', 'aria-labelledby': 'startH' },
      h('h2', { id: 'startH', text: 'Starting cash' }),
      h('form', {
        class: 'form-grid', novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const c = parseMoney(input.value);
          if (c == null) { err.textContent = 'Enter an amount like 50 or 42,50.'; input.focus(); return; }
          S.cash.start = c;
          editStart = false;
          save();
          toast(`Starting cash set to ${fmtMoney(c)}.`);
          render('cash');
          focusSel('#cashWhat');
        },
      },
      h('label', { class: 'field' }, 'Cash in your wallet (€)', input),
      h('button', { class: 'btn quiet', type: 'submit' }, 'Save'),
      h('div', { class: 'full' }, err)));
  }

  function purchaseForm() {
    const err = h('p', { class: 'err', role: 'alert', id: 'cashErr' });
    const what = h('input', { type: 'text', id: 'cashWhat', placeholder: 'e.g. Bougatsa', maxlength: 80, autocomplete: 'off', enterkeyhint: 'next' });
    const amt = h('input', { type: 'text', id: 'cashAmt', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', enterkeyhint: 'done' });
    return h('form', {
      class: 'form-grid', novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const c = parseMoney(amt.value);
        if (c == null || c <= 0) { err.textContent = 'Enter an amount like 3,50.'; amt.focus(); return; }
        const w = what.value.trim().slice(0, 80) || 'Purchase';
        S.cash.log.push({ id: uid(), what: w, cents: c, t: now() });
        save();
        toast(`Logged ${clip(w, 24)}, ${fmtMoney(c)}.`);
        render('cash');
        focusSel('#cashWhat');
      },
    },
    h('label', { class: 'field' }, 'What', what),
    h('label', { class: 'field' }, 'Amount (€)', amt),
    h('button', { class: 'btn full', type: 'submit' }, icon('plus'), 'Log purchase'),
    h('div', { class: 'full' }, err));
  }

  function renderCash(v) {
    const { spent, start, left } = cashTotals();
    const neg = left != null && left < 0;
    const log = [...S.cash.log].reverse();
    fill(v,
      h('h1', null, 'Cash'),
      h('div', { class: 'figures' },
        h('div', { class: 'figure' }, h('span', { class: 'lbl', text: 'Spent' }), h('span', { class: 'val', id: 'cashSpent', text: fmtMoney(spent) })),
        h('div', { class: 'figure' + (neg ? ' neg' : '') },
          h('span', { class: 'lbl', text: 'Cash left' }),
          h('span', { class: 'val' + (left != null && !neg ? ' accent' : ''), id: 'cashLeft', text: left == null ? '–' : fmtMoney(left) }),
          neg ? h('span', { class: 'note', text: `Over by ${fmtMoney(-left)}` }) : null)),
      startBlock(start),
      budgetSection(),
      h('section', { class: 'sec', 'aria-labelledby': 'addH' },
        h('h2', { id: 'addH', text: 'Log a purchase' }),
        purchaseForm()),
      h('section', { class: 'sec', 'aria-labelledby': 'logH' },
        h('div', { class: 'sec-head' },
          h('h2', { id: 'logH', tabindex: '-1', text: 'Purchases' }),
          h('span', { class: 'meta', text: plural(log.length, 'item', 'items') })),
        lastCashDel ? h('button', { class: 'btn small quiet', type: 'button', onclick: undoCash }, icon('undo'), `Undo delete: ${clip(lastCashDel.entry.what, 24)}`) : null,
        log.length
          ? h('ul', { class: 'log' }, log.map((e) => h('li', null,
            h('span', { class: 'what' }, e.what, e.t ? h('span', { class: 'when', text: `${niceDay(e.t)}, ${hhmm(e.t)}` }) : null),
            h('span', { class: 'amt', text: fmtMoney(e.cents) }),
            h('button', { class: 'iconbtn del', type: 'button', 'aria-label': `Delete ${e.what}, ${fmtMoney(e.cents)}`, onclick: () => deleteCash(e.id) }, icon('trash')))))
          : h('p', { class: 'empty', text: 'No purchases yet. A bougatsa counts.' })));
  }

  /* =====================================================================
     Gifts
     ===================================================================== */
  let giftEditId = null;

  function giftBudgetText() {
    const priced = S.gifts.filter((g) => g.max != null);
    if (!priced.length) return 'Add a max price to plan your budget.';
    const planned = priced.reduce((a, g) => a + g.max, 0);
    const toBuy = priced.filter((g) => !g.bought).reduce((a, g) => a + g.max, 0);
    return toBuy ? `${fmtMoney(planned)} planned, ${fmtMoney(toBuy)} still to buy.` : `${fmtMoney(planned)} planned, all bought.`;
  }

  function giftRow(g) {
    if (giftEditId === g.id) {
      const n = h('input', { type: 'text', value: g.name, maxlength: 80, 'aria-label': 'Gift', id: 'giftEditName' });
      const m = h('input', { type: 'text', inputmode: 'decimal', value: g.max == null ? '' : centsToInput(g.max), placeholder: 'Max €', 'aria-label': 'Max price (€)' });
      const err = h('p', { class: 'err', role: 'alert' });
      return h('li', { 'data-id': g.id }, h('form', {
        class: 'form-grid edit-gift', novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          const name = n.value.trim();
          const mx = m.value.trim() ? parseMoney(m.value) : null;
          if (!name) { err.textContent = 'Give it a name.'; n.focus(); return; }
          if (m.value.trim() && mx == null) { err.textContent = 'Enter a price like 15 or 9,90.'; m.focus(); return; }
          g.name = name.slice(0, 80);
          g.max = mx;
          giftEditId = null;
          save();
          render('gifts');
          focusSel(`#view-gifts [data-id="${g.id}"] input`);
        },
      }, n, m,
      h('div', { class: 'btn-row full' },
        h('button', { class: 'btn small', type: 'submit' }, 'Save'),
        h('button', { class: 'btn small quiet', type: 'button', onclick: () => { giftEditId = null; render('gifts'); focusSel(`#view-gifts [data-id="${g.id}"] input`); } }, 'Cancel')),
      h('div', { class: 'full' }, err)));
    }
    return h('li', { class: 'row-item', 'data-id': g.id },
      h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', id: 'gift-' + g.id, checked: g.bought,
          onchange: (e) => {
            g.bought = e.target.checked;
            save();
            syncProgress();
            const b = $('#giftBudget');
            if (b) b.textContent = giftBudgetText();
            if (g.bought) buzz(12);
          },
        }),
        h('span', { class: 'box', 'aria-hidden': 'true' }, icon('check')),
        h('span', { class: 'txt' }, g.name, g.max != null ? h('span', { class: 'sub-line', text: `Up to ${fmtMoney(g.max)}` }) : null)),
      h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Edit ${g.name}`, onclick: () => { giftEditId = g.id; render('gifts'); focusSel('#giftEditName'); } }, icon('edit')),
      h('button', {
        class: 'iconbtn del', type: 'button', 'aria-label': `Delete ${g.name}`,
        onclick: () => {
          const i = S.gifts.findIndex((x) => x.id === g.id);
          if (i < 0) return;
          const [gone] = S.gifts.splice(i, 1);
          save();
          render('gifts');
          focusSel('#giftName');
          toast(`Deleted “${clip(gone.name)}”.`, () => { S.gifts.splice(Math.min(i, S.gifts.length), 0, gone); save(); render(current); });
        },
      }, icon('trash')));
  }

  function renderGifts(v) {
    const nameIn = h('input', { type: 'text', id: 'giftName', placeholder: 'e.g. Mum, loukoumi', maxlength: 80, autocomplete: 'off' });
    const maxIn = h('input', { type: 'text', id: 'giftMax', inputmode: 'decimal', placeholder: '10', autocomplete: 'off' });
    const err = h('p', { class: 'err', role: 'alert' });
    fill(v,
      h('h1', null, 'Gifts'),
      S.gifts.length ? h('div', { class: 'overall' },
        h('p', { class: 'overall-line' }, h('span', { class: 'big accent', 'data-tally': 'gifts' }), h('span', { class: 'muted', text: 'bought' })),
        progressBar('gifts', 'Gifts bought'),
        h('p', { class: 'hint', id: 'giftBudget', text: giftBudgetText() })) : null,
      h('section', { class: 'sec', 'aria-labelledby': 'giftAddH' },
        h('h2', { id: 'giftAddH', text: 'Add a gift' }),
        h('form', {
          class: 'form-grid', novalidate: true,
          onsubmit: (e) => {
            e.preventDefault();
            const name = nameIn.value.trim();
            const mx = maxIn.value.trim() ? parseMoney(maxIn.value) : null;
            if (!name) { err.textContent = 'Who is it for, or what is it?'; nameIn.focus(); return; }
            if (maxIn.value.trim() && mx == null) { err.textContent = 'Enter a price like 15 or 9,90.'; maxIn.focus(); return; }
            S.gifts.push({ id: uid(), name: name.slice(0, 80), max: mx, bought: false });
            save();
            render('gifts');
            focusSel('#giftName');
          },
        },
        h('label', { class: 'field' }, 'Gift', nameIn),
        h('label', { class: 'field' }, 'Max (€)', maxIn),
        h('button', { class: 'btn full', type: 'submit' }, icon('plus'), 'Add gift'),
        h('div', { class: 'full' }, err))),
      h('section', { class: 'sec', 'aria-labelledby': 'giftListH' },
        h('h2', { id: 'giftListH', text: 'Gift list' }),
        S.gifts.length
          ? h('ul', { class: 'items' }, S.gifts.map(giftRow))
          : h('p', { class: 'empty', text: 'Nothing yet. Who are you bringing something back for?' })));
  }

  /* =====================================================================
     Devices: who does what, plus camera tips (static)
     ===================================================================== */
  const CAMS = [
    { name: 'Honor 200 Pro', role: 'Photos', tips: [
      ['Flash off.', 'It flattens faces and bounces off glass.'],
      ['Lower the exposure.', 'Tap the subject, then drag the sun slider down a little so bright lights don’t blow out.'],
      ['Calls and maps.', 'Use this phone, so the iPhone can film.'],
    ] },
    { name: 'iPhone 13 Pro on the DJI Osmo Mobile 7', role: 'Video', tips: [
      ['4K at 30 fps.', 'Settings > Camera > Record Video.'],
      ['0.5× for wide shots.', 'Streets, the waterfront, the whole group.'],
      ['Pan slowly.', 'Let the Osmo do the work.'],
    ] },
    { name: 'Nikon Coolpix S8100', role: 'Retro shots', tips: [
      ['Outside the show only.', 'Street scenes, friends, group photos.'],
      ['Go for the look.', 'The 2010s colours are the point.'],
    ] },
    { name: 'Projector flicker', role: 'Blackmagic Camera', tips: [
      ['Shoot at 25 fps', 'when you film projected screens.'],
      ['Shutter 1/50 (180°).', 'It matches Greece’s 50 Hz mains, which usually stops the flicker.'],
      ['Still banding?', 'Try 1/100, or nudge the shutter until the bands stop.'],
    ] },
    { name: 'Lenovo V15 G4', role: 'Editing, films and coding', tips: [
      ['Copy, don’t move.', 'Copy clips off the iPhone with the Lightning cable and keep the originals until you’re home.'],
      ['Edit light.', '4K is heavy for this laptop. Use proxies or a 1080p timeline.'],
      ['Clips won’t play?', 'They’re HEVC. Install Microsoft’s HEVC Video Extensions before the trip, or set the iPhone to Settings > Camera > Formats > Most Compatible (bigger files).'],
      ['Save battery.', 'Dim the screen and plug into the UGREEN while you edit. Rendering drains it fast.'],
      ['No hotspot downloads.', 'Get films, repos and dependencies on home Wi-Fi, not on COSMOTE data.'],
    ] },
    { name: 'DJI Osmo Mobile 7', role: 'Steady shots', tips: [
      ['Pair it at home.', 'Test a 360° pan in a dark room.'],
    ] },
    { name: 'Apple Watch', role: 'Meet-ups', tips: [
      ['Set an alarm', '15 minutes before each meet-up.'],
    ] },
    { name: 'Earbuds', role: 'Bus ride', tips: [
      ['Download first.', 'Films, shows and music, on home Wi-Fi.'],
    ] },
    { name: 'UGREEN 48,000 mAh', role: 'Power', tips: [
      ['Charge it early.', 'A full charge takes hours.'],
      ['Cables.', 'USB-C to USB-C (100 W) for the laptop, Lightning for the iPhone.'],
    ] },
    { name: 'MacBook Pro M1 and NAS', role: 'At home', tips: [
      ['Copy, then back up.', 'Check the copies open before you delete anything.'],
    ] },
  ];
  const WHO = [
    ['Photos', 'Honor 200 Pro'],
    ['Video', 'iPhone 13 Pro on the Osmo'],
    ['Retro', 'Nikon, outside the show'],
    ['Screens', 'Blackmagic Camera at 25 fps'],
    ['Editing', 'Lenovo V15 G4 and the UGREEN'],
  ];

  function shotSection() {
    const g = S.groups.find((x) => x.id === 'shots');
    if (!g) return null;
    return h('section', { class: 'sec', 'aria-labelledby': 'shotH' },
      h('div', { class: 'row-between' }, h('h2', { id: 'shotH', text: g.title }), countEl('g:' + g.id)),
      g.items.length ? h('ul', { class: 'items' }, g.items.map((it) => checkItem(g, it))) : h('p', { class: 'empty', text: 'No clips on the list.' }),
      h('a', { class: 'more', href: '#checklist/shots' }, 'Edit in Checklist'));
  }

  function renderDevices(v) {
    fill(v,
      h('h1', null, 'Devices'),
      shotSection(),
      h('section', { class: 'sec', 'aria-labelledby': 'whoH' },
        h('h2', { id: 'whoH', text: 'Who shoots what' }),
        h('dl', { class: 'pairs' }, WHO.map(([k, val]) => [h('dt', { text: k }), h('dd', { text: val })]))),
      CAMS.map((c, i) => h('section', { class: 'sec', 'aria-labelledby': 'cam' + i },
        h('h2', { id: 'cam' + i, text: c.name }),
        h('p', { class: 'role', text: c.role }),
        h('ul', { class: 'tips' }, c.tips.map(([lead, rest]) => h('li', null, h('strong', { text: lead }), ' ', rest))))));
  }

  /* =====================================================================
     Settings: install, backup, restore, preview, reset, about
     ===================================================================== */
  let swState = 'unsupported';
  let swReg = null;
  let installPrompt = null;
  let lastUpdateCheck = 0;
  const exportJSON = () => JSON.stringify(Object.assign({ app: 'thessaloniki-trip', exportedAt: new Date().toISOString() }, S), null, 2);
  const isStandalone = () => { try { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } };
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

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

  function downloadBackup() {
    try {
      const url = URL.createObjectURL(new Blob([exportJSON()], { type: 'application/json' }));
      const a = h('a', { href: url, download: `thessaloniki-trip-backup-${dayKey(now())}.json`, hidden: true });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast('Backup file saved. Check your downloads.');
    } catch (e) { toast('Couldn’t make the file. Use Copy backup instead.'); }
  }

  const readFile = (f) => (typeof f.text === 'function' ? f.text() : new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsText(f);
  }));

  function installSection() {
    let body;
    if (isStandalone()) body = h('p', { text: 'Installed. It opens from your home screen and works offline.' });
    else if (installPrompt) {
      body = [h('p', { class: 'hint', text: 'Install it so it opens like an app and works offline.' }),
        h('button', {
          class: 'btn', type: 'button', id: 'installBtn',
          onclick: async () => {
            const p = installPrompt;
            installPrompt = null;
            try { p.prompt(); await p.userChoice; } catch (e) { /* dismissed */ }
            render('settings');
          },
        }, icon('phone'), 'Install app')];
    } else if (isIOS()) {
      body = h('ol', { class: 'steps' },
        h('li', null, 'Open this page in Safari.'),
        h('li', null, 'Tap the Share button.'),
        h('li', null, 'Tap Add to Home Screen, then Add.'));
    } else body = h('p', { class: 'hint', text: 'In Chrome, open the menu (the three dots) and tap Add to Home screen or Install app.' });
    return h('section', { class: 'sec', 'aria-labelledby': 'installH' }, h('h2', { id: 'installH', text: 'Install' }), body);
  }

  function backupSection() {
    const out = h('textarea', { id: 'exportBox', readOnly: true, rows: 4, 'aria-label': 'Backup as text', spellcheck: 'false' });
    out.value = exportJSON();
    return h('section', { class: 'sec', 'aria-labelledby': 'backupH' },
      h('h2', { id: 'backupH', text: 'Backup' }),
      h('p', { class: 'hint', text: 'Your ticks, cash log, gifts, plan, numbers, bus spot and timer. Save the file, or paste the text into Notes.' }),
      h('div', { class: 'btn-row' },
        h('button', {
          class: 'btn grow', type: 'button', id: 'copyBackup',
          onclick: async () => { const ok = await copyText(exportJSON(), out); toast(ok ? 'Backup copied.' : 'Couldn’t copy. Select the text below and copy it.'); },
        }, icon('copy'), 'Copy backup'),
        h('button', { class: 'btn quiet grow', type: 'button', id: 'saveBackup', onclick: downloadBackup }, icon('download'), 'Save file')),
      out);
  }

  function restoreSection() {
    const inp = h('textarea', { id: 'importBox', rows: 4, placeholder: 'Or paste a backup here', 'aria-label': 'Backup text to restore', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' });
    const err = h('p', { class: 'err', role: 'alert', id: 'importErr' });
    async function restore(text) {
      err.textContent = '';
      let parsed;
      try { parsed = JSON.parse(text); } catch (e) { err.textContent = 'That isn’t a backup. Paste all of it, starting with {.'; return; }
      if (!isObj(parsed) || (parsed.app && parsed.app !== 'thessaloniki-trip') || !['groups', 'cash', 'gifts', 'meet', 'plan', 'contacts', 'bus'].some((k) => k in parsed)) {
        err.textContent = 'That doesn’t look like a Thessaloniki Trip backup.';
        return;
      }
      if (!(await confirmBox('Restore this backup?', 'It replaces everything in the app right now.', 'Restore', true))) return;
      S = normalize(parsed);
      S.ui.offlineToast = true;
      editMode = false; giftEditId = null; lastCashDel = null; lastBudgetDel = null; editStart = false; meetPrefill = null;
      save();
      updateMeet(now());
      toast('Backup restored.');
      render('settings');
    }
    const file = h('input', {
      type: 'file', id: 'importFile', class: 'sr-only', accept: '.json,application/json,text/plain',
      onchange: async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          if (f.size > 2e6) { err.textContent = 'That file is too big to be a backup.'; return; }
          await restore(await readFile(f));
        } catch (x) { err.textContent = 'Couldn’t read that file.'; } finally { e.target.value = ''; }
      },
    });
    return h('section', { class: 'sec', 'aria-labelledby': 'restoreH' },
      h('h2', { id: 'restoreH', text: 'Restore' }),
      h('p', { class: 'hint', text: 'Replaces everything in the app with a backup.' }),
      h('label', { class: 'btn quiet file-pick' }, icon('file'), 'Choose backup file', file),
      inp, err,
      h('button', { class: 'btn quiet', type: 'button', id: 'restoreBtn', onclick: () => restore(inp.value) }, 'Restore pasted backup'));
  }

  function previewSection() {
    const links = [['2026-12-17T07:10', 'Trip morning, 07:10'], ['2026-12-17T10:30', 'On the trip, 10:30'], ['2026-12-17T16:30', 'After the trip, 16:30']];
    return h('section', { class: 'sec', 'aria-labelledby': 'previewH' },
      h('h2', { id: 'previewH', text: 'Preview trip day' }),
      h('p', { class: 'hint', text: 'See what the app shows on 17 December. Nothing you change in a preview is saved.' }),
      h('ul', { class: 'link-list' }, links.map(([q, label]) => h('li', null, h('a', { class: 'more', href: `?now=${q}` }, icon('eye'), label)))),
      previewing ? h('a', { class: 'btn quiet', href: './' }, icon('close'), 'Exit preview') : null);
  }

  function resetSection() {
    return h('section', { class: 'sec', 'aria-labelledby': 'resetH' },
      h('h2', { id: 'resetH', text: 'Start over' }),
      h('p', { class: 'hint', text: 'Brings back the original checklists and deletes your ticks, cash log, gifts, timer, numbers and bus spot.' }),
      h('button', {
        class: 'btn danger', type: 'button', id: 'resetBtn',
        onclick: async () => {
          if (!(await confirmBox('Reset everything?', 'All ticks, edits, purchases, gifts, plans, numbers and the bus spot will be deleted. Save a backup first if you might want them.', 'Reset', true))) return;
          S = defaultState();
          S.ui.offlineToast = true;
          editMode = false; giftEditId = null; lastCashDel = null; lastBudgetDel = null; editStart = false; meetPrefill = null; planEdit = false; busMsg = '';
          releaseWake();
          save();
          updateMeet(now());
          toast('Everything is reset.');
          location.hash = '#home';
        },
      }, icon('reset'), 'Reset everything'));
  }

  function themeSection() {
    return h('section', { class: 'sec', 'aria-labelledby': 'themeH' },
      h('h2', { id: 'themeH', text: 'Theme' }),
      h('div', { class: 'themes' }, tripTheme.list.map(([id, name]) => h('button', {
        class: 'theme', type: 'button', id: 'theme-' + id, 'data-theme': id,
        'aria-pressed': String(tripTheme.current === id),
        onclick: () => { tripTheme.set(id, !previewing); render('settings'); },
      }, h('span', { class: 'dot' }), h('span', { class: 'dot' }), h('span', { class: 'name', text: name }), icon('check')))));
  }

  function aboutSection() {
    const swText = {
      ready: 'Ready. Works without internet.',
      installing: 'Getting ready…',
      error: 'Not available. Open the app once over https.',
      unsupported: 'Needs https (or localhost).',
    }[swState];
    const n = now();
    return h('section', { class: 'sec', 'aria-labelledby': 'aboutH' },
      h('h2', { id: 'aboutH', text: 'About' }),
      h('dl', { class: 'pairs' },
        h('dt', { text: 'Offline' }), h('dd', { text: swText }),
        h('dt', { text: 'Storage' }), h('dd', { text: previewing ? 'Not saving during the preview.' : storageOK ? 'On this phone only.' : 'Not saving. Is this a private tab?' }),
        h('dt', { text: 'Clock' }), h('dd', { text: `Athens, ${niceDay(n)} ${hhmm(n)}${previewing ? ' (preview)' : ''}` }),
        h('dt', { text: 'Version' }), h('dd', { text: VERSION })),
      h('p', { class: 'hint', text: 'Your data stays on this phone. Nothing is sent anywhere.' }),
      h('p', { class: 'hint', text: 'Fonts: Fraunces and Atkinson Hyperlegible, both under the SIL Open Font License 1.1.' }));
  }

  function renderSettings(v) {
    fill(v,
      h('h1', null, 'Settings'),
      themeSection(),
      installSection(),
      backupSection(),
      restoreSection(),
      previewSection(),
      resetSection(),
      aboutSection());
  }

  /* =====================================================================
     Router + main loop
     ===================================================================== */
  const VIEWS = ['home', 'checklist', 'cash', 'gifts', 'devices', 'meet', 'settings'];
  const TITLES = { home: '', checklist: 'Checklist', cash: 'Cash', gifts: 'Gifts', devices: 'Devices', meet: 'Meet-up', settings: 'Settings' };
  const renderers = { home: renderHome, checklist: renderChecklist, cash: renderCash, gifts: renderGifts, devices: renderDevices, meet: renderMeet, settings: renderSettings };
  let current = '';

  /** Re-render a view; focus returns to the element with the same id if it was focused. */
  function render(name) {
    const v = document.getElementById('view-' + name);
    if (!v) return;
    const ae = document.activeElement;
    const keep = ae && ae !== document.body && v.contains(ae) && ae.id ? ae.id : '';
    renderers[name](v);
    syncProgress(v);
    if (keep && (!document.activeElement || document.activeElement === document.body)) {
      const el = document.getElementById(keep);
      if (el) el.focus({ preventScroll: true });
    }
  }

  function revealGroup(id) {
    if (!ID_RE.test(id)) return false;
    const sec = $(`#view-checklist [data-group="${id}"]`);
    if (!sec) return false;
    if (S.ui.collapsed[id]) setGroupOpen(id, true);
    sec.scrollIntoView({ block: 'start' });
    const t = document.getElementById('gt-' + id);
    if (t) t.focus({ preventScroll: true });
    return true;
  }

  function route(initial) {
    const [hashName, sub] = (location.hash || '').slice(1).split('/');
    let name = hashName;
    if (name === 'main') { if (!initial) return; name = 'home'; } // skip link
    if (!VIEWS.includes(name)) name = 'home';
    current = name;
    for (const n of VIEWS) {
      const v = document.getElementById('view-' + n);
      v.hidden = n !== name;
      if (n !== name && v.firstChild) v.replaceChildren(); // no stale views, no duplicate ids
    }
    for (const a of $$('.tabbar a')) {
      if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    for (const [sel, view] of [['#settingsBtn', 'settings'], ['#meetBtn', 'meet']]) {
      const b = $(sel);
      if (name === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    if (name !== 'home') cd = null;
    if (name !== 'meet') meetView = null;
    document.title = (TITLES[name] ? TITLES[name] + ' · ' : '') + 'Thessaloniki Trip';
    render(name);
    updateMeet(now());
    if (name === 'checklist' && sub && revealGroup(sub)) return;
    if (!initial) {
      window.scrollTo(0, 0);
      const h1 = $(`#view-${name} h1`);
      if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
    }
  }

  function updatePreviewBar(n) {
    if (!previewing) return;
    const t = $('#previewText');
    const s = `Preview: ${niceDay(n)}, ${hhmm(n)}. Changes aren’t saved.`;
    if (t && t.textContent !== s) t.textContent = s;
  }

  function tick() {
    const n = now();
    if (current === 'home' && !document.hidden) {
      if (homeStamp(n) !== homeKey) render('home');
      else updateCountdown(n);
    }
    updateMeet(n);
    updatePreviewBar(n);
  }
  function loop() { tick(); setTimeout(loop, 1000 - (Date.now() % 1000) + 10); }

  function checkForUpdate() {
    if (!swReg || Date.now() - lastUpdateCheck < 30 * 60e3) return;
    lastUpdateCheck = Date.now();
    swReg.update().catch(() => {});
  }

  function registerSW() {
    if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) return;
    swState = 'installing';
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return; // first install: nothing to reload
      toast('A new version is ready.', { label: 'Reload', icon: 'refresh', fn: () => { reloading = true; location.reload(); } });
    });
    navigator.serviceWorker.register('sw.js').then((reg) => { swReg = reg; lastUpdateCheck = Date.now(); return navigator.serviceWorker.ready; }).then(() => {
      swState = 'ready';
      if (current === 'settings') render('settings');
      if (!S.ui.offlineToast && !previewing) {
        S.ui.offlineToast = true;
        save();
        toast('Saved for offline use. It works without internet now.');
      }
    }).catch(() => { swState = 'error'; if (current === 'settings') render('settings'); });
  }

  function init() {
    $('.skip').addEventListener('click', (e) => {
      e.preventDefault();
      const h1 = $(`#view-${current} h1`);
      if (h1) { h1.tabIndex = -1; h1.focus(); } else $('#main').focus();
    });
    window.addEventListener('hashchange', () => route(false));
    window.addEventListener('resize', () => { if (current === 'checklist' && editMode) fitAll($('#view-checklist')); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { tick(); requestWake(); checkForUpdate(); }
    });

    // Tapping the tab (or button) you are already on scrolls back to the top.
    for (const a of $$('.tabbar a, .brand, .top-btn')) {
      a.addEventListener('click', (e) => {
        const target = (a.getAttribute('href') || '').slice(1);
        if (target === ((location.hash || '#home').slice(1))) { e.preventDefault(); window.scrollTo(0, 0); }
      });
    }

    const t = $('#toast');
    t.addEventListener('pointerenter', holdToast);
    t.addEventListener('pointerleave', releaseToast);
    t.addEventListener('focusin', holdToast);
    t.addEventListener('focusout', releaseToast);

    // iOS only allows sound after a user gesture: unlock on the first tap if a timer is running.
    const unlockOnce = () => { if (S.meet) { unlockAudio(); document.removeEventListener('pointerdown', unlockOnce, true); } };
    document.addEventListener('pointerdown', unlockOnce, true);

    // Keep two open copies of the app in step.
    window.addEventListener('storage', (e) => {
      if (e.key !== KEY || previewing) return;
      S = load();
      render(current);
      updateMeet(now());
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      installPrompt = e;
      if (current === 'settings') render('settings');
    });
    window.addEventListener('appinstalled', () => {
      installPrompt = null;
      if (current === 'settings') render('settings');
      toast('Installed. It’s on your home screen now.');
    });

    if (previewing) {
      const bar = $('#previewBar');
      bar.replaceChildren(h('span', { id: 'previewText' }), h('a', { class: 'btn small quiet', href: './' }, 'Exit preview'));
      bar.hidden = false;
      updatePreviewBar(now());
    }

    route(true);
    loop();
    if (S.meet) requestWake();
    registerSW();

    // Test/debug hook (harmless): lets automated tests read state.
    window.__trip = { get state() { return S; }, parseMoney, fmtMoney, now, stage, previewing };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
