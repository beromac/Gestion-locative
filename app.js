(function () {
  'use strict';
  const L = window.Logic, H = window.Holidays;
  const KEY = 'locatif.v1';
  const ZC = { A: '#2563eb', B: '#16a34a', C: '#ea580c' };
  const PALETTE = ['#0f766e', '#7c3aed', '#db2777', '#ca8a04', '#dc2626', '#475569', '#0891b2', '#65a30d'];
  const PLATFORMS = ['Airbnb', 'Booking', 'Direct', 'Abritel', 'Autre'];
  const STATUS = { confirmed: 'Confirmée', option: 'Option (non confirmée)', blocked: 'Bloqué (propriétaire)' };
  const num = L.num;

  /* ---------- État & persistance ---------- */
  const blank = () => ({
    v: 1, apartments: [], bookings: [], expenses: [], documents: [],
    settings: { updatedAt: 0, owner: {}, colorMode: 'apt', tmi: 30, ps: 17.2 }
  });
  function load() {
    try { return Object.assign(blank(), JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { return blank(); }
  }
  let S = load();
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Stockage plein : exportez une sauvegarde'); } };
  const save = () => { persist(); if (window.Sync) Sync.schedulePush(); };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  function upsert(coll, item) {
    item.updatedAt = Date.now();
    const i = S[coll].findIndex(x => x.id === item.id);
    if (i >= 0) S[coll][i] = item; else S[coll].push(item);
    save();
  }
  function remove(coll, id) {
    const it = S[coll].find(x => x.id === id);
    if (it) { it.deleted = true; it.updatedAt = Date.now(); save(); }
  }
  const apts = () => L.alive(S.apartments);
  const aptById = id => S.apartments.find(a => a.id === id);
  const bookingById = id => S.bookings.find(b => b.id === id);

  /* ---------- Utilitaires ---------- */
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const eur2 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 });
  const fmt = n => eur0.format(n || 0);
  const fmt2 = n => eur2.format(n || 0);
  const pct = n => n == null ? '–' : (n * 100).toFixed(1).replace('.', ',') + ' %';
  const fdate = s => s ? L.parse(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const fshort = s => s ? L.parse(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '';
  const cls = n => n >= 0 ? 'pos' : 'neg';
  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function download(name, content, type) {
    const blob = new Blob([content], { type: type || 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const csvCell = v => { const s = String(v == null ? '' : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const toCsv = rows => '\ufeff' + rows.map(r => r.map(csvCell).join(';')).join('\n');

  /* ---------- UI state ---------- */
  const now = new Date();
  const ui = {
    tab: 'planning', month: { y: now.getFullYear(), m: now.getMonth() }, aptFilter: 'all',
    zones: { A: true, B: true, C: true }, year: now.getFullYear(), expApt: 'all', docType: 'all'
  };
  let charts = [];
  let modalOpen = false, pendingRender = false;

  /* ---------- Rendu principal ---------- */
  function render() {
    if (modalOpen) { pendingRender = true; return; }
    charts.forEach(c => c.destroy()); charts = [];
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
    const fn = { planning: rPlanning, apts: rApts, expenses: rExpenses, docs: rDocs, tax: rTax, stats: rStats, settings: rSettings }[ui.tab];
    $('#main').innerHTML = fn();
    if (ui.tab === 'stats') drawCharts();
    window.scrollTo(0, 0);
  }
  function rerenderKeepScroll() { const y = window.scrollY; render(); window.scrollTo(0, y); }

  function noApts() {
    return `<div class="card"><h2>Bienvenue 👋</h2><p class="muted">Commencez par ajouter votre premier appartement : prix d'achat, zone de vacances scolaires (A, B ou C) et couleur. Ensuite vous pourrez ajouter vos locations dans le planning.</p>
    <button class="btn primary" data-act="newApt">+ Ajouter un appartement</button></div>`;
  }

  /* ---------- Planning ---------- */
  function bookingColor(b) {
    if (b.status === 'blocked') return '#6b7280';
    const a = aptById(b.aptId);
    if (S.settings.colorMode === 'zone') return ZC[a && a.zone] || '#64748b';
    return (a && a.color) || '#0f766e';
  }
  function rPlanning() {
    const A = apts();
    if (!A.length) return noApts();
    const { y, m } = ui.month;
    const first = new Date(y, m, 1), dim = new Date(y, m + 1, 0).getDate();
    const off = (first.getDay() + 6) % 7, weeks = Math.ceil((off + dim) / 7);
    const gridStart = L.addDays(L.iso(first), -off);
    const today = L.today();
    const bks = L.alive(S.bookings).filter(b => ui.aptFilter === 'all' || b.aptId === ui.aptFilter);
    const title = first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

    let html = `<div class="chips">
      <button class="chip ${ui.aptFilter === 'all' ? 'on' : ''}" data-act="aptFilter" data-id="all">Tous</button>
      ${A.map(a => `<button class="chip ${ui.aptFilter === a.id ? 'on' : ''}" data-act="aptFilter" data-id="${a.id}"><i class="dot" style="background:${a.color}"></i>${esc(a.name)}</button>`).join('')}
    </div>
    <div class="cal-head">
      <button class="btn sm" data-act="prevMonth">‹</button>
      <h2>${esc(title)} <button class="btn sm" data-act="todayMonth">Aujourd'hui</button></h2>
      <button class="btn sm" data-act="nextMonth">›</button>
    </div>
    <div class="dow">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<div>${d}</div>`).join('')}</div>
    <div class="cal">`;
    for (let w = 0; w < weeks; w++) {
      const days = []; for (let i = 0; i < 7; i++) days.push(L.addDays(gridStart, w * 7 + i));
      const ws = days[0], we = L.addDays(days[6], 1);
      const items = bks.filter(b => b.start < we && b.end > ws).map(b => {
        const s = b.start > ws ? b.start : ws, e = b.end < we ? b.end : we;
        return { b, col: L.diffDays(ws, s), span: L.diffDays(s, e), cl: b.start < ws, cr: b.end > we };
      }).sort((p, q) => p.col - q.col || q.span - p.span);
      const lanes = [];
      items.forEach(it => { let l = 0; while (lanes[l] !== undefined && lanes[l] > it.col) l++; lanes[l] = it.col + it.span; it.lane = l; });
      const h = 26 + Math.max(1, lanes.length) * 19 + 8;
      html += `<div class="week" style="min-height:${h}px">${days.map(d => {
        const inM = +d.slice(5, 7) === m + 1;
        const st = ['A', 'B', 'C'].filter(z => ui.zones[z] && H.inHoliday(z, d)).map(z => `<i style="background:${ZC[z]}"></i>`).join('');
        return `<div class="day ${inM ? '' : 'other'} ${d === today ? 'today' : ''}" data-act="dayClick" data-date="${d}" style="min-height:${h}px"><span class="n">${+d.slice(8)}</span>${st ? `<div class="stripes">${st}</div>` : ''}</div>`;
      }).join('')}
      ${items.map(it => {
        const a = aptById(it.b.aptId);
        const label = (a ? a.name : '?') + (it.b.guest ? ' · ' + it.b.guest : '');
        return `<div class="bar ${it.b.status === 'option' ? 'option' : ''} ${it.b.status === 'blocked' ? 'blocked' : ''} ${it.cl ? 'cl' : ''} ${it.cr ? 'cr' : ''}" data-act="editBooking" data-id="${it.b.id}"
          style="top:${24 + it.lane * 19}px;left:calc(${it.col} * 100% / 7 + 2px);width:calc(${it.span} * 100% / 7 - 4px);background:${bookingColor(it.b)}" title="${esc(label)}">${esc(label)}</div>`;
      }).join('')}</div>`;
    }
    html += `</div>`;

    // Légende vacances
    const mFrom = L.monthStart(y, m), mTo = L.nextMonthStart(y, m);
    const per = H.periods(mFrom, mTo);
    html += `<div class="legend">
      <div class="chips">${['A', 'B', 'C'].map(z => `<button class="chip ${ui.zones[z] ? 'on' : ''}" data-act="toggleZone" data-z="${z}"><span class="zbadge z${z}">${z}</span>Vacances zone ${z}</button>`).join('')}</div>
      ${per.length ? per.map(p => `<div class="row">${p.zs.map(z => `<span class="zbadge z${z}">${z}</span>`).join('')}<span><b>${esc(p.n)}</b> · ${fshort(p.s)} → ${fshort(L.addDays(p.e, -1))}</span></div>`).join('') : '<div class="muted small">Pas de vacances scolaires ce mois-ci.</div>'}
      <div class="muted small">Couleur des jetons : ${S.settings.colorMode === 'zone' ? 'selon la zone de l’appartement' : 'selon l’appartement'} (modifiable dans Réglages). Appuyez sur un jour pour ajouter une location.</div>
    </div>`;

    // Résumé du mois
    let nights = 0, rev = 0;
    bks.filter(L.isRevenue).forEach(b => { nights += L.nightsInRange(b, mFrom, mTo); rev += L.shareInRange(b, num(b.gross), mFrom, mTo); });
    const nA = ui.aptFilter === 'all' ? A.length : 1;
    html += `<div class="kpis" style="margin-top:12px">
      <div class="kpi"><small>Nuits louées</small><b>${nights}</b></div>
      <div class="kpi"><small>Occupation</small><b>${pct(nights / (dim * nA))}</b></div>
      <div class="kpi"><small>Revenus du mois</small><b>${fmt(rev)}</b></div>
      <div class="kpi"><small>Prix moyen / nuit</small><b>${nights ? fmt(rev / nights) : '–'}</b></div></div>
    <button class="fab" data-act="newBooking" aria-label="Ajouter une location">+</button>`;
    return html;
  }

  /* ---------- Biens ---------- */
  function rApts() {
    const A = apts();
    let html = `<div class="row sp"><h2>Mes appartements</h2><button class="btn primary sm" data-act="newApt">+ Ajouter</button></div>`;
    if (!A.length) return html + noApts();
    A.forEach(a => {
      const p = L.profit(S, a);
      html += `<div class="card" data-act="aptDetail" data-id="${a.id}" style="cursor:pointer;border-left:6px solid ${a.color}">
        <div class="row sp"><div class="bold">${esc(a.name)} ${a.zone ? `<span class="zbadge z${a.zone}">${a.zone}</span>` : ''}</div><span class="muted small">${esc(a.city || '')}</span></div>
        <div class="kpis" style="margin-top:8px">
          <div class="kpi"><small>Investi</small><b>${fmt(p.invest)}</b></div>
          <div class="kpi"><small>Revenus 12 mois</small><b>${fmt(p.rev12)}</b></div>
          <div class="kpi"><small>Rendement brut</small><b>${pct(p.grossYield)}</b></div>
          <div class="kpi"><small>Cash-flow cumulé</small><b class="${cls(p.cum)}">${fmt(p.cum)}</b></div>
        </div></div>`;
    });
    return html;
  }

  function aptDetail(id) {
    const a = aptById(id); if (!a) return;
    const p = a.purchase || {}, pr = L.profit(S, a);
    const exps = L.expensesFor(S, a.id).sort((x, y) => y.date.localeCompare(x.date));
    const byCat = {};
    exps.forEach(e => { byCat[e.cat] = (byCat[e.cat] || 0) + e.amt; });
    const works = exps.filter(e => e.cat === 'travaux' || e.cat === 'mobilier');
    const bks = L.alive(S.bookings).filter(b => b.aptId === a.id).sort((x, y) => y.start.localeCompare(x.start));
    const mens = L.loanMonthlyPayment(a);
    const body = `
      <div class="muted">${esc(a.address || '')} ${a.zone ? `· <span class="zbadge z${a.zone}">Zone ${a.zone}</span>` : ''} ${a.classe ? '· <span class="tag">Classé</span>' : '· <span class="tag warn">Non classé</span>'}</div>
      <div class="kpis" style="margin-top:10px">
        <div class="kpi"><small>Investissement total</small><b>${fmt(pr.invest)}</b></div>
        <div class="kpi"><small>Revenus (depuis le début)</small><b>${fmt(pr.revTotal)}</b></div>
        <div class="kpi"><small>Dépenses (hors travaux)</small><b>${fmt(pr.chargesTotal)}</b></div>
        <div class="kpi"><small>Cash-flow cumulé</small><b class="${cls(pr.cum)}">${fmt(pr.cum)}</b></div>
        <div class="kpi"><small>Rendement brut</small><b>${pct(pr.grossYield)}</b></div>
        <div class="kpi"><small>Rendement net</small><b>${pct(pr.netYield)}</b></div>
        <div class="kpi"><small>Occupation 12 mois</small><b>${pct(pr.occ12)}</b></div>
        <div class="kpi"><small>Retour sur invest.</small><b>${pr.payback != null ? pr.payback.toFixed(1).replace('.', ',') + ' ans' : '–'}</b></div>
      </div>
      <h3>Achat</h3>
      <table class="t"><tr><td>Date d'achat</td><td class="r">${fdate(p.date) || '–'}</td></tr>
      <tr><td>Prix d'achat</td><td class="r">${fmt(num(p.price))}</td></tr>
      <tr><td>Frais de notaire</td><td class="r">${fmt(num(p.notary))}</td></tr>
      <tr><td>Frais d'agence</td><td class="r">${fmt(num(p.agency))}</td></tr>
      <tr><td>Mobilier initial</td><td class="r">${fmt(num(p.furniture))}</td></tr>
      ${num(p.loanAmount) ? `<tr><td>Prêt (${num(p.loanRate)} % · ${num(p.loanYears)} ans)</td><td class="r">${fmt(num(p.loanAmount))}</td></tr><tr><td>Mensualité (hors assurance)</td><td class="r">${fmt2(mens)}</td></tr>` : ''}</table>
      <h3>Rénovation & équipement · ${fmt(works.reduce((s, e) => s + e.amt, 0))}</h3>
      ${works.length ? `<table class="t">${works.slice(0, 12).map(e => `<tr data-act="editExpense" data-id="${e.id}" style="cursor:pointer"><td>${fshort(e.date)}</td><td>${esc(e.label)}</td><td class="r">${fmt(e.amt)}</td></tr>`).join('')}</table>` : '<div class="muted small">Aucune dépense de travaux.</div>'}
      <h3>Dépenses par catégorie</h3>
      <table class="t">${Object.keys(byCat).map(k => `<tr><td>${esc(L.CATS[k] ? L.CATS[k].label : k)}</td><td class="r">${fmt(byCat[k])}</td></tr>`).join('') || '<tr><td class="muted">Aucune dépense</td></tr>'}</table>
      <h3>Locations (${bks.length})</h3>
      ${bks.slice(0, 10).map(b => `<div class="list-item" data-act="editBooking" data-id="${b.id}"><i class="dot" style="background:${bookingColor(b)}"></i><div class="grow"><div>${fshort(b.start)} → ${fshort(b.end)} · ${L.nights(b)} nuits</div><div class="muted small">${esc(b.guest || '')} ${esc(b.platform || '')}</div></div><b>${b.status === 'blocked' ? '–' : fmt(num(b.gross))}</b></div>`).join('') || '<div class="muted small">Aucune location.</div>'}
      <div class="row wrap" style="margin-top:14px">
        <button class="btn" data-act="newBookingFor" data-id="${a.id}">+ Location</button>
        <button class="btn" data-act="newExpenseFor" data-id="${a.id}">+ Dépense</button>
        <button class="btn" data-act="editApt" data-id="${a.id}">Modifier</button>
        <button class="btn danger" data-act="delApt" data-id="${a.id}">Supprimer</button>
      </div>`;
    openModal(esc(a.name), body);
  }

  function aptForm(a) {
    a = a || {}; const p = a.purchase || {};
    const color = a.color || PALETTE[apts().length % PALETTE.length];
    const body = `<form data-form="apt" data-id="${a.id || ''}">
      <fieldset><legend>Appartement</legend>
        <label class="f">Nom<input name="name" required value="${esc(a.name)}" placeholder="Studio Vieux-Port"></label>
        <label class="f">Adresse<input name="address" value="${esc(a.address)}"></label>
        <div class="grid3">
          <label class="f">Ville<input name="city" value="${esc(a.city)}"></label>
          <label class="f">Zone scolaire<select name="zone">${['A', 'B', 'C'].map(z => `<option ${a.zone === z ? 'selected' : ''}>${z}</option>`).join('')}</select></label>
          <label class="f">Couleur<input type="color" name="color" value="${color}" style="padding:2px;height:42px"></label>
        </div>
        <label class="f">Meublé de tourisme classé (étoiles) ?<select name="classe"><option value="0" ${!a.classe ? 'selected' : ''}>Non classé</option><option value="1" ${a.classe ? 'selected' : ''}>Classé</option></select></label>
      </fieldset>
      <fieldset><legend>Achat</legend>
        <div class="grid2"><label class="f">Date d'achat<input type="date" name="pdate" value="${esc(p.date)}"></label>
        <label class="f">Prix d'achat (€)<input name="price" inputmode="decimal" value="${esc(p.price)}"></label>
        <label class="f">Frais de notaire (€)<input name="notary" inputmode="decimal" value="${esc(p.notary)}"></label>
        <label class="f">Frais d'agence (€)<input name="agency" inputmode="decimal" value="${esc(p.agency)}"></label>
        <label class="f">Mobilier initial (€)<input name="furniture" inputmode="decimal" value="${esc(p.furniture)}"></label>
        <label class="f">Part du bâti (%) <input name="buildingPct" inputmode="decimal" value="${p.buildingPct === undefined ? 85 : esc(p.buildingPct)}"></label></div>
      </fieldset>
      <fieldset><legend>Prêt (optionnel)</legend>
        <div class="grid2"><label class="f">Capital emprunté (€)<input name="loanAmount" inputmode="decimal" value="${esc(p.loanAmount)}"></label>
        <label class="f">Taux (%)<input name="loanRate" inputmode="decimal" value="${esc(p.loanRate)}"></label>
        <label class="f">Durée (ans)<input name="loanYears" inputmode="decimal" value="${esc(p.loanYears)}"></label>
        <label class="f">Mensualité imposée (€, sinon calculée)<input name="loanMonthly" inputmode="decimal" value="${esc(p.loanMonthly)}"></label></div>
        <label class="f">Début du prêt (par défaut : date d'achat)<input type="date" name="loanStart" value="${esc(p.loanStart)}"></label>
      </fieldset>
      <button class="btn primary" style="width:100%">Enregistrer</button></form>`;
    openModal(a.id ? 'Modifier l’appartement' : 'Nouvel appartement', body);
  }

  /* ---------- Réservations ---------- */
  function bookingForm(b, prefill) {
    if (!apts().length) { toast('Ajoutez d’abord un appartement'); return aptForm(); }
    b = Object.assign({}, prefill || {}, b || {});
    const A = apts();
    const body = `<form data-form="booking" data-id="${b.id || ''}">
      <label class="f">Appartement<select name="aptId">${A.map(a => `<option value="${a.id}" ${b.aptId === a.id || (!b.aptId && ui.aptFilter === a.id) ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <div class="grid2">
        <label class="f">Arrivée<input type="date" name="start" required value="${esc(b.start)}"></label>
        <label class="f">Départ<input type="date" name="end" required value="${esc(b.end)}"></label>
      </div>
      <div id="nightsInfo" class="muted small" style="margin:-4px 0 10px"></div>
      <label class="f">Statut<select name="status">${Object.keys(STATUS).map(k => `<option value="${k}" ${(b.status || 'confirmed') === k ? 'selected' : ''}>${STATUS[k]}</option>`).join('')}</select></label>
      <div class="grid2">
        <label class="f">Voyageur<input name="guest" value="${esc(b.guest)}"></label>
        <label class="f">Plateforme<select name="platform">${PLATFORMS.map(p => `<option ${b.platform === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
        <label class="f">Montant encaissé brut (€)<input name="gross" inputmode="decimal" value="${esc(b.gross)}"></label>
        <label class="f">Frais plateforme (€)<input name="fees" inputmode="decimal" value="${esc(b.fees)}"></label>
        <label class="f">Dont ménage (€)<input name="cleaning" inputmode="decimal" value="${esc(b.cleaning)}"></label>
        <label class="f">Taxe de séjour (€)<input name="taxeSejour" inputmode="decimal" value="${esc(b.taxeSejour)}"></label>
      </div>
      <label class="f">Notes<textarea name="notes">${esc(b.notes)}</textarea></label>
      <button class="btn primary" style="width:100%">Enregistrer</button>
      ${b.id ? `<div class="row wrap" style="margin-top:10px"><button type="button" class="btn" data-act="docFromBooking" data-id="${b.id}" data-type="facture">🧾 Facture</button><button type="button" class="btn" data-act="docFromBooking" data-id="${b.id}" data-type="devis">📝 Devis</button><button type="button" class="btn danger" data-act="delBooking" data-id="${b.id}">Supprimer</button></div>` : ''}
    </form>`;
    openModal(b.id ? 'Modifier la location' : 'Nouvelle location', body);
    updateNights();
  }
  function updateNights() {
    const f = $('form[data-form="booking"]'); if (!f) return;
    const s = f.elements.start.value, e = f.elements.end.value, el = $('#nightsInfo');
    if (!el) return;
    if (s && e && e > s) {
      const n = L.diffDays(s, e), g = num(f.elements.gross.value);
      el.textContent = n + ' nuit' + (n > 1 ? 's' : '') + (g ? ' · ' + fmt2(g / n) + ' / nuit' : '');
    } else el.textContent = s && e ? '⚠️ Le départ doit être après l’arrivée' : '';
  }

  /* ---------- Dépenses ---------- */
  function rExpenses() {
    const A = apts(); if (!A.length) return noApts();
    const yr = ui.year;
    let list = L.alive(S.expenses).filter(e => +e.date.slice(0, 4) === yr && (ui.expApt === 'all' || e.aptId === ui.expApt || (ui.expApt !== 'all' && !e.aptId)));
    list.sort((x, y) => y.date.localeCompare(x.date));
    const total = list.reduce((s, e) => s + num(e.amount), 0);
    const byCat = {};
    list.forEach(e => { byCat[e.cat] = (byCat[e.cat] || 0) + num(e.amount); });
    return `<div class="row sp"><h2>Dépenses</h2><button class="btn primary sm" data-act="newExpense">+ Ajouter</button></div>
    <div class="row sp" style="margin:6px 0"><button class="btn sm" data-act="yearPrev">‹</button><b>${yr}</b><button class="btn sm" data-act="yearNext">›</button></div>
    <div class="chips"><button class="chip ${ui.expApt === 'all' ? 'on' : ''}" data-act="expApt" data-id="all">Tous</button>
      ${A.map(a => `<button class="chip ${ui.expApt === a.id ? 'on' : ''}" data-act="expApt" data-id="${a.id}"><i class="dot" style="background:${a.color}"></i>${esc(a.name)}</button>`).join('')}</div>
    <div class="card"><div class="row sp"><span class="muted">Total ${yr}</span><b>${fmt(total)}</b></div>
      ${Object.keys(byCat).map(k => `<div class="row sp small"><span class="muted">${esc(L.CATS[k] ? L.CATS[k].label : k)}</span><span>${fmt(byCat[k])}</span></div>`).join('')}</div>
    <div class="card">${list.map(e => { const a = aptById(e.aptId); return `<div class="list-item" data-act="editExpense" data-id="${e.id}">
      <i class="dot" style="background:${a ? a.color : '#94a3b8'}"></i>
      <div class="grow"><div>${esc(e.label || (L.CATS[e.cat] || {}).label)}</div><div class="muted small">${fshort(e.date)} · ${esc((L.CATS[e.cat] || {}).label || '')} · ${a ? esc(a.name) : 'Tous les appartements'}</div></div><b>${fmt2(num(e.amount))}</b></div>`; }).join('') || '<div class="muted">Aucune dépense cette année.</div>'}</div>`;
  }
  function expenseForm(e, prefill) {
    e = Object.assign({ date: L.today(), cat: 'travaux' }, prefill || {}, e || {});
    const body = `<form data-form="expense" data-id="${e.id || ''}">
      <div class="grid2"><label class="f">Date<input type="date" name="date" required value="${esc(e.date)}"></label>
      <label class="f">Montant (€)<input name="amount" required inputmode="decimal" value="${esc(e.amount)}"></label></div>
      <label class="f">Appartement<select name="aptId"><option value="">Tous les appartements (réparti)</option>${apts().map(a => `<option value="${a.id}" ${e.aptId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label class="f">Catégorie<select name="cat">${Object.keys(L.CATS).map(k => `<option value="${k}" ${e.cat === k ? 'selected' : ''}>${esc(L.CATS[k].label)}</option>`).join('')}</select></label>
      <label class="f">Libellé<input name="label" value="${esc(e.label)}" placeholder="Peinture salon, cuisine, ménage…"></label>
      <label class="f">Fournisseur<input name="supplier" value="${esc(e.supplier)}"></label>
      <div class="muted small" style="margin-bottom:10px">Travaux et mobilier sont amortis (régime réel) ; les autres catégories sont déduites l'année même.</div>
      <button class="btn primary" style="width:100%">Enregistrer</button>
      ${e.id ? `<button type="button" class="btn danger" style="margin-top:10px" data-act="delExpense" data-id="${e.id}">Supprimer</button>` : ''}
    </form>`;
    openModal(e.id ? 'Modifier la dépense' : 'Nouvelle dépense', body);
  }

  /* ---------- Documents (devis / factures) ---------- */
  const docTotals = d => {
    const ht = (d.lines || []).reduce((s, l) => s + num(l.qty) * num(l.price), 0);
    const vat = ht * num(d.vat) / 100;
    return { ht, vat, ttc: ht + vat };
  };
  function rDocs() {
    const docs = L.alive(S.documents).filter(d => ui.docType === 'all' || d.type === ui.docType).sort((a, b) => b.date.localeCompare(a.date));
    return `<div class="row sp"><h2>Devis & factures</h2><div class="row"><button class="btn sm" data-act="newDoc" data-type="devis">+ Devis</button><button class="btn primary sm" data-act="newDoc" data-type="facture">+ Facture</button></div></div>
    <div class="chips">${[['all', 'Tous'], ['facture', 'Factures'], ['devis', 'Devis']].map(([k, l]) => `<button class="chip ${ui.docType === k ? 'on' : ''}" data-act="docFilter" data-id="${k}">${l}</button>`).join('')}</div>
    <div class="card">${docs.map(d => { const a = aptById(d.aptId); return `<div class="list-item" data-act="viewDoc" data-id="${d.id}">
      <div class="grow"><div class="bold">${esc(d.number)} <span class="tag ${d.status === 'payé' || d.status === 'accepté' ? 'ok' : ''}">${esc(d.status)}</span></div>
      <div class="muted small">${fdate(d.date)} · ${esc(d.client && d.client.name || '')} ${a ? '· ' + esc(a.name) : ''}</div></div><b>${fmt2(docTotals(d).ttc)}</b></div>`; }).join('') || '<div class="muted">Aucun document. Créez-en un ici ou depuis une location du planning.</div>'}</div>`;
  }
  function nextNumber(type, date) {
    const y = date.slice(0, 4), pre = (type === 'facture' ? 'F-' : 'D-') + y + '-';
    let max = 0;
    S.documents.forEach(d => { if (d.number && d.number.startsWith(pre)) max = Math.max(max, parseInt(d.number.slice(pre.length), 10) || 0); });
    return pre + String(max + 1).padStart(3, '0');
  }
  function lineRow(l) {
    l = l || {};
    return `<div class="ln"><input name="l_label" placeholder="Désignation" value="${esc(l.label)}"><input name="l_qty" inputmode="decimal" placeholder="Qté" value="${esc(l.qty)}"><input name="l_price" inputmode="decimal" placeholder="P.U. €" value="${esc(l.price)}"><button type="button" class="icon-btn" data-act="delLine">✕</button></div>`;
  }
  function docForm(d, prefill) {
    d = Object.assign({ type: 'facture', date: L.today(), status: 'brouillon', vat: 0, lines: [{ label: '', qty: 1, price: '' }], client: {} }, prefill || {}, d || {});
    const owner = S.settings.owner || {};
    const body = `<form data-form="doc" data-id="${d.id || ''}">
      <div class="grid2"><label class="f">Type<select name="type"><option value="facture" ${d.type === 'facture' ? 'selected' : ''}>Facture</option><option value="devis" ${d.type === 'devis' ? 'selected' : ''}>Devis</option></select></label>
      <label class="f">Date<input type="date" name="date" value="${esc(d.date)}" required></label></div>
      <label class="f">Appartement<select name="aptId"><option value="">–</option>${apts().map(a => `<option value="${a.id}" ${d.aptId === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <fieldset><legend>Client</legend>
        <label class="f">Nom<input name="cname" value="${esc(d.client.name)}" required></label>
        <label class="f">Adresse<input name="caddr" value="${esc(d.client.address)}"></label>
        <label class="f">E-mail<input name="cmail" type="email" value="${esc(d.client.email)}"></label></fieldset>
      <fieldset class="lines"><legend>Lignes</legend><div id="lines">${d.lines.map(lineRow).join('')}</div>
        <button type="button" class="btn sm" data-act="addLine" style="margin-bottom:8px">+ Ligne</button></fieldset>
      <div class="grid2"><label class="f">TVA (%) — 0 si non applicable<input name="vat" inputmode="decimal" value="${esc(d.vat)}"></label>
      <label class="f">Statut<select name="status">${['brouillon', 'envoyé', 'accepté', 'payé'].map(s => `<option ${d.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div>
      <label class="f">Mentions / conditions<textarea name="notes">${esc(d.notes != null ? d.notes : 'Paiement par virement. TVA non applicable, art. 293 B du CGI.')}</textarea></label>
      <div id="docTotal" class="bold right" style="margin-bottom:10px"></div>
      <button class="btn primary" style="width:100%">Enregistrer</button>
      ${!owner.name ? '<div class="note">Complétez vos coordonnées (nom, adresse, SIRET) dans Réglages pour qu’elles apparaissent sur les documents.</div>' : ''}
    </form>`;
    openModal(d.id ? 'Modifier ' + d.number : 'Nouveau document', body);
    updateDocTotal();
  }
  function readDocForm(f) {
    const fd = new FormData(f);
    const labels = fd.getAll('l_label'), qs = fd.getAll('l_qty'), ps = fd.getAll('l_price');
    const lines = labels.map((l, i) => ({ label: l, qty: num(qs[i]), price: num(ps[i]) })).filter(l => l.label || l.price);
    return { lines, vat: num(fd.get('vat')) };
  }
  function updateDocTotal() {
    const f = $('form[data-form="doc"]'), el = $('#docTotal'); if (!f || !el) return;
    const t = docTotals(readDocForm(f));
    el.textContent = `HT ${fmt2(t.ht)} · TVA ${fmt2(t.vat)} · Total ${fmt2(t.ttc)}`;
  }
  function docSheet(d) {
    const o = S.settings.owner || {}, a = aptById(d.aptId), t = docTotals(d);
    const isF = d.type === 'facture';
    return `<div class="sheet-doc" id="printArea">
      <div class="row sp" style="align-items:flex-start"><div><h2>${isF ? 'FACTURE' : 'DEVIS'}</h2><div>N° ${esc(d.number)}</div><div>Date : ${fdate(d.date)}</div></div>
      <div class="right"><b>${esc(o.name || 'Votre nom')}</b><br>${esc(o.address || '').replace(/\n/g, '<br>')}<br>${o.siret ? 'SIRET : ' + esc(o.siret) + '<br>' : ''}${esc(o.email || '')} ${esc(o.phone || '')}</div></div>
      <div style="margin:16px 0"><b>Client</b><br>${esc(d.client.name)}<br>${esc(d.client.address || '')}<br>${esc(d.client.email || '')}</div>
      ${a ? `<div>Logement : <b>${esc(a.name)}</b>${a.address ? ' — ' + esc(a.address) : ''}</div>` : ''}
      <table><thead><tr><th>Désignation</th><th class="r">Qté</th><th class="r">P.U.</th><th class="r">Total</th></tr></thead><tbody>
      ${d.lines.map(l => `<tr><td>${esc(l.label)}</td><td class="r">${num(l.qty)}</td><td class="r">${fmt2(num(l.price))}</td><td class="r">${fmt2(num(l.qty) * num(l.price))}</td></tr>`).join('')}
      </tbody></table>
      <div class="right">Total HT : ${fmt2(t.ht)}<br>TVA (${num(d.vat)} %) : ${fmt2(t.vat)}<br><b style="font-size:16px">Total TTC : ${fmt2(t.ttc)}</b></div>
      ${!isF ? '<p style="margin-top:20px">Bon pour accord, date et signature :</p><div style="height:50px"></div>' : ''}
      <p style="margin-top:16px;white-space:pre-line">${esc(d.notes || '')}</p>
      ${isF && o.iban ? `<p>IBAN : ${esc(o.iban)}</p>` : ''}</div>`;
  }
  function viewDoc(id) {
    const d = S.documents.find(x => x.id === id); if (!d) return;
    openModal(esc(d.number), `<div class="row wrap noprint" style="margin-bottom:10px">
      <button class="btn primary" data-act="printDoc">🖨️ Imprimer / PDF</button>
      <button class="btn" data-act="editDoc" data-id="${d.id}">Modifier</button>
      ${d.type === 'devis' ? `<button class="btn" data-act="devisToFacture" data-id="${d.id}">→ Facture</button>` : ''}
      ${d.status !== 'payé' ? `<button class="btn" data-act="markPaid" data-id="${d.id}">${d.type === 'devis' ? 'Marquer accepté' : 'Marquer payée'}</button>` : ''}
      <button class="btn danger" data-act="delDoc" data-id="${d.id}">Supprimer</button></div>${docSheet(d)}`);
  }
  function docFromBooking(bid, type) {
    const b = bookingById(bid); if (!b) return;
    const a = aptById(b.aptId), n = L.nights(b), g = num(b.gross), cl = num(b.cleaning);
    const lines = [{ label: `Séjour du ${fdate(b.start)} au ${fdate(b.end)} (${n} nuit${n > 1 ? 's' : ''}) — ${a ? a.name : ''}`, qty: n, price: n ? Math.round((g - cl) / n * 100) / 100 : 0 }];
    if (cl) lines.push({ label: 'Frais de ménage', qty: 1, price: cl });
    closeModal(true);
    docForm(null, { type, aptId: b.aptId, bookingId: b.id, client: { name: b.guest || '' }, lines });
  }

  /* ---------- Impôts ---------- */
  function rTax() {
    const A = apts(); if (!A.length) return noApts();
    const yr = ui.year, { rows, tot } = L.taxYear(S, yr);
    const st = S.settings;
    const best = tot.taxMicro <= tot.taxReel ? 'micro' : 'reel';
    const foncier = L.alive(S.expenses).filter(e => e.cat === 'foncier' && +e.date.slice(0, 4) === yr).reduce((s, e) => s + num(e.amount), 0);
    return `<div class="row sp"><h2>Impôts & taxes</h2><button class="btn sm" data-act="exportCsv">⬇️ CSV comptable</button></div>
    <div class="row sp" style="margin:6px 0"><button class="btn sm" data-act="yearPrev">‹</button><b>Revenus ${yr} (déclarés en ${yr + 1})</b><button class="btn sm" data-act="yearNext">›</button></div>
    <div class="note">Estimation indicative pour une location meublée non professionnelle (LMNP). Elle ne remplace pas l’avis d’un comptable ou du service des impôts.</div>
    <div class="card"><h3 style="margin-top:0">Par appartement</h3>
      <div style="overflow:auto"><table class="t"><tr><th>Bien</th><th class="r">Recettes</th><th class="r">Charges</th><th class="r">Intérêts</th><th class="r">Amort.</th><th class="r">Résultat réel</th><th class="r">Base micro</th></tr>
      ${rows.map(r => `<tr><td><i class="dot" style="background:${r.apt.color}"></i> ${esc(r.apt.name)}</td><td class="r">${fmt(r.recettes)}</td><td class="r">${fmt(r.charges)}</td><td class="r">${fmt(r.interest)}</td><td class="r">${fmt(r.amortDed)}</td><td class="r ${cls(r.resultReel)}">${fmt(r.resultReel)}</td><td class="r">${fmt(r.baseMicro)}</td></tr>`).join('')}
      <tr class="tot"><td>Total</td><td class="r">${fmt(tot.recettes)}</td><td class="r">${fmt(tot.charges)}</td><td class="r">${fmt(tot.interest)}</td><td class="r">${fmt(tot.amortDed)}</td><td class="r ${cls(tot.resultReel)}">${fmt(tot.resultReel)}</td><td class="r">${fmt(tot.baseMicro)}</td></tr></table></div></div>
    <div class="card"><h3 style="margin-top:0">Micro-BIC ou régime réel ?</h3>
      <div class="kpis"><div class="kpi"><small>Impôt estimé · micro-BIC</small><b>${fmt(tot.taxMicro)}</b></div><div class="kpi"><small>Impôt estimé · réel</small><b>${fmt(tot.taxReel)}</b></div></div>
      <p class="small muted">Taux appliqué : TMI ${num(st.tmi)} % + prélèvements sociaux ${num(st.ps)} % (modifiables dans Réglages). ${tot.resultReel < 0 ? 'Le déficit du réel est reportable 10 ans sur vos revenus de location meublée.' : ''}</p>
      <div class="note ${tot.recettes ? 'ok' : ''}">${tot.recettes ? `Sur ces chiffres, le régime <b>${best === 'micro' ? 'micro-BIC' : 'réel'}</b> semble le plus avantageux (écart ≈ ${fmt(Math.abs(tot.taxMicro - tot.taxReel))}).` : 'Aucune recette enregistrée cette année.'}</div>
      ${!tot.microEligible ? `<div class="note">⚠️ Plafonds micro-BIC dépassés (non classés ${fmt(tot.recNon)} / ${fmt(tot.th.nonClasse)} ; classés ${fmt(tot.recClasse)} / ${fmt(tot.th.classe)}) : le régime réel s’impose.</div>` : `<div class="small muted">Plafonds micro-BIC ${yr} : ${fmt(tot.th.nonClasse)} (non classé, abattement 30 %) · ${fmt(tot.th.classe)} (classé, abattement 50 %). Recettes : non classé ${fmt(tot.recNon)}, classé ${fmt(tot.recClasse)}.</div>`}
      ${tot.amortReport > 0 ? `<div class="small muted">Amortissements non déductibles cette année (reportables) : ${fmt(tot.amortReport)}.</div>` : ''}</div>
    <div class="card"><h3 style="margin-top:0">À préparer / à payer</h3>
      <table class="t">
        <tr><td>Taxe de séjour collectée</td><td class="r">${fmt(tot.taxeSejour)}</td></tr>
        <tr><td>Taxe foncière payée ${yr}</td><td class="r">${fmt(foncier)}</td></tr>
        <tr><td>Frais de plateforme (info)</td><td class="r">${fmt(tot.fees)}</td></tr>
        <tr><td>Nuits louées</td><td class="r">${tot.nights}</td></tr></table>
      <ul class="small" style="padding-left:18px;margin:10px 0 0">
        <li><b>Déclaration de revenus</b> : printemps ${yr + 1} (déclaration 2042-C-PRO ; au réel, liasse 2031 via impots.gouv.fr).</li>
        <li><b>Taxe de séjour</b> : à reverser à la commune selon sa périodicité (souvent trimestrielle) si la plateforme ne la collecte pas.</li>
        <li><b>CFE</b> (cotisation foncière des entreprises) : avis à payer avant le 15 décembre ; déclaration initiale 1447-C la 1re année.</li>
        <li><b>Taxe foncière</b> : automne. <b>Prélèvements sociaux</b> : inclus dans l’avis d’impôt de ${yr + 1}.</li>
        <li><b>Numéro d’enregistrement</b> de la location et limite de 120 nuits/an (résidence principale) selon votre commune.</li>
        <li>Conservez factures de travaux, mobilier et relevés Airbnb : indispensables au régime réel.</li></ul></div>`;
  }
  function exportCsv() {
    const yr = ui.year, rows = [['Type', 'Date', 'Appartement', 'Libellé', 'Catégorie', 'Montant', 'Frais plateforme', 'Taxe de séjour']];
    L.alive(S.bookings).filter(b => +b.start.slice(0, 4) === yr && L.isRevenue(b)).forEach(b => {
      const a = aptById(b.aptId); rows.push(['Recette', b.start, a ? a.name : '', `Séjour ${b.start} → ${b.end} ${b.guest || ''}`, b.platform || '', num(b.gross), num(b.fees), num(b.taxeSejour)]);
    });
    L.alive(S.expenses).filter(e => +e.date.slice(0, 4) === yr).forEach(e => {
      const a = aptById(e.aptId); rows.push(['Dépense', e.date, a ? a.name : 'Tous', e.label || '', (L.CATS[e.cat] || {}).label || e.cat, -num(e.amount), '', '']);
    });
    download(`comptabilite-${yr}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
  }

  /* ---------- Stats ---------- */
  function rStats() {
    const A = apts(); if (!A.length) return noApts();
    const rowsK = A.map(a => ({ a, p: L.profit(S, a) }));
    return `<div class="row sp"><h2>Rentabilité</h2></div>
    <div class="row sp" style="margin:6px 0"><button class="btn sm" data-act="yearPrev">‹</button><b>${ui.year}</b><button class="btn sm" data-act="yearNext">›</button></div>
    <div class="card"><h3 style="margin-top:0">Revenus mensuels ${ui.year}</h3><div class="chartbox"><canvas id="c1"></canvas></div></div>
    <div class="card"><h3 style="margin-top:0">Taux d'occupation ${ui.year}</h3><div class="chartbox"><canvas id="c2"></canvas></div></div>
    <div class="card"><h3 style="margin-top:0">Revenus vs dépenses ${ui.year}</h3><div class="chartbox"><canvas id="c3"></canvas></div></div>
    <div class="card"><h3 style="margin-top:0">Cash-flow cumulé (depuis l'achat)</h3><div class="chartbox"><canvas id="c4"></canvas></div></div>
    <div class="card"><h3 style="margin-top:0">Indicateurs (12 derniers mois)</h3><div style="overflow:auto"><table class="t">
      <tr><th>Bien</th><th class="r">Investi</th><th class="r">Revenus</th><th class="r">Brut</th><th class="r">Net</th><th class="r">Retour</th></tr>
      ${rowsK.map(({ a, p }) => `<tr><td><i class="dot" style="background:${a.color}"></i> ${esc(a.name)}</td><td class="r">${fmt(p.invest)}</td><td class="r">${fmt(p.rev12)}</td><td class="r">${pct(p.grossYield)}</td><td class="r">${pct(p.netYield)}</td><td class="r">${p.payback != null ? p.payback.toFixed(1).replace('.', ',') + ' a' : '–'}</td></tr>`).join('')}</table></div>
      <p class="small muted">Rendement brut = revenus 12 mois / investissement (achat + frais + mobilier + travaux). Net = après frais de plateforme et charges (hors prêt). Retour = années restantes pour récupérer la mise au rythme actuel.</p></div>`;
  }
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function drawCharts() {
    if (!window.Chart) return;
    const A = apts(), yr = ui.year, ink = cssVar('--muted'), grid = cssVar('--line');
    Chart.defaults.color = ink; Chart.defaults.borderColor = grid; Chart.defaults.font.family = 'system-ui,sans-serif';
    const months = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
    const mk = (id, cfg) => { const el = document.getElementById(id); if (el) charts.push(new Chart(el, cfg)); };
    const revM = a => months.map((_, m) => {
      let r = 0; const f = L.monthStart(yr, m), t = L.nextMonthStart(yr, m);
      L.alive(S.bookings).forEach(b => { if (b.aptId === a.id && L.isRevenue(b)) r += L.shareInRange(b, num(b.gross), f, t); });
      return Math.round(r);
    });
    const occM = a => months.map((_, m) => {
      let n = 0; const f = L.monthStart(yr, m), t = L.nextMonthStart(yr, m);
      L.alive(S.bookings).forEach(b => { if (b.aptId === a.id && L.isRevenue(b)) n += L.nightsInRange(b, f, t); });
      return Math.round(n / L.diffDays(f, t) * 100);
    });
    const opt = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } } } };
    mk('c1', { type: 'bar', data: { labels: months, datasets: A.map(a => ({ label: a.name, data: revM(a), backgroundColor: a.color })) },
      options: Object.assign({}, opt, { scales: { x: { stacked: true }, y: { stacked: true, ticks: { callback: v => v + ' €' } } } }) });
    mk('c2', { type: 'line', data: { labels: months, datasets: A.map(a => ({ label: a.name, data: occM(a), borderColor: a.color, backgroundColor: a.color, tension: .3 })) },
      options: Object.assign({}, opt, { scales: { y: { min: 0, max: 100, ticks: { callback: v => v + ' %' } } } }) });
    const T = L.taxYear(S, yr).rows;
    const spend = A.map(a => { const r = T.find(x => x.apt.id === a.id); let cap = 0; L.expensesFor(S, a.id).forEach(e => { if (+e.date.slice(0, 4) === yr && L.CATS[e.cat] && L.CATS[e.cat].capital) cap += e.amt; }); return Math.round((r ? r.charges : 0) + cap); });
    mk('c3', { type: 'bar', data: { labels: A.map(a => a.name), datasets: [
      { label: 'Revenus', data: A.map(a => Math.round(T.find(x => x.apt.id === a.id)?.recettes || 0)), backgroundColor: '#0f766e' },
      { label: 'Dépenses (dont travaux)', data: spend, backgroundColor: '#dc2626' }] },
      options: Object.assign({}, opt, { scales: { y: { ticks: { callback: v => v + ' €' } } } }) });
    const profits = A.map(a => ({ a, s: L.profit(S, a).series }));
    const labels = Array.from(new Set(profits.flatMap(x => x.s.labels))).sort();
    mk('c4', { type: 'line', data: { labels, datasets: profits.map(({ a, s }) => ({ label: a.name, borderColor: a.color, backgroundColor: a.color, pointRadius: 0, tension: .2,
      data: labels.map(l => { const i = s.labels.indexOf(l); return i >= 0 ? s.values[i] : null; }) })) },
      options: Object.assign({}, opt, { spanGaps: true, scales: { y: { ticks: { callback: v => v + ' €' } } } }) });
  }

  /* ---------- Réglages ---------- */
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (ui.tab === 'settings') render(); });
  const syncLabels = { off: '☁️ Local', signedout: '☁️ Non connecté', syncing: '🔄 Synchro…', ok: '☁️ Synchronisé', offline: '☁️ Hors ligne', error: '⚠️ Erreur synchro' };
  function rSettings() {
    const o = S.settings.owner || {}, st = S.settings;
    const sy = window.Sync || {}, last = H.lastRefresh();
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    return `<h2>Réglages</h2>
    ${standalone ? '' : `<div class="card"><h3 style="margin-top:0">📲 Installer sur le téléphone</h3>
      ${deferredInstall ? '<button class="btn primary" data-act="install">Installer l’application</button>' :
        isIOS ? '<p class="small">Sur iPhone : ouvrez cette page dans <b>Safari</b>, touchez <b>Partager</b> puis <b>Sur l’écran d’accueil</b>.</p>' :
          '<p class="small">Sur Android (Chrome) : menu <b>⋮</b> puis <b>Installer l’application</b> / <b>Ajouter à l’écran d’accueil</b>.</p>'}</div>`}
    <div class="card"><h3 style="margin-top:0">☁️ Synchronisation entre téléphones</h3>
      <div class="small">État : <b>${esc(syncLabels[sy.status] || sy.status)}</b>${sy.msg ? ' — ' + esc(sy.msg) : ''}${sy.user ? '<br>Compte : ' + esc(sy.user.email) : ''}</div>
      ${!sy.configured || !sy.configured() ? `<p class="small muted">Collez la configuration de votre projet Firebase (voir le guide README, étape 3), puis créez un compte. Utilisez le même compte sur l’autre téléphone.</p>
        <form data-form="fbconfig"><label class="f">Configuration Firebase<textarea name="cfg" placeholder='{ "apiKey": "...", "authDomain": "...", "projectId": "...", ... }'></textarea></label><button class="btn primary">Enregistrer</button></form>` :
        sy.user ? `<div class="row wrap" style="margin-top:8px"><button class="btn" data-act="syncNow">Synchroniser maintenant</button><button class="btn danger" data-act="signOut">Se déconnecter</button></div>` :
          `<form data-form="auth" style="margin-top:8px"><label class="f">E-mail<input type="email" name="email" autocomplete="email" required></label>
          <label class="f">Mot de passe<input type="password" name="pw" autocomplete="current-password" required minlength="6"></label>
          <div class="row wrap"><button class="btn primary" name="mode" value="in">Se connecter</button><button class="btn" name="mode" value="up">Créer le compte</button></div></form>
          <div class="row" style="margin-top:8px"><button class="btn sm" data-act="resetFb">Changer la configuration Firebase</button></div>`}
    </div>
    <div class="card"><h3 style="margin-top:0">Mes coordonnées (devis & factures)</h3><form data-form="owner">
      <label class="f">Nom / raison sociale<input name="name" value="${esc(o.name)}"></label>
      <label class="f">Adresse<textarea name="address">${esc(o.address)}</textarea></label>
      <div class="grid2"><label class="f">SIRET<input name="siret" value="${esc(o.siret)}"></label><label class="f">Téléphone<input name="phone" value="${esc(o.phone)}"></label></div>
      <label class="f">E-mail<input name="email" value="${esc(o.email)}"></label><label class="f">IBAN<input name="iban" value="${esc(o.iban)}"></label>
      <h3>Planning & fiscalité</h3>
      <label class="f">Couleur des jetons<select name="colorMode"><option value="apt" ${st.colorMode !== 'zone' ? 'selected' : ''}>Une couleur par appartement</option><option value="zone" ${st.colorMode === 'zone' ? 'selected' : ''}>Couleur de la zone scolaire (A / B / C)</option></select></label>
      <div class="grid2"><label class="f">Tranche marginale (TMI, %)<select name="tmi">${[0, 11, 30, 41, 45].map(v => `<option ${num(st.tmi) === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="f">Prélèvements sociaux (%)<input name="ps" inputmode="decimal" value="${esc(st.ps)}"></label></div>
      <button class="btn primary">Enregistrer</button></form></div>
    <div class="card"><h3 style="margin-top:0">🎓 Vacances scolaires</h3><p class="small muted">Calendrier A/B/C embarqué${last ? ', mis à jour depuis l’Éducation nationale le ' + new Date(last).toLocaleDateString('fr-FR') : ''}.</p>
      <button class="btn" data-act="refreshHolidays">Mettre à jour (en ligne)</button></div>
    <div class="card"><h3 style="margin-top:0">💾 Sauvegarde</h3><div class="row wrap">
      <button class="btn" data-act="exportJson">Exporter (JSON)</button>
      <label class="btn" style="cursor:pointer">Importer<input type="file" accept="application/json" id="importFile" hidden></label>
      <button class="btn danger" data-act="wipe">Tout effacer</button></div>
      <p class="small muted">Vos données restent sur le téléphone (et sur votre compte Firebase privé si la synchro est activée).</p></div>`;
  }

  /* ---------- Modales ---------- */
  function openModal(title, body) {
    modalOpen = true;
    $('#modalRoot').innerHTML = `<div class="ov" data-act="ovClick"><div class="sheet" role="dialog" aria-modal="true"><div class="sheet-h"><h2>${title}</h2><button class="icon-btn" data-act="closeModal" aria-label="Fermer">✕</button></div><div class="sheet-b">${body}</div></div></div>`;
  }
  function closeModal(silent) {
    $('#modalRoot').innerHTML = ''; modalOpen = false;
    if (!silent) { pendingRender = false; render(); } else pendingRender = false;
  }
  const modalDone = () => { $('#modalRoot').innerHTML = ''; modalOpen = false; pendingRender = false; rerenderKeepScroll(); };

  /* ---------- Actions ---------- */
  const A = {
    tab: d => { ui.tab = d.tab; render(); },
    prevMonth: () => { ui.month.m--; if (ui.month.m < 0) { ui.month.m = 11; ui.month.y--; } render(); },
    nextMonth: () => { ui.month.m++; if (ui.month.m > 11) { ui.month.m = 0; ui.month.y++; } render(); },
    todayMonth: () => { const n = new Date(); ui.month = { y: n.getFullYear(), m: n.getMonth() }; render(); },
    aptFilter: d => { ui.aptFilter = d.id; render(); },
    toggleZone: d => { ui.zones[d.z] = !ui.zones[d.z]; render(); },
    dayClick: d => bookingForm(null, { start: d.date, end: L.addDays(d.date, 1) }),
    newBooking: () => { const t = L.today(); bookingForm(null, { start: t, end: L.addDays(t, 1) }); },
    newBookingFor: d => { closeModal(true); const t = L.today(); bookingForm(null, { aptId: d.id, start: t, end: L.addDays(t, 1) }); },
    editBooking: d => { const b = bookingById(d.id); if (b) { if (modalOpen) closeModal(true); bookingForm(b); } },
    delBooking: d => { if (confirm('Supprimer cette location ?')) { remove('bookings', d.id); modalDone(); } },
    newApt: () => { closeModal(true); aptForm(); },
    editApt: d => { closeModal(true); aptForm(aptById(d.id)); },
    aptDetail: d => aptDetail(d.id),
    delApt: d => { if (confirm('Supprimer cet appartement (ses locations et dépenses restent dans les archives mais n’apparaîtront plus) ?')) { remove('apartments', d.id); modalDone(); } },
    newExpense: () => expenseForm(),
    newExpenseFor: d => { closeModal(true); expenseForm(null, { aptId: d.id }); },
    editExpense: d => { const e = S.expenses.find(x => x.id === d.id); if (e) { if (modalOpen) closeModal(true); expenseForm(e); } },
    delExpense: d => { if (confirm('Supprimer cette dépense ?')) { remove('expenses', d.id); modalDone(); } },
    expApt: d => { ui.expApt = d.id; render(); },
    yearPrev: () => { ui.year--; render(); }, yearNext: () => { ui.year++; render(); },
    docFilter: d => { ui.docType = d.id; render(); },
    newDoc: d => docForm(null, { type: d.type }),
    viewDoc: d => viewDoc(d.id),
    editDoc: d => { closeModal(true); docForm(S.documents.find(x => x.id === d.id)); },
    delDoc: d => { if (confirm('Supprimer ce document ?')) { remove('documents', d.id); modalDone(); } },
    docFromBooking: d => docFromBooking(d.id, d.type),
    devisToFacture: d => {
      const q = S.documents.find(x => x.id === d.id); if (!q) return;
      closeModal(true);
      docForm(null, { type: 'facture', aptId: q.aptId, bookingId: q.bookingId, client: q.client, lines: q.lines, vat: q.vat, notes: q.notes });
    },
    markPaid: d => { const q = S.documents.find(x => x.id === d.id); if (q) { q.status = q.type === 'devis' ? 'accepté' : 'payé'; upsert('documents', q); closeModal(true); viewDoc(q.id); rerenderBg(); } },
    printDoc: () => window.print(),
    addLine: () => { $('#lines').insertAdjacentHTML('beforeend', lineRow({ qty: 1 })); },
    delLine: (d, el) => { el.closest('.ln').remove(); updateDocTotal(); },
    closeModal: () => closeModal(),
    ovClick: (d, el, ev) => { if (ev.target === el) closeModal(); },
    exportCsv,
    exportJson: () => download('gestion-locative-sauvegarde.json', JSON.stringify(S, null, 2), 'application/json'),
    wipe: () => { if (confirm('Effacer TOUTES les données de cet appareil ?') && confirm('Vraiment tout effacer ?')) { S = blank(); S.settings.updatedAt = Date.now(); save(); render(); } },
    install: async () => { if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; render(); } },
    refreshHolidays: async () => { try { const n = await H.refresh(); toast('Vacances mises à jour (' + n + ' périodes)'); render(); } catch (e) { toast('Mise à jour impossible (hors ligne ?)'); } },
    syncNow: () => { Sync.schedulePush(); toast('Synchronisation lancée'); },
    signOut: async () => { await Sync.signOut(); render(); },
    resetFb: () => { if (confirm('Supprimer la configuration Firebase de cet appareil ?')) { Sync.setConfig(null); location.reload(); } }
  };
  function rerenderBg() { render(); }

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act]'); if (!t) return;
    const fn = A[t.dataset.act]; if (fn) fn(t.dataset, t, e);
  });
  document.addEventListener('input', e => {
    const f = e.target.closest('form'); if (!f) return;
    if (f.dataset.form === 'booking') updateNights();
    if (f.dataset.form === 'doc') updateDocTotal();
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'importFile') {
      const file = e.target.files[0]; if (!file) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const imp = JSON.parse(r.result);
          if (!imp.apartments) throw new Error('format');
          if (confirm('Fusionner avec les données existantes ? (Annuler = remplacer)')) S = L.merge(S, Object.assign(blank(), imp));
          else S = Object.assign(blank(), imp);
          save(); toast('Import réussi'); render();
        } catch (err) { toast('Fichier invalide'); }
      };
      r.readAsText(file);
    }
  });

  const num0 = v => (v === '' || v == null ? '' : num(v));
  const forms = {
    apt(fd, f) {
      const old = aptById(f.dataset.id) || { id: uid() };
      const a = Object.assign({}, old, {
        name: fd.get('name').trim(), address: fd.get('address'), city: fd.get('city'), zone: fd.get('zone'), color: fd.get('color'),
        classe: fd.get('classe') === '1',
        purchase: {
          date: fd.get('pdate'), price: num0(fd.get('price')), notary: num0(fd.get('notary')), agency: num0(fd.get('agency')),
          furniture: num0(fd.get('furniture')), buildingPct: num0(fd.get('buildingPct')), loanAmount: num0(fd.get('loanAmount')),
          loanRate: num0(fd.get('loanRate')), loanYears: num0(fd.get('loanYears')), loanMonthly: num0(fd.get('loanMonthly')), loanStart: fd.get('loanStart')
        }
      });
      upsert('apartments', a); toast('Appartement enregistré'); modalDone();
    },
    booking(fd, f) {
      const start = fd.get('start'), end = fd.get('end');
      if (!(end > start)) { toast('Le départ doit être après l’arrivée'); return; }
      const id = f.dataset.id || uid(), aptId = fd.get('aptId'), status = fd.get('status');
      const clash = L.alive(S.bookings).find(b => b.id !== id && b.aptId === aptId && b.status !== 'option' && status !== 'option' && b.start < end && b.end > start);
      if (clash && !confirm(`Chevauchement avec une autre réservation (${fshort(clash.start)} → ${fshort(clash.end)}). Enregistrer quand même ?`)) return;
      const old = bookingById(id) || {};
      upsert('bookings', Object.assign({}, old, {
        id, aptId, start, end, status, guest: fd.get('guest'), platform: fd.get('platform'),
        gross: num(fd.get('gross')), fees: num(fd.get('fees')), cleaning: num(fd.get('cleaning')), taxeSejour: num(fd.get('taxeSejour')), notes: fd.get('notes')
      }));
      ui.month = { y: +start.slice(0, 4), m: +start.slice(5, 7) - 1 };
      toast('Location enregistrée'); modalDone();
    },
    expense(fd, f) {
      const id = f.dataset.id || uid(), old = S.expenses.find(x => x.id === id) || {};
      upsert('expenses', Object.assign({}, old, { id, date: fd.get('date'), amount: num(fd.get('amount')), aptId: fd.get('aptId'), cat: fd.get('cat'), label: fd.get('label'), supplier: fd.get('supplier') }));
      ui.year = +fd.get('date').slice(0, 4);
      toast('Dépense enregistrée'); modalDone();
    },
    doc(fd, f) {
      const id = f.dataset.id || uid(), old = S.documents.find(x => x.id === id) || {};
      const { lines, vat } = readDocForm(f);
      if (!lines.length) { toast('Ajoutez au moins une ligne'); return; }
      const type = fd.get('type'), date = fd.get('date');
      const number = old.number && old.type === type && old.date.slice(0, 4) === date.slice(0, 4) ? old.number : nextNumber(type, date);
      upsert('documents', Object.assign({}, old, {
        id, type, date, number, aptId: fd.get('aptId'), bookingId: old.bookingId || '', status: fd.get('status'), vat, notes: fd.get('notes'), lines,
        client: { name: fd.get('cname'), address: fd.get('caddr'), email: fd.get('cmail') }
      }));
      toast('Document enregistré'); $('#modalRoot').innerHTML = ''; modalOpen = false; ui.tab = 'docs'; render(); viewDoc(id);
    },
    owner(fd) {
      S.settings = Object.assign({}, S.settings, {
        owner: { name: fd.get('name'), address: fd.get('address'), siret: fd.get('siret'), phone: fd.get('phone'), email: fd.get('email'), iban: fd.get('iban') },
        colorMode: fd.get('colorMode'), tmi: num(fd.get('tmi')), ps: num(fd.get('ps')), updatedAt: Date.now()
      });
      save(); toast('Réglages enregistrés'); render();
    },
    fbconfig(fd) {
      const cfg = Sync.parseConfig(fd.get('cfg'));
      if (!cfg) { toast('Configuration illisible : copiez tout le bloc firebaseConfig'); return; }
      Sync.setConfig(cfg); location.reload();
    },
    async auth(fd, f, ev) {
      const mode = ev && ev.submitter ? ev.submitter.value : 'in';
      try {
        if (mode === 'up') await Sync.signUp(fd.get('email'), fd.get('pw')); else await Sync.signIn(fd.get('email'), fd.get('pw'));
        toast('Connecté'); render();
      } catch (err) { toast(err.message); }
    }
  };
  document.addEventListener('submit', e => {
    const h = forms[e.target.dataset.form]; if (!h) return;
    e.preventDefault(); h(new FormData(e.target), e.target, e);
  });

  /* ---------- Démarrage ---------- */
  function setBadge(status) {
    const b = $('#syncBadge'); if (!b) return;
    b.className = 'badge ' + status; b.textContent = syncLabels[status] || status;
    if (ui.tab === 'settings' && !modalOpen) render();
  }
  async function start() {
    H.init();
    if (!S.settings || typeof S.settings !== 'object') S.settings = blank().settings;
    Sync.onStatus(setBadge);
    Sync.init({
      get: () => S,
      set: s => { S = Object.assign(blank(), s); persist(); render(); },
      merge: L.merge, sig: L.sig
    });
    render();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
    if (navigator.onLine && Date.now() - H.lastRefresh() > 7 * 864e5) H.refresh().then(() => { if (ui.tab === 'planning') render(); }).catch(() => { });
  }
  window.addEventListener('DOMContentLoaded', start);
})();
