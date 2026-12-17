/* D-Lish Radio: our own cookie-consent banner + GA4 with Consent Mode v2 "advanced" (since 11 Dec 2026).
   If a Measurement ID is configured, gtag.js loads on every page with consent defaults DENIED, so visits and
   listens are counted with cookieless pings (no analytics cookies). Tapping Accept grants analytics_storage
   (cookie-based analytics). Reject, or ignoring the banner, keeps everything denied. Ad signals stay denied always.
   Choice is remembered in localStorage ('dl_consent' = 'granted' | 'denied'); a returning visitor who accepted
   gets the grant straight away, before gtag.js loads. */
(function () {
  // Self-healing HTTPS: on plain http, hop to https only once a valid certificate answers (no loop, no broken page).
  if (location.protocol === 'http:' && /(^|\.)dlishradio\.com$/.test(location.hostname) && window.fetch) {
    fetch('https://' + location.host + '/publish.json', { mode: 'no-cors', cache: 'no-store' })
      .then(function () { location.replace('https://' + location.host + location.pathname + location.search + location.hash); })
      .catch(function () {});
  }
  var meta = document.querySelector('meta[name="dl-ga4"]');
  var ID = meta ? (meta.getAttribute('content') || '').trim() : '';
  if (!/^G-[A-Z0-9]{4,}$/.test(ID)) ID = '';
  var KEY = 'dl_consent', gaOn = false;
  var root = (document.querySelector('meta[name="dl-root"]') || {}).content || './';
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  function get() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function set(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  function clearGaCookies() {   // leaving Accept: remove any Google Analytics cookies this site set
    try {
      var host = location.hostname, parts = host.split('.'), domains = ['', host, '.' + host];
      if (parts.length > 2) domains.push('.' + parts.slice(-2).join('.'));
      document.cookie.split(';').forEach(function (c) {
        var n = c.split('=')[0].trim();
        if (/^(_ga|_gid|_gat)/.test(n)) domains.forEach(function (d) {
          document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + (d ? '; domain=' + d : '');
        });
      });
    } catch (e) {}
  }
  function loadGA() {   // loads gtag.js with consent defaults denied (cookieless); grants analytics only if Accept was stored
    if (!ID || gaOn) return;
    gaOn = true; window.gtag = gtag;
    gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', wait_for_update: 500 });
    if (get() === 'granted') gtag('consent', 'update', { analytics_storage: 'granted' });
    var s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(ID);
    document.head.appendChild(s);
    gtag('js', new Date()); gtag('config', ID);
  }
  window.dlTrack = function (name, params) { if (gaOn) gtag('event', name, params || {}); };

  var bar;
  function show() {
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'consent'; bar.setAttribute('role', 'dialog');
      bar.setAttribute('aria-label', 'Cookie choice');
      bar.innerHTML = '<p>Can we use analytics cookies (Google Analytics) to see how D-Lish Radio is used? ' +
        'It\'s optional. The SoundCloud player sets its own cookies when it loads. ' +
        '<a href="' + root + 'privacy/">Privacy &amp; cookies</a></p>' +
        '<div class="consent-actions"><button class="btn sm" data-c="denied">Reject</button>' +
        '<button class="btn sm primary" data-c="granted">Accept</button></div>';
      bar.addEventListener('click', function (e) {
        var b = e.target.closest('[data-c]'); if (!b) return;
        var v = b.getAttribute('data-c'); set(v); bar.hidden = true;
        if (v === 'granted') { if (!gaOn) loadGA(); else gtag('consent', 'update', { analytics_storage: 'granted' }); }
        else if (gaOn) { gtag('consent', 'update', { analytics_storage: 'denied' }); clearGaCookies(); }
      });
      document.body.appendChild(bar);
    }
    bar.hidden = false;
  }
  function init() {
    loadGA();
    if (get() !== 'granted' && get() !== 'denied') show();
    document.addEventListener('click', function (e) {
      var s = e.target.closest('[data-cookie-settings]');
      if (s) { e.preventDefault(); show(); return; }
      var a = e.target.closest('a[data-ev]');
      if (a) window.dlTrack(a.getAttribute('data-ev'), { link_location: a.getAttribute('data-loc') || '', link_url: a.href });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
