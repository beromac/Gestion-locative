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

  /* ---------- Paiements (acomptes, solde, caution) ---------- */
  L.paySum = it => (it.payments || []).filter(p => p.kind !== 'caution').reduce((s, p) => s + num(p.amount), 0);
  L.cautionSum = it => (it.payments || []).filter(p => p.kind === 'caution').reduce((s, p) => s + num(p.amount), 0);
  L.payState = (paid, total) => total <= 0 ? 'none' : paid >= total - 0.005 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';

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
      const before = r.recettes - r.fees - r.charges - r.interest;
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


  /* ---------- Seuils & comparaison de statuts (foyer, tous appartements) ---------- */
  L.TH = { lmp: 23000, tvaFranchise: 85000, tvaTolerance: 93500, isReduced: 42500, isRateLow: 0.15, isRateHigh: 0.25, pfu: 0.314 };
  L.settingsDefaults = { otherIncome: 0, ssiRate: 40, accReal: 600, corpCost: 1800, payout: 100 };
  const sv = (st, k) => (st[k] === undefined || st[k] === '' || st[k] === null) ? L.settingsDefaults[k] : num(st[k]);

  L.thresholds = (S, year) => {
    const st = S.settings || {}, T = L.taxYear(S, year), t = T.tot, th = t.th, other = sv(st, 'otherIncome');
    const rec = t.recettes;
    const out = [];
    if (t.recNon > 0 || t.recClasse === 0) out.push({ k: 'microNC', label: 'Micro-BIC · meublé non classé (plafond)', val: t.recNon, max: th.nonClasse, note: 'Au-delà : régime réel obligatoire l’année suivante.' });
    if (t.recClasse > 0) out.push({ k: 'microC', label: 'Micro-BIC · meublé classé (plafond)', val: t.recClasse, max: th.classe, note: 'Au-delà : régime réel obligatoire.' });
    out.push({ k: 'lmp', label: 'Statut LMP / affiliation sociale (23 000 €)', val: rec, max: L.TH.lmp,
      note: rec > L.TH.lmp ? (rec > other ? 'Seuil dépassé et recettes > autres revenus d’activité du foyer : vous relevez du statut LMP.' : 'Seuil dépassé mais recettes ≤ autres revenus d’activité : LMNP sur le plan fiscal (selon les sources, affiliation sociale possible).') : 'Sous le seuil : LMNP.' });
    out.push({ k: 'tva', label: 'Franchise de TVA hébergement (85 000 €)', val: rec, max: L.TH.tvaFranchise, note: 'Ne concerne que la para-hôtellerie (ménage, linge, petit-déjeuner, accueil : 3 services sur 4). Seuil majoré : 93 500 €.' });
    return out;
  };

  L.compareStatus = (S, year) => {
    const st = S.settings || {}, T = L.taxYear(S, year), t = T.tot;
    const tmi = num(st.tmi) / 100, ps = num(st.ps) / 100, ssi = sv(st, 'ssiRate') / 100;
    const other = sv(st, 'otherIncome'), accReal = sv(st, 'accReal'), corpCost = sv(st, 'corpCost'), payout = sv(st, 'payout') / 100;
    const rec = t.recettes;
    const pre = rec - t.fees - t.charges - t.interest; // cash avant impôt (hors remboursement du capital)
    const social = rec > L.TH.lmp ? ssi : ps;
    const rows = [];

    // 1. LMNP micro-BIC
    const microTax = t.baseMicro * (tmi + social);
    rows.push({ key: 'micro', label: 'LMNP · micro-BIC', applicable: t.microEligible, why: t.microEligible ? '' : 'plafond dépassé',
      base: t.baseMicro, ir: t.baseMicro * tmi, soc: t.baseMicro * social, other: 0, tax: microTax, net: pre - microTax });

    // 2. LMNP réel
    const beforeR = pre - accReal, amortDed = Math.min(t.amort, Math.max(0, beforeR)), resR = beforeR - amortDed;
    const rIr = Math.max(0, resR) * tmi, rSoc = Math.max(0, resR) * social;
    rows.push({ key: 'reel', label: 'LMNP · régime réel', applicable: true, why: '',
      base: Math.max(0, resR), ir: rIr, soc: rSoc, other: accReal, tax: rIr + rSoc + accReal, net: pre - accReal - rIr - rSoc,
      extra: t.amort - amortDed > 0 ? 'Amortissements reportés : ' + Math.round(t.amort - amortDed) + ' €' : '' });

    // 3. LMP (de plein droit si > 23 000 € et > autres revenus d'activité)
    const lmpOk = rec > L.TH.lmp && rec > other;
    const resL = pre - accReal - t.amort, lIr = resL * tmi, lSoc = Math.max(0, resL) * ssi;
    rows.push({ key: 'lmp', label: 'LMP (loueur professionnel)', applicable: lmpOk, why: lmpOk ? '' : (rec <= L.TH.lmp ? 'recettes ≤ 23 000 €' : 'recettes ≤ autres revenus d’activité'),
      base: resL, ir: lIr, soc: lSoc, other: accReal, tax: lIr + lSoc + accReal, net: pre - accReal - lIr - lSoc,
      extra: resL < 0 ? 'Déficit imputable sur le revenu global (économie d’impôt incluse)' : '' });

    // 4. Société à l'IS (SCI à l'IS, SAS, SARL…) : tous les biens dans la société
    const resC = pre - corpCost - t.amort;
    const is = resC > 0 ? Math.min(resC, L.TH.isReduced) * L.TH.isRateLow + Math.max(0, resC - L.TH.isReduced) * L.TH.isRateHigh : 0;
    const div = Math.max(0, resC - is) * payout, pfu = div * L.TH.pfu;
    rows.push({ key: 'corp', label: 'Société à l’IS', applicable: true, why: '',
      base: Math.max(0, resC), ir: is, soc: pfu, other: corpCost, tax: is + pfu + corpCost, net: pre - corpCost - is - pfu,
      isCorp: true, extra: resC < 0 ? 'Déficit reportable sur les exercices suivants' : '' });

    const ok = rows.filter(r => r.applicable);
    const best = ok.length ? ok.reduce((a, b) => (b.net > a.net ? b : a)) : null;
    return { rows, best, pre, social, ssi, rec, other, lmpOk, thresholds: L.thresholds(S, year) };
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
  L.COLLS = ['apartments', 'bookings', 'expenses', 'documents', 'files'];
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
