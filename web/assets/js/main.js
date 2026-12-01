'use strict';

/* Shared site chrome: header/footer injection, station settings, helpers. */
(function () {
  const PAGES = [
    ['index.html', 'Home'],
    ['live.html', 'Live Radio'],
    ['programmes.html', 'Programmes'],
    ['schedule.html', 'Schedule'],
    ['presenters.html', 'Presenters'],
    ['podcasts.html', 'Podcasts'],
    ['about.html', 'About'],
    ['contact.html', 'Contact']
  ];

  const ADMIN_PAGES = [
    ['advertise.html', 'Advertise'],
    ['privacy.html', 'Privacy'],
    ['terms.html', 'Terms']
  ];

  const here = location.pathname.split('/').pop() || 'index.html';

  function headerHtml() {
    const links = PAGES.map(([href, label]) =>
      `<a href="${href}" class="${href === here ? 'active' : ''}">${label}</a>`).join('');
    const secondary = ADMIN_PAGES.map(([href, label]) =>
      `<a href="${href}" class="${href === here ? 'active' : ''}">${label}</a>`).join('');
    return `
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="index.html">
          <img src="assets/icons/icon-192.png" alt="VUTTA RADIO logo">
          <span>VUTTA RADIO<span class="sub">Your Voice, Your Music, Your World</span></span>
        </a>
        <button class="nav-toggle" id="navToggle" aria-label="Toggle navigation">☰</button>
        <nav class="nav-links" id="navLinks">${links}${secondary}${window.VuttaI18n ? window.VuttaI18n.switcherHtml() : ''}</nav>
      </div>
    </header>`;
  }

  function footerHtml(settings) {
    const social = [];
    const map = { social_facebook: 'Facebook', social_instagram: 'Instagram', social_youtube: 'YouTube', social_x: 'X', social_whatsapp: 'WhatsApp' };
    for (const [k, label] of Object.entries(map)) {
      if (settings && settings[k]) social.push(`<a href="${escapeHtml(settings[k])}" rel="noopener noreferrer" target="_blank">${label}</a>`);
    }
    return `
    <footer class="site-footer">
      <div class="container footer-inner">
        <div>
          <h4>VUTTA RADIO</h4>
          <p class="muted">${escapeHtml(settings.tagline || 'Your Voice, Your Music, Your World.')}</p>
          <p class="muted">${escapeHtml(settings.address || 'India')}</p>
          ${settings.contact_email ? `<p class="muted">Email: <a href="mailto:${escapeHtml(settings.contact_email)}">${escapeHtml(settings.contact_email)}</a></p>` : ''}
          ${settings.contact_phone ? `<p class="muted">Phone: ${escapeHtml(settings.contact_phone)}</p>` : ''}
          <div class="social-row">${social.join('')}</div>
        </div>
        <div>
          <h4>Explore</h4>
          <ul>${PAGES.map(([h, l]) => `<li><a href="${h}">${l}</a></li>`).join('')}</ul>
        </div>
        <div>
          <h4>Legal</h4>
          <ul>
            <li><a href="privacy.html">Privacy Policy</a></li>
            <li><a href="terms.html">Terms &amp; Conditions</a></li>
            <li><a href="admin/">Staff Login</a></li>
          </ul>
        </div>
      </div>
      <div class="copyright">© 2026 VUTTA Radio. All Rights Reserved. A VUTTA Group Initiative.</div>
    </footer>`;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  window.escapeHtml = escapeHtml;

  async function boot() {
    const headerHost = document.getElementById('siteHeader');
    const footerHost = document.getElementById('siteFooter');
    let settings = { tagline: 'Your Voice, Your Music, Your World.', address: 'India' };
    try {
      settings = { ...settings, ...(await VuttaAPI.get('/station')) };
    } catch (_) { /* API unreachable; render defaults */ }

    if (headerHost) {
      headerHost.outerHTML = headerHtml();
      const toggle = document.getElementById('navToggle');
      const links = document.getElementById('navLinks');
      if (toggle && links) toggle.addEventListener('click', () => links.classList.toggle('open'));
      if (window.VuttaI18n) window.VuttaI18n.initSwitcher();
    }
    if (footerHost) footerHost.outerHTML = footerHtml(settings);
    if (window.VuttaI18n) window.VuttaI18n.apply();

    document.title = document.title.replace('VUTTA RADIO', (settings.station_name || 'VUTTA RADIO'));
    document.dispatchEvent(new CustomEvent('site:ready', { detail: { settings } }));
  }

  document.addEventListener('DOMContentLoaded', boot);

  window.VuttaSite = { escapeHtml };
})();
