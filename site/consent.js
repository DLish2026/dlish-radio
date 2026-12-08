/* D-Lish Radio: our own cookie-consent banner + optional GA4 (Consent Mode v2).
   Nothing from Google loads unless (a) a Measurement ID is configured AND (b) the visitor taps Accept.
   Choice is remembered in localStorage ('dl_consent' = 'granted' | 'denied'). */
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
  function loadGA() {
    if (!ID || gaOn) return;
    gaOn = true; window.gtag = gtag;
    gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
    gtag('consent', 'update', { analytics_storage: 'granted' });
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
        if (v === 'granted') loadGA();
        else if (gaOn) gtag('consent', 'update', { analytics_storage: 'denied' });
      });
      document.body.appendChild(bar);
    }
    bar.hidden = false;
  }
  function init() {
    var c = get();
    if (c === 'granted') loadGA(); else if (c !== 'denied') show();
    document.addEventListener('click', function (e) {
      var s = e.target.closest('[data-cookie-settings]');
      if (s) { e.preventDefault(); show(); return; }
      var a = e.target.closest('a[data-ev]');
      if (a) window.dlTrack(a.getAttribute('data-ev'), { link_location: a.getAttribute('data-loc') || '', link_url: a.href });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
