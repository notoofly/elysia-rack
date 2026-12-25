const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function initReveal() {
  const els = $$('.reveal');
  if (!('IntersectionObserver' in window) || reducedMotion) {
    els.forEach((el) => el.classList.add('in'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      }
    },
    { rootMargin: '0px 0px -10% 0px', threshold: 0.08 },
  );
  els.forEach((el) => io.observe(el));
}

function initRack() {
  const input = $('#rack-path');
  if (!input) return;
  const routes = $$('#rf-routes .rf-p');
  const dot = $('#rf-dot');
  const status = $('#rf-status');
  const list = $('#rf-routes');
  let raf = 0;

  const render = () => {
    const raw = input.value.trim().replace(/^\/+|\/+$/g, '');
    const clean = raw.replace(/[^a-zA-Z0-9\-_/]/g, '');
    const base = clean ? '/' + clean : '';
    routes.forEach((p) => {
      p.textContent = base + (p.dataset.suffix || '');
    });
    const valid = raw === '' || /^[a-zA-Z0-9\-_/]+$/.test(raw);
    const frag = $('.rack-fragment');
    frag.classList.toggle('bad', raw !== '' && !valid);
    if (raw === '') {
      status.textContent = 'waiting';
      dot.style.background = '';
    } else if (valid) {
      status.textContent = 'registered';
      dot.style.background = '';
    } else {
      status.textContent = 'invalid path';
      dot.style.background = '#e0655e';
    }
    input.style.width = Math.max(6, input.value.length + 1) + 'ch';
    if (!raf) {
      raf = requestAnimationFrame(() => {
        raf = 0;
        list.classList.remove('tick');
        void list.offsetWidth;
        list.classList.add('tick');
      });
    }
  };

  input.addEventListener('input', render);
  render();
}

function initCaps() {
  const filter = $('#caps-filter');
  const list = $('#caps-list');
  if (!filter || !list) return;
  const rows = $$('.cap-row', list);

  const visible = () => rows.filter((r) => !r.hidden);
  const select = (row) => {
    rows.forEach((r) => {
      const on = r === row;
      r.classList.toggle('selected', on);
      $('.cap-btn', r).setAttribute('aria-pressed', String(on));
    });
  };

  const applyFilter = () => {
    const q = filter.value.trim().toLowerCase();
    rows.forEach((r) => {
      const hay = (r.dataset.tags + ' ' + r.textContent).toLowerCase();
      r.hidden = q !== '' && !hay.includes(q);
    });
    const vis = visible();
    if (vis.length && !vis.includes(list.querySelector('.cap-row.selected'))) {
      select(vis[0]);
    }
  };

  filter.addEventListener('input', applyFilter);
  filter.addEventListener('keydown', (e) => {
    const vis = visible();
    const cur = list.querySelector('.cap-row.selected');
    let i = vis.indexOf(cur);
    if (e.key === 'ArrowDown') i = Math.min(vis.length - 1, i + 1);
    else if (e.key === 'ArrowUp') i = Math.max(0, i - 1);
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = vis.length - 1;
    else return;
    e.preventDefault();
    if (vis[i]) {
      select(vis[i]);
      $('.cap-btn', vis[i]).focus();
    }
  });

  rows.forEach((r) => {
    $('.cap-btn', r).addEventListener('click', () => select(r));
  });
}

function initHow() {
  const steps = $$('.how-step');
  const fig = $('.code-fragment');
  const pre = $('#cf-pre');
  const stateLabel = $('#cf-state');
  if (!steps.length || !fig) return;
  const labels = { 1: 'the model', 2: 'the registration', 3: 'live' };

  const setState = (n) => {
    fig.dataset.state = String(n);
    if (stateLabel) stateLabel.textContent = labels[n];
    steps.forEach((s) => s.classList.toggle('active', s.dataset.state === String(n)));
    $$('.cf-g', pre).forEach((g) => g.classList.toggle('on', Number(g.dataset.g) <= n));
    const g = $(`.cf-g[data-g="${n}"]`, pre);
    if (g && pre) {
      const rect = g.getBoundingClientRect();
      const preRect = pre.getBoundingClientRect();
      const target = pre.scrollTop + rect.top - preRect.top - 10;
      pre.scrollTop = Math.max(0, target);
    }
  };

  if (!('IntersectionObserver' in window)) {
    setState(3);
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) setState(Number(e.target.dataset.state));
      }
    },
    { rootMargin: '-45px 0px -45% 0px', threshold: 0 },
  );
  steps.forEach((s) => io.observe(s));
  setState(1);
}

