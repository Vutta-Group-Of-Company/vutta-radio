'use strict';

/*
 * VUTTA RADIO i18n — Bengali, Hindi, English.
 * Translates elements carrying data-i18n attributes and the nav labels.
 * The selected language is stored in localStorage (key: vutta_lang).
 */
(function () {
  const STORAGE_KEY = 'vutta_lang';
  const LANGS = [
    ['en', 'English'],
    ['hi', 'हिन्दी'],
    ['bn', 'বাংলা']
  ];
  const NAV_KEYS = {
    'index.html': 'nav.home',
    'live.html': 'nav.live',
    'programmes.html': 'nav.programmes',
    'schedule.html': 'nav.schedule',
    'presenters.html': 'nav.presenters',
    'podcasts.html': 'nav.podcasts',
    'about.html': 'nav.about',
    'contact.html': 'nav.contact',
    'advertise.html': 'nav.advertise',
    'privacy.html': 'nav.privacy',
    'terms.html': 'nav.terms'
  };

  let translations = {};
  let lang = detect();

  function detect() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && ['en', 'hi', 'bn'].includes(saved)) return saved;
    } catch (_) { /* storage unavailable */ }
    const nav = (navigator.language || 'en').slice(0, 2);
    return ['bn', 'hi'].includes(nav) ? nav : 'en';
  }

  async function load(l) {
    lang = l;
    try {
      const res = await fetch(`assets/lang/${l}.json`, { cache: 'no-cache' });
      translations = res.ok ? await res.json() : {};
    } catch (_) {
      translations = {};
    }
    apply();
    document.dispatchEvent(new CustomEvent('i18n:ready', { detail: { lang } }));
  }

  function t(key, fallback) {
    return translations[key] || fallback || key;
  }

  function apply(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach((el) => {
      if (el.dataset.i18nOriginal === undefined) el.dataset.i18nOriginal = el.textContent;
      el.textContent = t(el.dataset.i18n, el.dataset.i18nOriginal);
    });
    scope.querySelectorAll('a[href]').forEach((a) => {
      const key = NAV_KEYS[a.getAttribute('href')];
      if (key && translations[key]) {
        if (!a.dataset.i18nOriginal) a.dataset.i18nOriginal = a.textContent;
        a.textContent = t(key, a.dataset.i18nOriginal);
      }
    });
    document.documentElement.lang = lang;
  }

  function setLang(l) {
    if (!['en', 'hi', 'bn'].includes(l)) return;
    try { localStorage.setItem(STORAGE_KEY, l); } catch (_) { /* ignore */ }
    load(l);
  }

  function switcherHtml() {
    return `<select id="langSelect" aria-label="Language / भाषा / ভাষা" style="margin-left:0.5rem">
      ${LANGS.map(([code, label]) => `<option value="${code}" ${code === lang ? 'selected' : ''}>${label}</option>`).join('')}
    </select>`;
  }

  function initSwitcher() {
    const sel = document.getElementById('langSelect');
    if (!sel || sel.dataset.i18nBound) return;
    sel.dataset.i18nBound = '1';
    sel.addEventListener('change', () => setLang(sel.value));
  }

  window.VuttaI18n = { t, apply, setLang, getLang: () => lang, switcherHtml, initSwitcher };

  document.addEventListener('site:ready', () => apply());
  document.addEventListener('DOMContentLoaded', () => load(lang));
})();
