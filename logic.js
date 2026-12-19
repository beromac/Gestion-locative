/* Logique métier pure (dates, rentabilité, fiscalité, fusion de données).
   Utilisable dans le navigateur (window.Logic) et dans Node (tests). */
(function (root) {
  'use strict';
  const L = {};
  const pad = n => String(n).padStart(2, '0');
  const ms = s => { const p = s.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); };

  L.pad = pad;
  L.iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  L.parse = s => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  L.diffDays = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);
  L.addDays = (s, n) => {
    const d = new Date(ms(s) + n * 864e5);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  };
  L.today = () => L.iso(new Date());
  L.monthStart = (y, m) => y + '-' + pad(m + 1) + '-01';
  L.nextMonthStart = (y, m) => (m === 11 ? (y + 1) + '-01-01' : y + '-' + pad(m + 2) + '-01');
  L.alive = arr => (arr || []).filter(x => !x.deleted);
  L.num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; };
  const num = L.num;

  L.nights = b => Math.max(0, L.diffDays(b.start, b.end));
  // nuits d'un séjour comprises dans [from, to[
  L.nightsInRange = (b, from, to) => {
    const s = b.start > from ? b.start : from;
    const e = b.end < to ? b.end : to;
    return Math.max(0, L.diffDays(s, e));
  };
  // part du montant (prorata des nuits) comprise dans [from, to[
  L.shareInRange = (b, amount, from, to) => {
    const n = L.nights(b);
    return n > 0 ? amount * L.nightsInRange(b, from, to) / n : 0;
  };
  L.isRevenue = b => b.status !== 'blocked' && b.status !== 'option';

  /* ---------- Catégories de dépenses ---------- */
  L.CATS = {
    travaux:   { label: 'Travaux / rénovation', capital: true, years: 15 },
    mobilier:  { label: 'Mobilier & équipement', capital: true, years: 7 },
    entretien: { label: 'Entretien & réparations' },
    menage:    { label: 'Ménage & linge' },
    copro:     { label: 'Charges de copropriété' },
    foncier:   { label: 'Taxe foncière' },
    assurance: { label: 'Assurance' },
    energie:   { label: 'Énergie, eau, internet' },
    gestion:   { label: 'Gestion, comptable, conciergerie' },
    autre:     { label: 'Autre' }
  };

  // dépenses d'un appartement (celles « tous les appartements » sont réparties à parts égales)
  L.expensesFor = (S, aptId) => {
    const apts = L.alive(S.apartments);
    const out = [];
    L.alive(S.expenses).forEach(e => {
      const amt = num(e.amount);
      if (e.aptId === aptId) out.push({ id: e.id, date: e.date, cat: e.cat, label: e.label, amt });
      else if (!e.aptId && apts.length && apts.some(a => a.id === aptId))
        out.push({ id: e.id, date: e.date, cat: e.cat, label: e.label, amt: amt / apts.length });
    });
    return out;
  };

  /* ---------- Prêt ---------- */
  L.loanSchedule = apt => {
    const p = apt.purchase || {};
    const P = num(p.loanAmount), n = Math.round(num(p.loanYears) * 12), r = num(p.loanRate) / 1200;
    const start = p.loanStart || p.date;
    if (P <= 0 || n <= 0 || !start) return [];
    const pmt = num(p.loanMonthly) > 0 ? num(p.loanMonthly) : (r ? P * r / (1 - Math.pow(1 + r, -n)) : P / n);
    const y0 = +start.slice(0, 4), m0 = +start.slice(5, 7);
    let bal = P;
    const out = [];
    for (let k = 1; k <= n && bal > 0.005; k++) {
      const interest = bal * r;
      let principal = pmt - interest;
      if (k === n || principal > bal) principal = bal;
      bal -= principal;
      const idx = (m0 - 1) + k;
      out.push({ ym: (y0 + Math.floor(idx / 12)) + '-' + pad(idx % 12 + 1), interest, principal, payment: interest + principal });
    }
    return out;
  };
  L.loanYear = (apt, year) => {
    let interest = 0, payment = 0;
    L.loanSchedule(apt).forEach(x => { if (+x.ym.slice(0, 4) === year) { interest += x.interest; payment += x.payment; } });
    return { interest, payment };
  };
  L.loanMonthlyPayment = apt => { const s = L.loanSchedule(apt); return s.length ? s[0].payment : 0; };

  /* ---------- Amortissements (régime réel) ---------- */
  L.depYear = (amount, startDate, years, year) => {
    if (amount <= 0 || years <= 0 || !startDate) return 0;
    const sy = +startDate.slice(0, 4), sm = +startDate.slice(5, 7) - 1;
    if (year < sy) return 0;
    const annual = amount / years;
    let cum = 0;
    for (let y = sy; y <= year; y++) {
      const frac = y === sy ? (12 - sm) / 12 : 1;
      const a = Math.max(0, Math.min(annual * frac, amount - cum));
      cum += a;
      if (y === year) return a;
    }
    return 0;
  };
  L.amortYear = (S, apt, year) => {
    const p = apt.purchase || {};
    const bpct = p.buildingPct === undefined || p.buildingPct === '' ? 85 : num(p.buildingPct);
    let total = 0;
    const base = (num(p.price) + num(p.notary) + num(p.agency)) * bpct / 100;
    total += L.depYear(base, p.date, 30, year);
    total += L.depYear(num(p.furniture), p.date, 7, year);
    L.expensesFor(S, apt.id).forEach(e => {
      const c = L.CATS[e.cat];
      if (c && c.capital) total += L.depYear(e.amt, e.date, c.years, year);
    });
    return total;
  };

  /* ---------- Fiscalité annuelle ---------- */
  L.microThresholds = year => ({ classe: year >= 2026 ? 83600 : 77700, nonClasse: 15000 });
  L.taxYear = (S, year) => {
    const apts = L.alive(S.apartments);
    const st = S.settings || {};
    const rows = apts.map(a => {
      const r = { apt: a, recettes: 0, fees: 0, taxeSejour: 0, nights: 0, charges: 0, interest: 0, amort: 0, chargesByCat: {} };
      L.alive(S.bookings).forEach(b => {
        if (b.aptId !== a.id || !L.isRevenue(b) || +b.start.slice(0, 4) !== year) return;
        r.recettes += num(b.gross); r.fees += num(b.fees); r.taxeSejour += num(b.taxeSejour); r.nights += L.nights(b);
      });
      L.expensesFor(S, a.id).forEach(e => {
        if (+e.date.slice(0, 4) !== year) return;
        const c = L.CATS[e.cat];
        if (c && c.capital) return;
        r.charges += e.amt;
        r.chargesByCat[e.cat] = (r.chargesByCat[e.cat] || 0) + e.amt;
      });
      r.interest = L.loanYear(a, year).interest;
      r.amort = L.amortYear(S, a, year);
      const before = r.recettes - r.charges - r.interest;
      r.amortDed = Math.min(r.amort, Math.max(0, before));
      r.amortReport = r.amort - r.amortDed;
      r.resultReel = before - r.amortDed;
      const ab = a.classe ? 0.5 : 0.3;
      r.abattement = r.recettes > 0 ? Math.max(r.recettes * ab, 305) : 0;
      r.baseMicro = Math.max(0, r.recettes - r.abattement);
      return r;
    });
    const sum = k => rows.reduce((s, r) => s + r[k], 0);
    const th = L.microThresholds(year);
    const recClasse = rows.filter(r => r.apt.classe).reduce((s, r) => s + r.recettes, 0);
    const recNon = rows.filter(r => !r.apt.classe).reduce((s, r) => s + r.recettes, 0);
    const tot = {
      recettes: sum('recettes'), fees: sum('fees'), taxeSejour: sum('taxeSejour'), charges: sum('charges'),
      interest: sum('interest'), amort: sum('amort'), amortDed: sum('amortDed'), amortReport: sum('amortReport'),
      resultReel: sum('resultReel'), baseMicro: sum('baseMicro'), nights: sum('nights'),
      recClasse, recNon, th,
      microEligible: recNon <= th.nonClasse && recClasse <= th.classe
    };
    const rate = (num(st.tmi) + num(st.ps)) / 100;
    tot.taxMicro = tot.baseMicro * rate;
    tot.taxReel = Math.max(0, tot.resultReel) * rate;
    tot.rate = rate;
    return { rows, tot };
  };

  /* ---------- Rentabilité d'un appartement ---------- */
  L.profit = (S, apt, today) => {
    today = today || L.today();
    const p = apt.purchase || {};
    const acq = num(p.price) + num(p.notary) + num(p.agency) + num(p.furniture);
    const exps = L.expensesFor(S, apt.id);
    const bks = L.alive(S.bookings).filter(b => b.aptId === apt.id && L.isRevenue(b));
    const sched = L.loanSchedule(apt);
    const capExp = exps.filter(e => L.CATS[e.cat] && L.CATS[e.cat].capital).reduce((s, e) => s + e.amt, 0);
    const invest = acq + capExp;

    const w0 = L.addDays(today, -365), w1 = today;
    let rev12 = 0, fees12 = 0, nights12 = 0, chargesNow12 = 0, loan12 = 0;
    bks.forEach(b => {
      rev12 += L.shareInRange(b, num(b.gross), w0, w1);
      fees12 += L.shareInRange(b, num(b.fees), w0, w1);
      nights12 += L.nightsInRange(b, w0, w1);
    });
    exps.forEach(e => {
      const c = L.CATS[e.cat];
      if (e.date >= w0 && e.date < w1 && !(c && c.capital)) chargesNow12 += e.amt;
    });
    const ymNow = today.slice(0, 7);
    const ym12 = L.addDays(today, -365).slice(0, 7);
    sched.forEach(x => { if (x.ym > ym12 && x.ym <= ymNow) loan12 += x.payment; });

    let revTotal = 0, feesTotal = 0, chargesTotal = 0;
    bks.forEach(b => { if (b.start <= today) { revTotal += num(b.gross); feesTotal += num(b.fees); } });
    exps.forEach(e => { const c = L.CATS[e.cat]; if (!(c && c.capital)) chargesTotal += e.amt; });

    // série de cash-flow cumulé par mois
    let startYm = p.date ? p.date.slice(0, 7) : null;
    bks.forEach(b => { if (!startYm || b.start.slice(0, 7) < startYm) startYm = b.start.slice(0, 7); });
    exps.forEach(e => { if (!startYm || e.date.slice(0, 7) < startYm) startYm = e.date.slice(0, 7); });
    const labels = [], values = [];
    let cum = 0;
    if (startYm) {
      let y = +startYm.slice(0, 4), m = +startYm.slice(5, 7) - 1;
      const endY = +ymNow.slice(0, 4), endM = +ymNow.slice(5, 7) - 1;
      const equity = acq - num(p.loanAmount);
      const equityYm = p.date ? p.date.slice(0, 7) : startYm;
      while (y < endY || (y === endY && m <= endM)) {
        const from = L.monthStart(y, m), to = L.nextMonthStart(y, m), ym = from.slice(0, 7);
        let c = 0;
        bks.forEach(b => { c += L.shareInRange(b, num(b.gross) - num(b.fees), from, to); });
        exps.forEach(e => { if (e.date >= from && e.date < to) c -= e.amt; });
        sched.forEach(x => { if (x.ym === ym) c -= x.payment; });
        if (ym === equityYm) c -= Math.max(0, equity) - 0; // apport initial (frais de mobilier déjà inclus dans acq)
        cum += c;
        labels.push(ym); values.push(Math.round(cum));
        m++; if (m > 11) { m = 0; y++; }
      }
    }
    const annualNetCash = rev12 - fees12 - chargesNow12 - loan12;
    const result = {
      invest, acq, capExp, rev12, fees12, nights12, charges12: chargesNow12, loan12,
      occ12: nights12 / 365, grossYield: invest > 0 ? rev12 / invest : null,
      netYield: invest > 0 ? (rev12 - fees12 - chargesNow12) / invest : null,
      revTotal, feesTotal, chargesTotal, cum, annualNetCash,
      payback: annualNetCash > 0 ? Math.max(0, -cum) / annualNetCash : null,
      series: { labels, values }
    };
    return result;
  };

  /* ---------- Fusion de données (synchronisation) ---------- */
  L.COLLS = ['apartments', 'bookings', 'expenses', 'documents'];
  L.merge = (a, b) => {
    const out = Object.assign({}, a);
    L.COLLS.forEach(k => {
      const map = new Map();
      (a[k] || []).concat(b[k] || []).forEach(it => {
        const cur = map.get(it.id);
        if (!cur || (it.updatedAt || 0) > (cur.updatedAt || 0)) map.set(it.id, it);
      });
      out[k] = Array.from(map.values());
    });
    const sa = a.settings || {}, sb = b.settings || {};
    out.settings = (sb.updatedAt || 0) > (sa.updatedAt || 0) ? sb : sa;
    return out;
  };
  L.sig = S => JSON.stringify(
    L.COLLS.map(k => (S[k] || []).map(x => x.id + ':' + (x.updatedAt || 0)).sort())
      .concat([[(S.settings && S.settings.updatedAt) || 0]])
  );

  if (typeof module !== 'undefined' && module.exports) module.exports = L;
  else root.Logic = L;
})(typeof window !== 'undefined' ? window : globalThis);