function initPanel() {
  const root = $('#rack-demo');
  if (!root) return;

  const DATA_KEY = 'elysia-rack-demo:v1:data';
  const PREFS_KEY = 'elysia-rack-demo:v1:prefs';
  const PAGE_SIZE = 5;

  const viewEl = $('#pf-view');
  const shell = $('#pf-shell');
  const device = $('#rd-device');
  const fit = $('#rd-fit');
  const side = $('#pf-side');
  const bodyEl = $('.pf-body', shell);
  const stage = $('#rd-stage');
  const dialog = $('#pf-dialog');
  const toastEl = $('#pf-toast');
  const savedEl = $('#pf-saved');
  const savedText = $('#pf-saved-text');
  const menuBtn = $('#pf-menu');
  const navBackdrop = $('#pf-nav-backdrop');
  const minBtn = $('#rd-min');
  const maxBtn = $('#rd-max');
  const modeButtons = $$('.rd-seg-btn', root);
  const navButtons = $$('.pf-item[data-nav]', root);
  const countEls = $$('.pf-nav-count[data-count]', root);

  const money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  });
  const dateFmt = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

  const escapeHtml = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );

  const seedData = () => ({
    categories: [
      { slug: 'display', title: 'Display' },
      { slug: 'peripherals', title: 'Peripherals' },
      { slug: 'audio', title: 'Audio' },
      { slug: 'accessories', title: 'Accessories' },
    ],
    products: [
      { id: 1, name: 'Keyboard', price: 850000, status: 'active', categorySlug: 'peripherals', deletedAt: null },
      { id: 2, name: 'Mouse', price: 250000, status: 'active', categorySlug: 'peripherals', deletedAt: null },
      { id: 3, name: 'CRT Monitor', price: 1000000, status: 'archived', categorySlug: 'display', deletedAt: null },
      { id: 4, name: '4K Monitor', price: 4200000, status: 'active', categorySlug: 'display', deletedAt: null },
      { id: 5, name: 'Studio Headphones', price: 1890000, status: 'active', categorySlug: 'audio', deletedAt: null },
      { id: 6, name: 'USB-C Hub', price: 420000, status: 'archived', categorySlug: 'accessories', deletedAt: null },
      { id: 7, name: 'Desk Lamp', price: 310000, status: 'active', categorySlug: 'accessories', deletedAt: null },
      { id: 8, name: 'Webcam HD', price: 640000, status: 'active', categorySlug: 'peripherals', deletedAt: null },
    ],
    users: [
      { id: 1, email: 'admin@myshop.dev', role: 'admin' },
      { id: 2, email: 'buyer@myshop.dev', role: 'user' },
    ],
    transactions: [
      { id: 1, userId: 2, description: 'Keyboard + Mouse', amount: 1100000, status: 'completed', type: 'income' },
      { id: 2, userId: 2, description: '4K Monitor', amount: 4200000, status: 'pending', type: 'income' },
      { id: 3, userId: 1, description: 'Courier refund', amount: 45000, status: 'completed', type: 'expense' },
    ],
  });

  const validShape = (d) =>
    d && ['products', 'categories', 'users', 'transactions'].every((k) => Array.isArray(d[k]));

  let storageOk = true;
  function loadData() {
    let raw = null;
    try {
      raw = localStorage.getItem(DATA_KEY);
    } catch {
      storageOk = false;
      return seedData();
    }
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (validShape(parsed)) return parsed;
      } catch {
        /* corrupt data falls back to seed */
      }
    }
    return seedData();
  }

  function loadPrefs() {
    let raw = '{}';
    try {
      raw = localStorage.getItem(PREFS_KEY) || '{}';
    } catch {
      storageOk = false;
      return {};
    }
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  let data = loadData();
  let prefs = loadPrefs();

  function setSaved(ok) {
    storageOk = ok;
    savedEl.classList.toggle('is-error', !ok);
    savedText.textContent = ok ? 'Saved locally' : 'Storage unavailable';
  }

  let toastTimer = 0;
  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function saveData(message) {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(data));
      setSaved(true);
    } catch {
      setSaved(false);
    }
    if (message) toast(message);
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      setSaved(false);
    }
  }

  const nextId = (rows) => rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1;
  const categoryLabel = (slug) =>
    slug ? data.categories.find((c) => c.slug === slug)?.title ?? slug : 'Uncategorized';
  const nowIso = () => new Date().toISOString();
  const formatDate = (iso) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '—' : dateFmt.format(date);
  };

  const ui = {
    view: 'dashboard',
    page: 1,
    q: '',
    status: '',
    category: '',
    sort: 'default',
    order: 'default',
    includeDeleted: false,
    selected: new Set(),
  };

  const initialMode =
    prefs.mode === 'mobile' || prefs.mode === 'desktop'
      ? prefs.mode
      : window.matchMedia('(max-width: 760px)').matches
        ? 'mobile'
        : 'desktop';
  const demo = {
    mode: initialMode,
    minimized: false,
    maximized: false,
  };

  const navOpen = () => shell.classList.contains('pf-nav-open');

  function syncSideInert() {
    const narrow = device.clientWidth <= 760;
    if (!narrow && navOpen()) {
      shell.classList.remove('pf-nav-open');
      menuBtn.setAttribute('aria-expanded', 'false');
    }
    const open = navOpen();
    const inertSide = narrow && !open;
    if (inertSide && side.contains(document.activeElement)) menuBtn.focus();
    side.inert = inertSide;
    bodyEl.inert = open;
  }

  function openNav() {
    shell.classList.add('pf-nav-open');
    menuBtn.setAttribute('aria-expanded', 'true');
    syncSideInert();
    const first = $('button', side);
    if (first) first.focus();
  }

  function closeNav() {
    if (!navOpen()) return;
    const hadFocus = side.contains(document.activeElement);
    shell.classList.remove('pf-nav-open');
    menuBtn.setAttribute('aria-expanded', 'false');
    syncSideInert();
    if (hadFocus) menuBtn.focus();
  }

  menuBtn.addEventListener('click', () => (navOpen() ? closeNav() : openNav()));
  navBackdrop.addEventListener('click', closeNav);

  const DESKTOP_W = 820;
  const DESKTOP_H = 620;

  function layoutDemo() {
    fit.dataset.mode = demo.mode;
    const desktop = demo.mode === 'desktop';
    if (!desktop || demo.minimized) {
      fit.classList.remove('is-scaled');
      fit.style.width = '';
      fit.style.height = '';
      device.style.transform = '';
      syncSideInert();
      return;
    }
    const cs = getComputedStyle(stage);
    const availW =
      stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const availH = demo.maximized
      ? stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
      : Infinity;
    if (availW <= 0 || availW >= 780) {
      fit.classList.remove('is-scaled');
      fit.style.width = '';
      fit.style.height = '';
      device.style.transform = '';
      syncSideInert();
      return;
    }
    let scale = availW / DESKTOP_W;
    if (Number.isFinite(availH) && availH > 0) {
      scale = Math.min(scale, availH / DESKTOP_H);
    }
    fit.classList.add('is-scaled');
    fit.style.width = `${Math.round(DESKTOP_W * scale)}px`;
    fit.style.height = `${Math.round(DESKTOP_H * scale)}px`;
    device.style.transform = `scale(${scale})`;
    syncSideInert();
  }

  let inerted = [];
  function setBackgroundInert(on) {
    if (on) {
      if (inerted.length) return;
      let node = root;
      while (node && node !== document.body) {
        const parent = node.parentElement;
        if (!parent) break;
        for (const sib of parent.children) {
          if (sib === node || sib.tagName === 'SCRIPT') continue;
          if (!sib.inert) {
            sib.inert = true;
            inerted.push(sib);
          }
        }
        node = parent;
      }
    } else {
      inerted.forEach((el) => {
        el.inert = false;
      });
      inerted = [];
    }
  }

  function renderChrome() {
    root.classList.toggle('is-minimized', demo.minimized);
    root.classList.toggle('is-maximized', demo.maximized);
    document.body.classList.toggle('rd-locked', demo.maximized);
    stage.hidden = demo.minimized;
    setBackgroundInert(demo.maximized);

    minBtn.setAttribute('aria-expanded', String(!demo.minimized));
    minBtn.setAttribute('aria-label', demo.minimized ? 'Restore demo' : 'Minimize demo');
    minBtn.title = demo.minimized ? 'Restore' : 'Minimize';
    $('.rd-btn-label', minBtn).textContent = demo.minimized ? 'Restore' : 'Minimize';

    maxBtn.setAttribute('aria-pressed', String(demo.maximized));
    maxBtn.setAttribute('aria-label', demo.maximized ? 'Restore demo size' : 'Maximize demo');
    maxBtn.title = demo.maximized ? 'Restore size' : 'Maximize';
    $('.rd-btn-label', maxBtn).textContent = demo.maximized ? 'Restore' : 'Maximize';
    layoutDemo();
  }

  function setMode(mode) {
    demo.mode = mode === 'mobile' ? 'mobile' : 'desktop';
    device.dataset.mode = demo.mode;
    modeButtons.forEach((btn) =>
      btn.setAttribute('aria-pressed', String(btn.dataset.mode === demo.mode)),
    );
    closeNav();
    prefs.mode = demo.mode;
    savePrefs();
    layoutDemo();
  }

  modeButtons.forEach((btn) => btn.addEventListener('click', () => setMode(btn.dataset.mode)));

  minBtn.addEventListener('click', () => {
    demo.minimized = !demo.minimized;
    if (demo.minimized) demo.maximized = false;
    renderChrome();
  });

  maxBtn.addEventListener('click', () => {
    demo.maximized = !demo.maximized;
    if (demo.maximized) demo.minimized = false;
    renderChrome();
  });

  $('#rd-reset').addEventListener('click', () => {
    confirmDialog({
      title: 'Reset demo data?',
      message:
        'This replaces the products, categories, users and transactions stored in this browser with the original seed data.',
      confirmLabel: 'Reset data',
      danger: true,
      onConfirm: () => {
        data = seedData();
        Object.assign(ui, {
          page: 1,
          q: '',
          status: '',
          category: '',
          sort: 'default',
          order: 'default',
          includeDeleted: false,
        });
        ui.selected.clear();
        saveData('Demo data reset');
        render();
      },
    });
  });

  /* ── Dialog helpers ───────────────────────────────────────── */

  function showFormError(form, message) {
    const el = form.querySelector('[data-form-error]');
    if (el) {
      el.textContent = message;
      el.hidden = false;
    }
  }

  function openDialog({
    title,
    body,
    submitLabel = 'Save',
    cancelLabel = 'Cancel',
    danger = false,
    hideSubmit = false,
    onSubmit,
  }) {
    if (dialog.open) dialog.close();
    dialog.innerHTML = `
      <form class="pf-dialog-form" id="pf-dialog-form">
        <header class="pf-dialog-head">
          <h1 id="pf-dialog-title">${escapeHtml(title)}</h1>
          <button type="button" class="pf-dialog-x" data-dialog-close aria-label="Close dialog">
            <svg class="pf-ico" aria-hidden="true"><use href="#i-x"/></svg>
          </button>
        </header>
        <div class="pf-dialog-body">${body}</div>
        <footer class="pf-dialog-foot">
          <button type="button" class="pf-btn" data-dialog-close>${escapeHtml(cancelLabel)}</button>
          ${hideSubmit ? '' : `<button type="submit" class="pf-btn ${danger ? 'pf-danger' : 'pf-primary'}">${escapeHtml(submitLabel)}</button>`}
        </footer>
      </form>`;
    const form = $('#pf-dialog-form', dialog);
    $$('[data-dialog-close]', dialog).forEach((btn) =>
      btn.addEventListener('click', () => dialog.close()),
    );
    form.addEventListener('input', () => {
      const err = form.querySelector('[data-form-error]');
      if (err) err.hidden = true;
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!onSubmit) {
        dialog.close();
        return;
      }
      if (onSubmit(new FormData(form), form) !== false) dialog.close();
    });
    dialog.showModal();
    const first = dialog.querySelector('[autofocus], input:not([readonly]), select, textarea');
    if (first) requestAnimationFrame(() => first.focus());
  }

  function confirmDialog({ title, message, confirmLabel, danger = false, onConfirm }) {
    openDialog({
      title,
      body: `<p class="pf-dialog-note">${escapeHtml(message)}</p>`,
      submitLabel: confirmLabel,
      danger,
      onSubmit: onConfirm,
    });
  }

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    let pressedOutside = false;
    const outside = (event) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };
    dialog.addEventListener('pointerdown', (event) => {
      pressedOutside = outside(event);
    });
    dialog.addEventListener('pointerup', (event) => {
      if (pressedOutside && outside(event)) dialog.close();
    });
  }

  /* ── Data helpers ─────────────────────────────────────────── */

  function filteredProducts() {
    const q = ui.q.trim().toLowerCase();
    const rows = data.products.filter((p) => {
      if (!ui.includeDeleted && p.deletedAt) return false;
      if (q && !String(p.name).toLowerCase().includes(q)) return false;
      if (ui.status && p.status !== ui.status) return false;
      if (ui.category && p.categorySlug !== ui.category) return false;
      return true;
    });
    const field = ui.sort === 'price' ? 'price' : 'name';
    const dir = ui.order === 'desc' ? -1 : 1;
    return rows.slice().sort((a, b) => {
      const av = field === 'price' ? Number(a.price) || 0 : String(a.name).toLowerCase();
      const bv = field === 'price' ? Number(b.price) || 0 : String(b.name).toLowerCase();
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return (Number(a.id) || 0) - (Number(b.id) || 0);
    });
  }

  function selectOptions(entries, current) {
    return entries
      .map(
        ([value, label]) =>
          `<option value="${escapeHtml(value)}"${String(current) === String(value) ? ' selected' : ''}>${escapeHtml(label)}</option>`,
      )
      .join('');
  }

  /* ── Views ────────────────────────────────────────────────── */

  function dashboardHtml() {
    const liveProducts = data.products.filter((p) => !p.deletedAt);
    const active = liveProducts.filter((p) => p.status === 'active').length;
    const pending = data.transactions.filter((t) => t.status === 'pending').length;
    const revenue = data.transactions
      .filter((t) => t.status === 'completed')
      .reduce((sum, t) => sum + (t.type === 'expense' ? -1 : 1) * (Number(t.amount) || 0), 0);

    const groups = [
      [
        'Catalog',
        [
          ['products', 'Products', '/catalog/products', 'Full', 'box'],
          ['categories', 'Categories', '/catalog/categories', 'Full', 'tag'],
        ],
      ],
      ['Sales', [['transactions', 'Transactions', '/sales/transactions', 'Full', 'receipt']]],
      ['Access', [['users', 'Users', '/access/users', 'Full', 'users']]],
    ];
    const directory = groups
      .map(
        ([group, rows]) =>
          `<tr class="pf-group-row"><th colspan="3" scope="colgroup">${escapeHtml(group)}<span>${rows.length} resource${rows.length === 1 ? '' : 's'}</span></th></tr>` +
          rows
            .map(
              ([view, label, path, ops, icon]) => `<tr>
                <td data-label="Resource"><button type="button" class="pf-resource-link" data-nav="${view}"><svg class="pf-ico" aria-hidden="true"><use href="#i-${icon}"/></svg>${escapeHtml(label)}</button></td>
                <td data-label="Path" class="pf-path">${escapeHtml(path)}</td>
                <td data-label="Operations" class="pf-ops">${escapeHtml(ops)}</td>
              </tr>`,
            )
            .join(''),
      )
      .join('');

    return `
      <div class="pf-crumbs"><b>Dashboard</b></div>
      <div class="pf-titlebar">
        <div class="pf-titlerow">
          <h3>My Shop</h3>
          <span class="pf-count">4 resources in 3 groups</span>
        </div>
      </div>
      <div class="pf-stats">
        <button type="button" class="pf-stat" data-nav="products">
          <span class="pf-stat-label"><svg class="pf-ico" aria-hidden="true"><use href="#i-box"/></svg>Products</span>
          <span class="pf-stat-value">${liveProducts.length}</span>
          <span class="pf-stat-note">${active} active</span>
        </button>
        <button type="button" class="pf-stat" data-nav="categories">
          <span class="pf-stat-label"><svg class="pf-ico" aria-hidden="true"><use href="#i-tag"/></svg>Categories</span>
          <span class="pf-stat-value">${data.categories.length}</span>
          <span class="pf-stat-note">catalog groups</span>
        </button>
        <button type="button" class="pf-stat" data-nav="transactions">
          <span class="pf-stat-label"><svg class="pf-ico" aria-hidden="true"><use href="#i-receipt"/></svg>Transactions</span>
          <span class="pf-stat-value">${data.transactions.length}</span>
          <span class="pf-stat-note">${pending} pending</span>
        </button>
        <button type="button" class="pf-stat" data-nav="transactions">
          <span class="pf-stat-label"><svg class="pf-ico" aria-hidden="true"><use href="#i-wallet"/></svg>Net revenue</span>
          <span class="pf-stat-value">${escapeHtml(money.format(revenue))}</span>
          <span class="pf-stat-note">completed</span>
        </button>
      </div>
      <section class="pf-card" aria-label="Registered resources">
        <div class="pf-card-head">
          <h4>Resources</h4>
          <span>registered with rack()</span>
        </div>
        <div class="pf-table-wrap pf-directory-wrap" role="region" aria-label="Registered resources" tabindex="0">
          <table class="pf-table pf-directory">
            <thead><tr><th scope="col">Resource</th><th scope="col">Path</th><th scope="col">Operations</th></tr></thead>
            <tbody>${directory}</tbody>
          </table>
        </div>
      </section>`;
  }

  function productsHtml() {
    const filtered = filteredProducts();
    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    ui.page = Math.min(Math.max(ui.page, 1), pages);
    const start = (ui.page - 1) * PAGE_SIZE;
    const pageRows = filtered.slice(start, start + PAGE_SIZE);
    const pageIds = pageRows.map((p) => p.id);
    const allChecked = pageIds.length > 0 && pageIds.every((id) => ui.selected.has(id));
    const liveCount = data.products.filter((p) => !p.deletedAt).length;

    const categoryOptions = data.categories
      .map(
        (c) =>
          `<option value="${escapeHtml(c.slug)}"${ui.category === c.slug ? ' selected' : ''}>${escapeHtml(c.title)}</option>`,
      )
      .join('');

    const rowsHtml =
      pageRows.length === 0
        ? `<tr class="pf-empty-row"><td class="pf-empty-cell" colspan="7">No products match these filters.</td></tr>`
        : pageRows
            .map((p) => {
              const deleted = Boolean(p.deletedAt);
              const checked = ui.selected.has(p.id) ? ' checked' : '';
              return `<tr class="${deleted ? 'is-deleted' : ''}">
                <td class="pf-cell-check"><input type="checkbox" data-act="check-row" data-id="${escapeHtml(p.id)}" aria-label="Select ${escapeHtml(p.name)}"${checked}></td>
                <td data-label="Id">${escapeHtml(p.id)}</td>
                <th scope="row" class="pf-name-cell">${escapeHtml(p.name)}</th>
                <td data-label="Price">${escapeHtml(money.format(Number(p.price) || 0))}</td>
                <td data-label="Status">${deleted ? '<span class="pf-badge gray">deleted</span>' : p.status === 'active' ? '<span class="pf-badge green">active</span>' : '<span class="pf-badge yellow">archived</span>'}</td>
                <td data-label="Category">${escapeHtml(categoryLabel(p.categorySlug))}</td>
                <td class="pf-actions-cell" data-label="Actions">
                  <div class="pf-row-actions">
                    <button type="button" class="pf-link" data-act="view-product" data-id="${escapeHtml(p.id)}">View</button>
                    <button type="button" class="pf-link" data-act="edit-product" data-id="${escapeHtml(p.id)}">Edit</button>
                    ${
                      deleted
                        ? `<button type="button" class="pf-link" data-act="restore-product" data-id="${escapeHtml(p.id)}">Restore</button>`
                        : `<button type="button" class="pf-link danger" data-act="delete-product" data-id="${escapeHtml(p.id)}">Delete</button>
                           <button type="button" class="pf-link" data-act="duplicate-product" data-id="${escapeHtml(p.id)}">Duplicate</button>`
                    }
                  </div>
                </td>
              </tr>`;
            })
            .join('');

    const pageButtons = Array.from({ length: pages }, (_, i) => i + 1)
      .map(
        (n) =>
          `<button type="button" class="pf-page-btn" data-act="page" data-page="${n}"${n === ui.page ? ' aria-current="page"' : ''} aria-label="Page ${n}">${n}</button>`,
      )
      .join('');
    const range =
      total === 0
        ? 'No records found.'
        : `${start + 1}–${Math.min(start + PAGE_SIZE, total)} of ${total} records`;
    const bulkHtml = ui.selected.size
      ? `<div class="pf-bulk"><span>${ui.selected.size} selected</span><button type="button" class="pf-btn" data-act="bulk-delete">Delete selected</button><button type="button" class="pf-btn" data-act="bulk-clear">Clear</button></div>`
      : '';

    return `
      <div class="pf-crumbs">
        <span>Dashboard</span><span class="pf-crumb-sep" aria-hidden="true">/</span>
        <span>Catalog</span><span class="pf-crumb-sep" aria-hidden="true">/</span>
        <b>Products</b>
      </div>
      <div class="pf-titlebar">
        <div class="pf-titlerow">
          <h3><svg class="pf-ico" aria-hidden="true"><use href="#i-box"/></svg>Products</h3>
          <span class="pf-count">${liveCount} record${liveCount === 1 ? '' : 's'}${ui.includeDeleted ? ' · including deleted' : ''}</span>
        </div>
        <div class="pf-actions">
          <button type="button" class="pf-btn" data-act="export-products"><svg class="pf-ico" aria-hidden="true"><use href="#i-download"/></svg>Export CSV</button>
          <button type="button" class="pf-btn pf-primary" data-act="new-product"><svg class="pf-ico" aria-hidden="true"><use href="#i-plus"/></svg>New record</button>
        </div>
      </div>
      <form class="pf-toolbar" id="pf-filters">
        <label class="pf-field pf-field--search"><span>Search</span>
          <input type="search" name="q" placeholder="Product name" value="${escapeHtml(ui.q)}"></label>
        <label class="pf-field"><span>Status</span>
          <select name="status">${selectOptions([['', 'All'], ['active', 'active'], ['archived', 'archived']], ui.status)}</select></label>
        <label class="pf-field"><span>Category</span>
          <select name="category"><option value="">All</option>${categoryOptions}</select></label>
        <label class="pf-field"><span>Sort</span>
          <select name="sort">${selectOptions([['default', 'Default'], ['name', 'Name'], ['price', 'Price']], ui.sort)}</select></label>
        <label class="pf-field"><span>Order</span>
          <select name="order">${selectOptions([['default', 'Default'], ['asc', 'Ascending'], ['desc', 'Descending']], ui.order)}</select></label>
        <button class="pf-btn pf-filter-apply" type="submit">Apply</button>
        <label class="pf-check"><input type="checkbox" name="deleted"${ui.includeDeleted ? ' checked' : ''}><span>Show deleted</span></label>
      </form>
      ${bulkHtml}
      <div class="pf-table-wrap" role="region" aria-label="Products table" tabindex="0">
        <table class="pf-table pf-stack">
          <caption class="pf-sr">Products</caption>
          <thead>
            <tr>
              <th class="pf-c-col-check" scope="col"><input type="checkbox" data-act="check-all" aria-label="Select all products on this page"${allChecked ? ' checked' : ''}></th>
              <th scope="col">Id</th>
              <th scope="col">Product name</th>
              <th scope="col">Price</th>
              <th scope="col">Status</th>
              <th scope="col">Category</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="pf-paginate">
        <span>${range}</span>
        <nav class="pf-pager" aria-label="Products pagination">
          <button type="button" class="pf-page-btn" data-act="page" data-page="${ui.page - 1}"${ui.page <= 1 ? ' disabled' : ''}>Previous</button>
          ${pageButtons}
          <button type="button" class="pf-page-btn" data-act="page" data-page="${ui.page + 1}"${ui.page >= pages ? ' disabled' : ''}>Next</button>
        </nav>
      </div>`;
  }

  function categoriesHtml() {
    const rows = data.categories
      .slice()
      .sort((a, b) => String(a.title).localeCompare(String(b.title)))
      .map((c) => {
        const used = data.products.filter(
          (p) => !p.deletedAt && p.categorySlug === c.slug,
        ).length;
        return `<tr>
          <td data-label="Slug" class="pf-path">${escapeHtml(c.slug)}</td>
          <th scope="row" class="pf-name-cell">${escapeHtml(c.title)}</th>
          <td data-label="Products">${used}</td>
          <td class="pf-actions-cell" data-label="Actions">
            <div class="pf-row-actions">
              <button type="button" class="pf-link" data-act="edit-category" data-slug="${escapeHtml(c.slug)}">Edit</button>
              <button type="button" class="pf-link danger" data-act="delete-category" data-slug="${escapeHtml(c.slug)}">Delete</button>
            </div>
          </td>
        </tr>`;
      })
      .join('');

    return `
      <div class="pf-crumbs">
        <span>Dashboard</span><span class="pf-crumb-sep" aria-hidden="true">/</span>
        <span>Catalog</span><span class="pf-crumb-sep" aria-hidden="true">/</span>
        <b>Categories</b>
      </div>
      <div class="pf-titlebar">
        <div class="pf-titlerow">
          <h3><svg class="pf-ico" aria-hidden="true"><use href="#i-tag"/></svg>Categories</h3>
          <span class="pf-count">${data.categories.length} record${data.categories.length === 1 ? '' : 's'}</span>
        </div>
        <div class="pf-actions">
          <button type="button" class="pf-btn pf-primary" data-act="new-category"><svg class="pf-ico" aria-hidden="true"><use href="#i-plus"/></svg>New category</button>
        </div>
      </div>
      <div class="pf-table-wrap" role="region" aria-label="Categories table" tabindex="0">
        <table class="pf-table pf-stack">
          <caption class="pf-sr">Categories</caption>
          <thead><tr><th scope="col">Slug</th><th scope="col">Title</th><th scope="col">Products</th><th scope="col">Actions</th></tr></thead>
          <tbody>${rows || `<tr class="pf-empty-row"><td class="pf-empty-cell" colspan="4">No categories yet.</td></tr>`}</tbody>
        </table>
      </div>`;
  }

  function transactionsHtml() {
    const rows = data.transactions
      .slice()
      .sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0))
      .map((t) => {
        const amount = Number(t.amount) || 0;
        const isIncome = t.type !== 'expense';
        const user = data.users.find((u) => u.id === t.userId);
        return `<tr>
          <td data-label="Id">${escapeHtml(t.id)}</td>
          <th scope="row" class="pf-name-cell">${escapeHtml(t.description || '—')}</th>
          <td data-label="User">${escapeHtml(user ? user.email : 'Unknown user')}</td>
          <td data-label="Amount"><span class="${isIncome ? 'pf-amount-in' : 'pf-amount-out'}">${isIncome ? '+' : '−'}${escapeHtml(money.format(amount))}</span></td>
          <td data-label="Status"><span class="pf-badge ${t.status === 'completed' ? 'green' : 'yellow'}">${escapeHtml(t.status)}</span></td>
          <td class="pf-actions-cell" data-label="Actions">
            <div class="pf-row-actions">
              <button type="button" class="pf-link" data-act="toggle-transaction" data-id="${escapeHtml(t.id)}">${t.status === 'completed' ? 'Mark pending' : 'Mark completed'}</button>
              <button type="button" class="pf-link" data-act="edit-transaction" data-id="${escapeHtml(t.id)}">Edit</button>
              <button type="button" class="pf-link danger" data-act="delete-transaction" data-id="${escapeHtml(t.id)}">Delete</button>
            </div>
          </td>
        </tr>`;
      })
      .join('');

    return `
      <div class="pf-crumbs">
        <span>Dashboard</span><span class="pf-crumb-sep" aria-hidden="true">/</span>
        <span>Sales</span><span class="pf-crumb-sep" aria-hidden="true">/</span>
        <b>Transactions</b>
      </div>
      <div class="pf-titlebar">
        <div class="pf-titlerow">
          <h3><svg class="pf-ico" aria-hidden="true"><use href="#i-receipt"/></svg>Transactions</h3>
          <span class="pf-count">${data.transactions.length} record${data.transactions.length === 1 ? '' : 's'}</span>
        </div>
        <div class="pf-actions">
          <button type="button" class="pf-btn pf-primary" data-act="new-transaction"><svg class="pf-ico" aria-hidden="true"><use href="#i-plus"/></svg>New transaction</button>
        </div>
      </div>
      <div class="pf-table-wrap" role="region" aria-label="Transactions table" tabindex="0">
        <table class="pf-table pf-stack">
          <caption class="pf-sr">Transactions</caption>
          <thead><tr><th scope="col">Id</th><th scope="col">Description</th><th scope="col">User</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
          <tbody>${rows || `<tr class="pf-empty-row"><td class="pf-empty-cell" colspan="6">No transactions yet.</td></tr>`}</tbody>
        </table>
      </div>`;
  }

  function usersHtml() {
    const rows = data.users
      .slice()
      .sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0))
      .map(
        (u) => `<tr>
          <td data-label="Id">${escapeHtml(u.id)}</td>
          <th scope="row" class="pf-name-cell">${escapeHtml(u.email)}</th>
          <td data-label="Role"><span class="pf-badge ${u.role === 'admin' ? 'navy' : 'gray'}">${escapeHtml(u.role)}</span></td>
          <td class="pf-actions-cell" data-label="Actions">
            <div class="pf-row-actions">
              <button type="button" class="pf-link" data-act="edit-user" data-id="${escapeHtml(u.id)}">Edit</button>
              <button type="button" class="pf-link danger" data-act="delete-user" data-id="${escapeHtml(u.id)}">Delete</button>
            </div>
          </td>
        </tr>`,
      )
      .join('');

    return `
      <div class="pf-crumbs">
        <span>Dashboard</span><span class="pf-crumb-sep" aria-hidden="true">/</span>
        <span>Access</span><span class="pf-crumb-sep" aria-hidden="true">/</span>
        <b>Users</b>
      </div>
      <div class="pf-titlebar">
        <div class="pf-titlerow">
          <h3><svg class="pf-ico" aria-hidden="true"><use href="#i-users"/></svg>Users</h3>
          <span class="pf-count">${data.users.length} record${data.users.length === 1 ? '' : 's'}</span>
        </div>
        <div class="pf-actions">
          <button type="button" class="pf-btn pf-primary" data-act="new-user"><svg class="pf-ico" aria-hidden="true"><use href="#i-plus"/></svg>New user</button>
        </div>
      </div>
      <div class="pf-table-wrap" role="region" aria-label="Users table" tabindex="0">
        <table class="pf-table pf-stack">
          <caption class="pf-sr">Users</caption>
          <thead><tr><th scope="col">Id</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Actions</th></tr></thead>
          <tbody>${rows || `<tr class="pf-empty-row"><td class="pf-empty-cell" colspan="4">No users yet.</td></tr>`}</tbody>
        </table>
      </div>`;
  }

  function renderNav() {
    navButtons.forEach((btn) => {
      if (btn.dataset.nav === ui.view) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    const counts = {
      products: data.products.filter((p) => !p.deletedAt).length,
      categories: data.categories.length,
      transactions: data.transactions.length,
      users: data.users.length,
    };
    countEls.forEach((el) => {
      el.textContent = String(counts[el.dataset.count] ?? '');
    });
  }

  function render() {
    renderNav();
    if (ui.view === 'products') viewEl.innerHTML = productsHtml();
    else if (ui.view === 'categories') viewEl.innerHTML = categoriesHtml();
    else if (ui.view === 'transactions') viewEl.innerHTML = transactionsHtml();
    else if (ui.view === 'users') viewEl.innerHTML = usersHtml();
    else viewEl.innerHTML = dashboardHtml();
  }

  function setView(view) {
    if (!['dashboard', 'products', 'categories', 'transactions', 'users'].includes(view)) return;
    ui.view = view;
    ui.page = 1;
    ui.selected.clear();
    closeNav();
    render();
    const main = $('.pf-main', shell);
    if (main) main.scrollTop = 0;
  }

  /* ── Forms & actions ──────────────────────────────────────── */

  function openProductDialog(product) {
    const editing = Boolean(product);
    const p = product || { name: '', price: 0, status: 'active', categorySlug: '' };
    const categoryOptions = data.categories
      .map(
        (c) =>
          `<option value="${escapeHtml(c.slug)}"${p.categorySlug === c.slug ? ' selected' : ''}>${escapeHtml(c.title)}</option>`,
      )
      .join('');
    const body = `
      <p class="pf-form-error" data-form-error role="alert" hidden></p>
      <div class="pf-form-grid">
        <label class="pf-form-field pf-form-field--wide"><span>Product name</span>
          <input class="pf-input" name="name" value="${escapeHtml(p.name)}" required autofocus></label>
        <label class="pf-form-field"><span>Price (IDR)</span>
          <input class="pf-input" name="price" type="number" min="0" step="1" value="${escapeHtml(p.price)}" required></label>
        <label class="pf-form-field"><span>Status</span>
          <select class="pf-select" name="status">${selectOptions([['active', 'active'], ['archived', 'archived']], p.status)}</select></label>
        <label class="pf-form-field pf-form-field--wide"><span>Category</span>
          <select class="pf-select" name="categorySlug"><option value="">Uncategorized</option>${categoryOptions}</select></label>
      </div>`;
    openDialog({
      title: editing ? `Edit product #${product.id}` : 'New product',
      body,
      submitLabel: editing ? 'Save changes' : 'Create product',
      onSubmit: (fd, form) => {
        const name = String(fd.get('name') || '').trim();
        const price = Number(fd.get('price'));
        if (!name) {
          showFormError(form, 'Product name is required.');
          return false;
        }
        if (!Number.isFinite(price) || price < 0) {
          showFormError(form, 'Price must be zero or greater.');
          return false;
        }
        const status = fd.get('status') === 'archived' ? 'archived' : 'active';
        const categorySlug = String(fd.get('categorySlug') || '');
        if (editing) {
          const idx = data.products.findIndex((x) => x.id === product.id);
          if (idx >= 0) {
            data.products[idx] = { ...data.products[idx], name, price, status, categorySlug };
          }
          saveData('Product updated');
        } else {
          data.products.push({
            id: nextId(data.products),
            name,
            price,
            status,
            categorySlug,
            deletedAt: null,
          });
          saveData('Product created');
        }
        render();
        return true;
      },
    });
  }

  function openProductView(product) {
    const body = `
      <dl class="pf-detail-grid">
        <dt>Id</dt><dd>${escapeHtml(product.id)}</dd>
        <dt>Name</dt><dd>${escapeHtml(product.name)}</dd>
        <dt>Price</dt><dd>${escapeHtml(money.format(Number(product.price) || 0))}</dd>
        <dt>Status</dt><dd>${escapeHtml(product.status)}</dd>
        <dt>Category</dt><dd>${escapeHtml(categoryLabel(product.categorySlug))}</dd>
        <dt>Deleted</dt><dd>${product.deletedAt ? escapeHtml(formatDate(product.deletedAt)) : 'No'}</dd>
      </dl>`;
    openDialog({
      title: `Product #${product.id}`,
      body,
      hideSubmit: true,
      cancelLabel: 'Close',
    });
  }

  function openCategoryDialog(category) {
    const editing = Boolean(category);
    const c = category || { slug: '', title: '' };
    const body = `
      <p class="pf-form-error" data-form-error role="alert" hidden></p>
      <div class="pf-form-grid">
        <label class="pf-form-field"><span>Slug</span>
          <input class="pf-input" name="slug" value="${escapeHtml(c.slug)}" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" title="Lowercase letters, numbers and single hyphens"${editing ? ' readonly' : ' required autofocus'}>
          ${editing ? '<span class="pf-form-hint">Primary key cannot be changed.</span>' : ''}
        </label>
        <label class="pf-form-field"><span>Title</span>
          <input class="pf-input" name="title" value="${escapeHtml(c.title)}" required${editing ? ' autofocus' : ''}></label>
      </div>`;
    openDialog({
      title: editing ? 'Edit category' : 'New category',
      body,
      submitLabel: editing ? 'Save changes' : 'Create category',
      onSubmit: (fd, form) => {
        const title = String(fd.get('title') || '').trim();
        if (!title) {
          showFormError(form, 'Title is required.');
          return false;
        }
        if (editing) {
          const row = data.categories.find((x) => x.slug === category.slug);
          if (row) row.title = title;
          saveData('Category updated');
        } else {
          const slug = String(fd.get('slug') || '').trim().toLowerCase();
          if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
            showFormError(form, 'Slug must use lowercase letters, numbers and single hyphens.');
            return false;
          }
          if (data.categories.some((x) => x.slug === slug)) {
            showFormError(form, 'That slug is already in use.');
            return false;
          }
          data.categories.push({ slug, title });
          saveData('Category created');
        }
        render();
        return true;
      },
    });
  }

  function openTransactionDialog(tx) {
    const editing = Boolean(tx);
    const t = tx || {
      description: '',
      amount: 0,
      userId: data.users[0]?.id ?? '',
      status: 'pending',
      type: 'income',
    };
    const userOptions = data.users
      .map(
        (u) =>
          `<option value="${escapeHtml(u.id)}"${Number(t.userId) === Number(u.id) ? ' selected' : ''}>${escapeHtml(u.email)}</option>`,
      )
      .join('');
    const body = `
      <p class="pf-form-error" data-form-error role="alert" hidden></p>
      <div class="pf-form-grid">
        <label class="pf-form-field pf-form-field--wide"><span>Description</span>
          <input class="pf-input" name="description" value="${escapeHtml(t.description)}" required autofocus></label>
        <label class="pf-form-field"><span>Amount (IDR)</span>
          <input class="pf-input" name="amount" type="number" min="0" step="1" value="${escapeHtml(t.amount)}" required></label>
        <label class="pf-form-field"><span>User</span>
          <select class="pf-select" name="userId" required>${userOptions || '<option value="">No users available</option>'}</select></label>
        <label class="pf-form-field"><span>Type</span>
          <select class="pf-select" name="type">${selectOptions([['income', 'income'], ['expense', 'expense']], t.type)}</select></label>
        <label class="pf-form-field"><span>Status</span>
          <select class="pf-select" name="status">${selectOptions([['pending', 'pending'], ['completed', 'completed']], t.status)}</select></label>
      </div>`;
    openDialog({
      title: editing ? `Edit transaction #${tx.id}` : 'New transaction',
      body,
      submitLabel: editing ? 'Save changes' : 'Create transaction',
      onSubmit: (fd, form) => {
        const description = String(fd.get('description') || '').trim();
        const amount = Number(fd.get('amount'));
        const userId = Number(fd.get('userId'));
        if (!description) {
          showFormError(form, 'Description is required.');
          return false;
        }
        if (!Number.isFinite(amount) || amount < 0) {
          showFormError(form, 'Amount must be zero or greater.');
          return false;
        }
        if (!data.users.some((u) => u.id === userId)) {
          showFormError(form, 'Choose a user.');
          return false;
        }
        const type = fd.get('type') === 'expense' ? 'expense' : 'income';
        const status = fd.get('status') === 'completed' ? 'completed' : 'pending';
        if (editing) {
          const idx = data.transactions.findIndex((x) => x.id === tx.id);
          if (idx >= 0) {
            data.transactions[idx] = { ...data.transactions[idx], description, amount, userId, type, status };
          }
          saveData('Transaction updated');
        } else {
          data.transactions.push({ id: nextId(data.transactions), userId, description, amount, status, type });
          saveData('Transaction created');
        }
        render();
        return true;
      },
    });
  }

  function openUserDialog(user) {
    const editing = Boolean(user);
    const u = user || { email: '', role: 'user' };
    const body = `
      <p class="pf-form-error" data-form-error role="alert" hidden></p>
      <div class="pf-form-grid">
        <label class="pf-form-field pf-form-field--wide"><span>Email</span>
          <input class="pf-input" name="email" type="email" value="${escapeHtml(u.email)}" required autofocus></label>
        <label class="pf-form-field"><span>Role</span>
          <select class="pf-select" name="role">${selectOptions([['user', 'user'], ['admin', 'admin']], u.role)}</select></label>
      </div>`;
    openDialog({
      title: editing ? `Edit user #${user.id}` : 'New user',
      body,
      submitLabel: editing ? 'Save changes' : 'Create user',
      onSubmit: (fd, form) => {
        const email = String(fd.get('email') || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          showFormError(form, 'Enter a valid email address.');
          return false;
        }
        if (data.users.some((x) => x.email.toLowerCase() === email.toLowerCase() && (!editing || x.id !== user.id))) {
          showFormError(form, 'That email is already in use.');
          return false;
        }
        const role = fd.get('role') === 'admin' ? 'admin' : 'user';
        if (editing) {
          const row = data.users.find((x) => x.id === user.id);
          if (row) {
            row.email = email;
            row.role = role;
          }
          saveData('User updated');
        } else {
          data.users.push({ id: nextId(data.users), email, role });
          saveData('User created');
        }
        render();
        return true;
      },
    });
  }

  function exportProductsCsv() {
    const rows = filteredProducts();
    if (!rows.length) {
      toast('No products to export');
      return;
    }
    const csvCell = (value) => {
      const s = String(value ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [['id', 'name', 'price', 'status', 'category', 'deleted_at'].join(',')];
    rows.forEach((p) => {
      lines.push(
        [p.id, p.name, p.price, p.status, categoryLabel(p.categorySlug), p.deletedAt || '']
          .map(csvCell)
          .join(','),
      );
    });
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'products.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    toast(`Exported ${rows.length} product${rows.length === 1 ? '' : 's'}`);
  }

  function handleAction(act, btn) {
    const id = Number(btn.dataset.id);
    const slug = btn.dataset.slug || '';
    const product = () => data.products.find((p) => p.id === id);
    const transaction = () => data.transactions.find((t) => t.id === id);
    const user = () => data.users.find((u) => u.id === id);

    switch (act) {
      case 'page':
        ui.page = Number(btn.dataset.page) || 1;
        render();
        return;
      case 'new-product':
        openProductDialog();
        return;
      case 'export-products':
        exportProductsCsv();
        return;
      case 'view-product': {
        const p = product();
        if (p) openProductView(p);
        return;
      }
      case 'edit-product': {
        const p = product();
        if (p) openProductDialog(p);
        return;
      }
      case 'delete-product': {
        const p = product();
        if (!p) return;
        p.deletedAt = nowIso();
        ui.selected.delete(p.id);
        saveData(`${p.name} deleted. Show deleted to restore.`);
        render();
        return;
      }
      case 'restore-product': {
        const p = product();
        if (!p) return;
        p.deletedAt = null;
        saveData(`${p.name} restored`);
        render();
        return;
      }
      case 'duplicate-product': {
        const p = product();
        if (!p) return;
        const copy = {
          ...p,
          id: nextId(data.products),
          name: `${p.name} (copy)`,
          deletedAt: null,
        };
        data.products.push(copy);
        saveData(`Duplicated as “${copy.name}”`);
        render();
        return;
      }
      case 'bulk-delete': {
        let count = 0;
        data.products.forEach((p) => {
          if (ui.selected.has(p.id) && !p.deletedAt) {
            p.deletedAt = nowIso();
            count += 1;
          }
        });
        if (count > 0) {
          ui.selected.clear();
          saveData(`${count} product${count === 1 ? '' : 's'} deleted`);
          render();
        } else {
          toast('Selected products are already deleted');
        }
        return;
      }
      case 'bulk-clear':
        ui.selected.clear();
        render();
        return;
      case 'new-category':
        openCategoryDialog();
        return;
      case 'edit-category': {
        const c = data.categories.find((x) => x.slug === slug);
        if (c) openCategoryDialog(c);
        return;
      }
      case 'delete-category': {
        const c = data.categories.find((x) => x.slug === slug);
        if (!c) return;
        const used = data.products.filter((p) => !p.deletedAt && p.categorySlug === c.slug).length;
        confirmDialog({
          title: `Delete “${c.title}”?`,
          message: used
            ? `${used} product${used === 1 ? '' : 's'} will become uncategorized. This cannot be undone.`
            : 'This cannot be undone.',
          confirmLabel: 'Delete category',
          danger: true,
          onConfirm: () => {
            data.categories = data.categories.filter((x) => x.slug !== c.slug);
            data.products.forEach((p) => {
              if (p.categorySlug === c.slug) p.categorySlug = '';
            });
            if (ui.category === c.slug) ui.category = '';
            saveData('Category deleted');
            render();
          },
        });
        return;
      }
      case 'new-transaction':
        openTransactionDialog();
        return;
      case 'edit-transaction': {
        const t = transaction();
        if (t) openTransactionDialog(t);
        return;
      }
      case 'toggle-transaction': {
        const t = transaction();
        if (!t) return;
        t.status = t.status === 'completed' ? 'pending' : 'completed';
        saveData(`Transaction marked ${t.status}`);
        render();
        return;
      }
      case 'delete-transaction': {
        const t = transaction();
        if (!t) return;
        confirmDialog({
          title: 'Delete transaction?',
          message: `“${t.description || 'Transaction #' + t.id}” will be removed permanently.`,
          confirmLabel: 'Delete transaction',
          danger: true,
          onConfirm: () => {
            data.transactions = data.transactions.filter((x) => x.id !== t.id);
            saveData('Transaction deleted');
            render();
          },
        });
        return;
      }
      case 'new-user':
        openUserDialog();
        return;
      case 'edit-user': {
        const u = user();
        if (u) openUserDialog(u);
        return;
      }
      case 'delete-user': {
        const u = user();
        if (!u) return;
        confirmDialog({
          title: 'Delete user?',
          message: `“${u.email}” will be removed. Transactions that reference this user will show as unknown.`,
          confirmLabel: 'Delete user',
          danger: true,
          onConfirm: () => {
            data.users = data.users.filter((x) => x.id !== u.id);
            saveData('User deleted');
            render();
          },
        });
        return;
      }
      default:
    }
  }

  function syncSelectionUi() {
    const filtered = filteredProducts();
    const start = (ui.page - 1) * PAGE_SIZE;
    const pageIds = filtered.slice(start, start + PAGE_SIZE).map((p) => p.id);
    const checkAll = viewEl.querySelector('[data-act="check-all"]');
    if (checkAll) {
      checkAll.checked = pageIds.length > 0 && pageIds.every((id) => ui.selected.has(id));
      checkAll.indeterminate =
        pageIds.some((id) => ui.selected.has(id)) && !checkAll.checked;
    }
    const bulk = viewEl.querySelector('.pf-bulk');
    if (ui.selected.size === 0) {
      if (bulk) bulk.remove();
      return;
    }
    const html = `<span>${ui.selected.size} selected</span><button type="button" class="pf-btn" data-act="bulk-delete">Delete selected</button><button type="button" class="pf-btn" data-act="bulk-clear">Clear</button>`;
    if (bulk) bulk.innerHTML = html;
    else {
      const wrap = viewEl.querySelector('.pf-table-wrap');
      if (wrap) wrap.insertAdjacentHTML('beforebegin', `<div class="pf-bulk">${html}</div>`);
    }
  }

  root.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-nav]');
    if (nav) {
      setView(nav.dataset.nav);
      return;
    }
    const btn = event.target.closest('button[data-act]');
    if (!btn || btn.disabled) return;
    handleAction(btn.dataset.act, btn);
  });

  viewEl.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.dataset.act === 'check-row') {
      const id = Number(target.dataset.id);
      if (target.checked) ui.selected.add(id);
      else ui.selected.delete(id);
      syncSelectionUi();
    } else if (target.dataset.act === 'check-all') {
      const filtered = filteredProducts();
      const start = (ui.page - 1) * PAGE_SIZE;
      filtered
        .slice(start, start + PAGE_SIZE)
        .forEach((p) => {
          if (target.checked) ui.selected.add(p.id);
          else ui.selected.delete(p.id);
        });
      render();
    } else if (target.matches('#pf-filters input[name="deleted"]')) {
      const form = target.closest('form');
      if (form) form.requestSubmit();
    }
  });

  viewEl.addEventListener('submit', (event) => {
    if (event.target.id !== 'pf-filters') return;
    event.preventDefault();
    const fd = new FormData(event.target);
    ui.q = String(fd.get('q') || '');
    ui.status = String(fd.get('status') || '');
    ui.category = String(fd.get('category') || '');
    ui.sort = String(fd.get('sort') || 'default');
    ui.order = String(fd.get('order') || 'default');
    ui.includeDeleted = fd.get('deleted') === 'on';
    ui.page = 1;
    ui.selected.clear();
    render();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (dialog.open) return;
    if (navOpen()) closeNav();
    else if (demo.maximized) {
      demo.maximized = false;
      renderChrome();
    }
  });

  window.addEventListener('resize', layoutDemo);

  setMode(demo.mode);
  renderChrome();
  render();
  setSaved(storageOk);
}

