/* Vacances scolaires zones A / B / C.
   Convention : start = 1er jour de vacances (samedi), end = jour de reprise (exclu).
   Données embarquées + mise à jour automatique depuis data.education.gouv.fr (si en ligne). */
(function (root) {
  'use strict';
  const BASE = [
    ['ABC', 'Toussaint', '2025-10-18', '2025-11-03'],
    ['ABC', 'Noël', '2025-12-20', '2026-01-05'],
    ['A', 'Hiver', '2026-02-07', '2026-02-23'], ['B', 'Hiver', '2026-02-14', '2026-03-02'], ['C', 'Hiver', '2026-02-21', '2026-03-09'],
    ['A', 'Printemps', '2026-04-04', '2026-04-20'], ['B', 'Printemps', '2026-04-11', '2026-04-27'], ['C', 'Printemps', '2026-04-18', '2026-05-04'],
    ['ABC', 'Été', '2026-07-04', '2026-09-01'],
    ['ABC', 'Toussaint', '2026-10-17', '2026-11-02'],
    ['ABC', 'Noël', '2026-12-19', '2027-01-04'],
    ['C', 'Hiver', '2027-02-06', '2027-02-22'], ['A', 'Hiver', '2027-02-13', '2027-03-01'], ['B', 'Hiver', '2027-02-20', '2027-03-08'],
    ['C', 'Printemps', '2027-04-03', '2027-04-19'], ['A', 'Printemps', '2027-04-10', '2027-04-26'], ['B', 'Printemps', '2027-04-17', '2027-05-03'],
    ['ABC', 'Pont de l’Ascension', '2027-05-05', '2027-05-10'],
    ['ABC', 'Été', '2027-07-03', '2027-09-02']
  ];
  const CACHE = 'locatif.holidays';
  const H = {};
  const expand = rows => {
    const out = [];
    rows.forEach(r => r[0].split('').forEach(z => out.push({ z, n: r[1], s: r[2], e: r[3] })));
    return out;
  };
  let list = expand(BASE);

  function mergeCached() {
    let extra = [];
    try { extra = (JSON.parse(localStorage.getItem(CACHE)) || {}).items || []; } catch (e) { /* ignore */ }
    const keys = new Set(extra.map(x => x.z + x.s));
    const byName = x => extra.some(y => y.z === x.z && y.n === x.n && Math.abs(Date.parse(y.s) - Date.parse(x.s)) < 40 * 864e5);
    list = expand(BASE).filter(x => !keys.has(x.z + x.s) && !byName(x)).concat(extra);
  }
  H.init = mergeCached;
  H.all = () => list;
  H.inHoliday = (zone, d) => { const f = list.find(x => x.z === zone && d >= x.s && d < x.e); return f ? f.n : null; };
  // périodes qui touchent [from, to[ , regroupées par nom + dates
  H.periods = (from, to) => {
    const map = new Map();
    list.filter(x => x.s < to && x.e > from).forEach(x => {
      const k = x.n + x.s + x.e;
      if (!map.has(k)) map.set(k, { n: x.n, s: x.s, e: x.e, zs: [] });
      map.get(k).zs.push(x.z);
    });
    return Array.from(map.values()).sort((a, b) => a.s.localeCompare(b.s));
  };

  // Mise à jour depuis l'API officielle (open data Éducation nationale). Silencieux en cas d'échec.
  H.refresh = async function () {
    const y = new Date().getFullYear();
    const years = [y - 1, y, y + 1].map(a => `"${a}-${a + 1}"`).join(',');
    const where = encodeURIComponent(`annee_scolaire in (${years})`);
    const url = 'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records' +
      `?select=description,start_date,end_date,zones,annee_scolaire,population&where=${where}&limit=100&group_by=description,start_date,end_date,zones,annee_scolaire,population`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    const loc = s => new Date(s).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
    const items = [];
    (json.results || []).forEach(r => {
      const m = /Zone ([ABC])/.exec(r.zones || '');
      if (!m || !r.start_date || !r.end_date) return;
      if (/enseignant/i.test(r.population || '') && !/[ée]l[èe]ves/i.test(r.population || '')) return;
      const d = r.description || '';
      if (!/^Vacances|^Pont/i.test(d)) return;
      const name = d.replace(/^Vacances (de la |de l’|de l'|d’|d'|de )/i, '').replace(/^./, c => c.toUpperCase())
        .replace('Automne', 'Toussaint').replace('Eté', 'Été');
      items.push({ z: m[1], n: name, s: loc(r.start_date), e: loc(r.end_date) });
    });
    if (items.length < 6) throw new Error('Données insuffisantes');
    localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), items }));
    mergeCached();
    return items.length;
  };
  H.lastRefresh = () => { try { return (JSON.parse(localStorage.getItem(CACHE)) || {}).at || 0; } catch (e) { return 0; } };

  root.Holidays = H;
})(window);
