// Passive MAIN-world Blob Observer for WhatsApp Web PDF/Image Previews & Downloads (Anti-Ban safe: zero network tampering)
(() => {
  if (window.__masarWaBlobHookInstalled) return;
  window.__masarWaBlobHookInstalled = true;
  const blobMeta = new Map();
  const postedUrls = new Set();
  const origCreate = URL.createObjectURL.bind(URL);

  URL.createObjectURL = function (obj) {
    const url = origCreate(obj);
    try {
      if (obj instanceof Blob && obj.size >= 400 && obj.size <= 10500000) {
        const mime = String(obj.type || '').toLowerCase();
        if (mime === 'application/pdf' || mime.startsWith('image/') || mime === 'application/octet-stream') {
          if (blobMeta.size >= 40) {
            const firstKey = blobMeta.keys().next().value;
            blobMeta.delete(firstKey);
          }
          blobMeta.set(url, { mime, size: obj.size, ts: Date.now() });
          if (mime === 'application/pdf' && !postedUrls.has(url)) {
            postedUrls.add(url);
            window.postMessage({ __masarWaBlob: true, blobUrl: url, name: '', mime: 'application/pdf' }, 'https://web.whatsapp.com');
          }
        }
      }
    } catch {}
    return url;
  };

  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    try {
      const href = String(this.href || '');
      if (href.startsWith('blob:') && !postedUrls.has(href + '|dl')) {
        const meta = blobMeta.get(href) || {};
        const dlName = String(this.download || '').trim();
        if (/\.(pdf|png|jpe?g|webp)$/i.test(dlName) || meta.mime === 'application/pdf') {
          postedUrls.add(href + '|dl');
          window.postMessage({
            __masarWaBlob: true,
            blobUrl: href,
            name: dlName || 'document.pdf',
            mime: meta.mime || 'application/pdf',
          }, 'https://web.whatsapp.com');
        }
      }
    } catch {}
    return origClick.apply(this, arguments);
  };
})();