function initCopy() {
  $$('.copy-btn').forEach((btn) => {
    const target = document.getElementById(btn.dataset.copy);
    if (!target) return;
    btn.addEventListener('click', async () => {
      const text = target.textContent;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const range = document.createRange();
        range.selectNodeContents(target);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.execCommand('copy');
        sel.removeAllRanges();
      }
      const prev = btn.textContent;
      btn.textContent = 'Copied';
      btn.disabled = true;
      setTimeout(() => {
        btn.textContent = prev;
        btn.disabled = false;
      }, 1600);
    });
  });
}

function initNav() {
  const toggle = $('.nav-toggle');
  const sheet = $('#nav-sheet');
  if (!toggle || !sheet) return;
  const close = () => {
    sheet.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
    setTimeout(() => {
      if (!sheet.classList.contains('open')) sheet.hidden = true;
    }, 300);
  };
  toggle.addEventListener('click', () => {
    const open = sheet.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
    if (open) sheet.hidden = false;
    else close();
  });
  $$('a', sheet).forEach((a) => a.addEventListener('click', close));
  document.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  document.addEventListener('click', (e) => {
    if (sheet.classList.contains('open') && !sheet.contains(e.target) && !toggle.contains(e.target)) close();
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initReveal();
  initRack();
  initCaps();
  initHow();
  initPanel();
  initCopy();
  initNav();
});
