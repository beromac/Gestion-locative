/* Synchronisation automatique entre appareils via Firebase (Auth + Firestore).
   - Local d'abord : l'app marche hors ligne, tout est enregistré sur le téléphone.
   - Si Firebase est configuré et connecté : fusion automatique (par élément, le plus récent gagne). */
(function (root) {
  'use strict';
  const CFG_KEY = 'locatif.fbconfig';
  const VENDOR = ['vendor/firebase-app-compat.js', 'vendor/firebase-auth-compat.js', 'vendor/firebase-firestore-compat.js'];
  const CDN = ['app', 'auth', 'firestore'].map(n => `https://www.gstatic.com/firebasejs/10.12.2/firebase-${n}-compat.js`);

  const Sync = { status: 'off', msg: '', user: null, cbs: [], api: null };
  let unsub = null, timer = null, lastRemote = null, ref = null;

  function setStatus(s, msg) {
    Sync.status = s; Sync.msg = msg || '';
    Sync.cbs.forEach(cb => { try { cb(s, Sync.msg); } catch (e) { /* ignore */ } });
  }
  Sync.onStatus = cb => { Sync.cbs.push(cb); };

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = () => rej(new Error('Chargement impossible : ' + src));
      document.head.appendChild(s);
    });
  }
  async function loadSdk() {
    if (root.firebase && root.firebase.firestore) return;
    try { for (const u of VENDOR) await loadScript(u); }
    catch (e) { for (const u of CDN) await loadScript(u); }
  }

  Sync.parseConfig = text => {
    try { const o = JSON.parse(text); if (o && o.apiKey) return o; } catch (e) { /* continue */ }
    const o = {};
    String(text).replace(/(\w+)\s*:\s*["']([^"']+)["']/g, (_, k, v) => { o[k] = v; });
    return o.apiKey && o.projectId ? o : null;
  };
  Sync.getConfig = () => localStorage.getItem(CFG_KEY) || '';
  Sync.setConfig = cfg => { if (cfg) localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); else localStorage.removeItem(CFG_KEY); };
  Sync.configured = () => !!localStorage.getItem(CFG_KEY);

  const frError = e => {
    const c = (e && e.code) || '';
    const map = {
      'auth/invalid-email': 'Adresse e-mail invalide.',
      'auth/missing-password': 'Mot de passe manquant.',
      'auth/weak-password': 'Mot de passe trop faible (6 caractères minimum).',
      'auth/email-already-in-use': 'Ce compte existe déjà : utilisez « Se connecter ».',
      'auth/invalid-credential': 'E-mail ou mot de passe incorrect.',
      'auth/wrong-password': 'E-mail ou mot de passe incorrect.',
      'auth/user-not-found': 'Aucun compte avec cet e-mail : utilisez « Créer le compte ».',
      'auth/network-request-failed': 'Pas de connexion internet.',
      'auth/operation-not-allowed': 'Activez « E-mail/Mot de passe » dans Firebase > Authentication.',
      'auth/too-many-requests': 'Trop d’essais, réessayez dans quelques minutes.'
    };
    return map[c] || (e && e.message) || 'Erreur inconnue';
  };

  Sync.init = async function (api) {
    Sync.api = api;
    const raw = localStorage.getItem(CFG_KEY);
    if (!raw) { setStatus('off'); return; }
    try {
      await loadSdk();
      const cfg = JSON.parse(raw);
      if (!root.firebase.apps.length) root.firebase.initializeApp(cfg);
      Sync.auth = root.firebase.auth();
      Sync.db = root.firebase.firestore();
      try { await Sync.db.enablePersistence({ synchronizeTabs: true }); } catch (e) { /* multi-onglets / non supporté */ }
      Sync.auth.onAuthStateChanged(u => {
        Sync.user = u;
        if (u) start(u); else { stop(); setStatus('signedout'); }
      });
    } catch (e) {
      setStatus('offline', 'Synchronisation indisponible pour l’instant (hors ligne ?).');
    }
  };

  function start(u) {
    stop();
    ref = Sync.db.collection('users').doc(u.uid);
    setStatus('syncing');
    unsub = ref.onSnapshot(snap => {
      if (snap.metadata.hasPendingWrites) return;
      let remote = null;
      try { remote = snap.exists ? JSON.parse(snap.data().payload) : null; } catch (e) { remote = null; }
      lastRemote = remote;
      const api = Sync.api, local = api.get();
      const merged = remote ? api.merge(local, remote) : local;
      if (api.sig(merged) !== api.sig(local)) api.set(merged);
      if (!remote || api.sig(merged) !== api.sig(remote)) push();
      else setStatus('ok');
      setTimeout(() => Sync.syncFiles(), 400);
    }, err => setStatus('error', frError(err)));
  }
  function stop() { if (unsub) { unsub(); unsub = null; } ref = null; clearTimeout(timer); }

  function push() {
    if (!ref) return Promise.resolve();
    const api = Sync.api;
    const state = lastRemote ? api.merge(api.get(), lastRemote) : api.get();
    const payload = JSON.stringify(state);
    if (payload.length > 950000) { setStatus('error', 'Données trop volumineuses pour la synchronisation (limite 1 Mo).'); return Promise.resolve(); }
    setStatus('syncing');
    return ref.set({ payload, updatedAt: root.firebase.firestore.FieldValue.serverTimestamp() })
      .then(() => { setStatus(navigator.onLine ? 'ok' : 'offline'); Sync.syncFiles(); })
      .catch(err => setStatus('error', frError(err)));
  }
  Sync.schedulePush = function () {
    if (!ref) return;
    clearTimeout(timer);
    timer = setTimeout(push, 700);
  };

  /* ----- Justificatifs : fichiers découpés en morceaux dans users/{uid}/blobs ----- */
  const CH = 700000;
  const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  const blobToB64 = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
  let fbusy = false, fagain = false;
  Sync.syncFiles = async function () {
    if (!ref || !navigator.onLine || !root.Files || !Sync.api || !Sync.api.files) return;
    if (fbusy) { fagain = true; return; }
    fbusy = true;
    try {
      const F = root.Files, api = Sync.api.files;
      const col = Sync.db.collection('users').doc(Sync.user.uid).collection('blobs');
      for (const m of api.all().slice()) {
        const has = await F.has(m.id);
        if (m.deleted) {
          if (has) await F.del(m.id);
          if (m.remote && m.chunks) {
            const b = Sync.db.batch();
            for (let i = 0; i < m.chunks; i++) b.delete(col.doc(m.id + '_' + i));
            await timeout(b.commit(), 30000);
            api.clearRemote(m.id);
          }
          continue;
        }
        if (!m.remote && has) {
          const b64 = await blobToB64(await F.get(m.id));
          const n = Math.max(1, Math.ceil(b64.length / CH)), b = Sync.db.batch();
          for (let i = 0; i < n; i++) b.set(col.doc(m.id + '_' + i), { f: m.id, i, n, d: b64.slice(i * CH, (i + 1) * CH) });
          await timeout(b.commit(), 60000);
          api.markRemote(m.id, n);
        } else if (m.remote && !has && m.chunks) {
          let b64 = '';
          for (let i = 0; i < m.chunks; i++) {
            const s = await timeout(col.doc(m.id + '_' + i).get(), 30000);
            if (!s.exists) throw new Error('morceau manquant');
            b64 += s.data().d;
          }
          const blob = await (await fetch('data:' + (m.mime || 'application/octet-stream') + ';base64,' + b64)).blob();
          await F.put(m.id, blob);
          api.downloaded(m.id);
        }
      }
    } catch (e) { /* nouvel essai à la prochaine synchronisation */ }
    finally {
      fbusy = false;
      if (fagain) { fagain = false; setTimeout(() => Sync.syncFiles(), 500); }
    }
  };

  Sync.signUp = (email, pw) => Sync.auth.createUserWithEmailAndPassword(email, pw).catch(e => { throw new Error(frError(e)); });
  Sync.signIn = (email, pw) => Sync.auth.signInWithEmailAndPassword(email, pw).catch(e => { throw new Error(frError(e)); });
  Sync.signOut = () => Sync.auth.signOut();

  root.addEventListener('online', () => { if (ref) { setStatus('syncing'); push(); } });
  root.addEventListener('offline', () => { if (ref) setStatus('offline'); });

  root.Sync = Sync;
})(window);
