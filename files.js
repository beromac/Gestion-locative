/* Stockage local des justificatifs (PDF / photos) dans IndexedDB + préparation des fichiers. */
(function (root) {
  'use strict';
  const DB = 'locatif-files', ST = 'blobs';
  let dbp = null;
  function open() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ST);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  function tx(mode, fn) {
    return open().then(db => new Promise((res, rej) => {
      const t = db.transaction(ST, mode);
      const rq = fn(t.objectStore(ST));
      t.oncomplete = () => res(rq && rq.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    }));
  }
  const F = {};
  F.put = (id, blob) => tx('readwrite', s => s.put(blob, id));
  F.get = id => tx('readonly', s => s.get(id)).then(v => v || null);
  F.has = id => tx('readonly', s => s.count(id)).then(n => n > 0);
  F.del = id => tx('readwrite', s => s.delete(id));

  function loadImage(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file), i = new Image();
      i.onload = () => { URL.revokeObjectURL(u); res(i); };
      i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Image illisible (format HEIC non pris en charge ?)')); };
      i.src = u;
    });
  }

  // PDF : conservé tel quel (5 Mo max). Image : redimensionnée (1800 px) et compressée en JPEG.
  F.prepare = async function (file) {
    const MAX = 5 * 1024 * 1024;
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')) {
      if (file.size > MAX) throw new Error('PDF trop lourd (5 Mo max). Compressez-le ou prenez une photo.');
      return { blob: file.type ? file : new Blob([file], { type: 'application/pdf' }), mime: 'application/pdf', name: file.name || 'document.pdf' };
    }
    if (!/^image\//.test(file.type)) throw new Error('Format non pris en charge (PDF ou image uniquement).');
    const img = await loadImage(file);
    let w = img.naturalWidth, h = img.naturalHeight;
    const k = Math.min(1, 1800 / Math.max(w, h));
    w = Math.round(w * k); h = Math.round(h * k);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.78));
    if (!blob) throw new Error('Image illisible');
    const base = (file.name || 'photo').replace(/\.[^.]+$/, '');
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', 'h');
    const name = /^(image|img_?\d*|photo|\d+)$/i.test(base) ? 'Photo ' + stamp + '.jpg' : base + '.jpg';
    return { blob, mime: 'image/jpeg', name };
  };

  root.Files = F;
})(window);
