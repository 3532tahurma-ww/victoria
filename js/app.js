import { mountPaymentIyzico } from './payment-iyzico.js';
import { mountPaymentSim } from './payment-sim.js';

const view = document.getElementById('view');
const demos = { 'payment-sim': mountPaymentSim, 'payment-iyzico': mountPaymentIyzico };
const statusLabels = { planned: 'Planlandı', active: 'Sürüyor', done: 'Bitti' };

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const formatDate = (iso) =>
  new Date(`${iso}T00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
const byDateDesc = (a, b) => b.date.localeCompare(a.date);

// Turns a Drive share link into a direct download link; other https links pass through.
function downloadLink(url) {
  if (!url?.startsWith('https://')) return null;
  const id = url.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|(?:open|uc)\?(?:.*&)?id=)([\w-]+)/)?.[1];
  return id ? `https://drive.google.com/uc?export=download&id=${id}` : url;
}

async function load(name) {
  const res = await fetch(`data/${name}.json`);
  if (!res.ok) throw new Error(`${name}.json: ${res.status}`);
  return res.json();
}

const downloadButton = (app) => {
  const url = downloadLink(app.downloadUrl);
  return url
    ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">İndir</a>`
    : '<button class="btn" type="button" disabled>Link bekleniyor</button>';
};

const appHead = (app, title) => `
  <div class="app-head">
    ${app.icon
      ? `<img class="app-icon" src="${esc(app.icon)}" alt="">`
      : `<span class="app-icon" aria-hidden="true">${esc(app.name.charAt(0))}</span>`}
    <div>${title}<p class="muted">${esc([app.platform, app.version, app.size].filter(Boolean).join(' · '))}</p></div>
  </div>`;

const appCard = (app) => `
  <article class="card">
    ${appHead(app, `<h3><a href="#/apps/${esc(app.id)}">${esc(app.name)}</a></h3>`)}
    <p>${esc(app.summary)}</p>
    <div class="row">${downloadButton(app)}<a class="btn ghost" href="#/apps/${esc(app.id)}">Ayrıntılar</a></div>
  </article>`;

const statusTag = (exp) => `<span class="tag ${esc(exp.status)}">${esc(statusLabels[exp.status] ?? exp.status)}</span>`;

const experimentCard = (exp) => `
  <article class="card">
    <div class="row between"><h3><a href="#/experiments/${esc(exp.id)}">${esc(exp.title)}</a></h3>${statusTag(exp)}</div>
    <p>${esc(exp.goal)}</p>
  </article>`;

const timeline = (entries) => `
  <ol class="timeline">${entries.map((e) => `
    <li><time datetime="${esc(e.date)}">${formatDate(e.date)}</time><h3>${esc(e.title)}</h3><p>${esc(e.text)}</p></li>`).join('')}
  </ol>`;

const list = (items) => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
const notFound = { html: '<h1>Sayfa bulunamadı</h1><p><a href="#/">Ana sayfaya dön</a></p>' };

const pages = {
  async home() {
    const [apps, experiments, journal] = await Promise.all(['apps', 'experiments', 'journal'].map(load));
    const active = experiments.filter((e) => e.status === 'active');
    return {
      html: `
        <div class="intro">
          <h1>Yaptıklarım, denediklerim, öğrendiklerim</h1>
          <p class="muted">${apps.length} uygulama, ${experiments.length} deney, ${journal.length} günlük kaydı.</p>
        </div>
        ${active.length ? `<section class="stack"><h2>Süren deney</h2>${active.map(experimentCard).join('')}</section>` : ''}
        <section class="stack">
          <div class="row between"><h2>Son uygulamalar</h2><a href="#/apps">Tümünü gör</a></div>
          <div class="grid">${apps.sort(byDateDesc).slice(0, 4).map(appCard).join('')}</div>
        </section>
        <section class="stack">
          <div class="row between"><h2>Son gelişmeler</h2><a href="#/journal">Tümünü gör</a></div>
          ${timeline(journal.sort(byDateDesc).slice(0, 2))}
        </section>`,
    };
  },

  async apps(id) {
    const apps = await load('apps');
    if (!id) {
      return {
        title: 'Uygulamalar',
        html: `<h1>Uygulamalar</h1><div class="grid">${apps.sort(byDateDesc).map(appCard).join('')}</div>`,
      };
    }
    const app = apps.find((a) => a.id === id);
    if (!app) return notFound;
    return {
      title: app.name,
      html: `
        <a href="#/apps">← Uygulamalar</a>
        ${appHead(app, `<h1>${esc(app.name)}</h1>`)}
        <p class="intro">${esc(app.description || app.summary)}</p>
        <div class="row">${downloadButton(app)}</div>
        ${app.platform === 'Android' ? '<p class="muted">Kurulumda Android, bilinmeyen kaynak izni isteyebilir.</p>' : ''}
        ${app.requirements?.length ? `<section><h2>Gerekenler</h2>${list(app.requirements)}</section>` : ''}
        ${app.screenshots?.length ? `<div class="shots">${app.screenshots.map((s, i) =>
          `<img src="${esc(s)}" alt="${esc(app.name)} ekran görüntüsü ${i + 1}" loading="lazy">`).join('')}</div>` : ''}
        ${app.notes?.length ? `<section><h2>Sürüm notları</h2>${list(app.notes)}</section>` : ''}`,
    };
  },

  async experiments(id, detail) {
    const experiments = await load('experiments');
    if (!id) {
      return {
        title: 'Deneyler',
        html: `<h1>Deneyler</h1><div class="grid">${experiments.map(experimentCard).join('')}</div>`,
      };
    }
    const exp = experiments.find((e) => e.id === id);
    if (!exp) return notFound;
    return {
      title: exp.title,
      html: `
        <a href="#/experiments">← Deneyler</a>
        <div class="intro"><div class="row"><h1>${esc(exp.title)}</h1>${statusTag(exp)}</div><p>${esc(exp.goal)}</p></div>
        ${(exp.demos ?? []).map((name) => `<section class="stack" data-demo="${esc(name)}"></section>`).join('')}
        ${exp.stages?.length ? `<section class="stack"><h2>Aşamalar</h2>${exp.stages.map((s) => `
          <div class="card"><div class="row between"><h3>${esc(s.title)}</h3>${statusTag(s)}</div><p>${esc(s.text)}</p></div>`).join('')}</section>` : ''}
        <section><h2>Ne öğrendim?</h2>${exp.learned?.length ? list(exp.learned) : '<p class="muted">Deney ilerledikçe buraya yazılacak.</p>'}</section>`,
      after: () => view.querySelectorAll('[data-demo]').forEach((el) => demos[el.dataset.demo]?.(el, detail)),
    };
  },

  async journal() {
    const journal = await load('journal');
    return { title: 'Gelişim', html: `<h1>Gelişim günlüğü</h1>${timeline(journal.sort(byDateDesc))}` };
  },
};

let renderId = 0;

async function render(moveFocus) {
  const current = ++renderId;
  const [section = 'home', id, detail] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  let page;
  try {
    page = Object.hasOwn(pages, section) ? await pages[section](id, detail) : notFound;
  } catch (error) {
    console.error(error);
    page = { html: '<h1>İçerik yüklenemedi</h1><p>Bağlantını kontrol edip sayfayı yenile.</p>' };
  }
  if (current !== renderId) return;

  view.innerHTML = page.html;
  page.after?.();
  document.title = page.title ? `${page.title} | Victoria` : 'Victoria : Gelişim ve İlerleme';
  document.querySelectorAll('[data-tab]').forEach((tab) => {
    if (tab.dataset.tab === section) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
  if (moveFocus) {
    window.scrollTo(0, 0);
    view.focus({ preventScroll: true });
  }
}

window.addEventListener('hashchange', () => render(true));
render(false);

const offline = document.getElementById('offline');
const updateOnline = () => { offline.hidden = navigator.onLine; };
window.addEventListener('online', updateOnline);
window.addEventListener('offline', updateOnline);
updateOnline();

const installButton = document.getElementById('install');
let installPrompt;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});
installButton.addEventListener('click', () => {
  installPrompt?.prompt();
  installButton.hidden = true;
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(console.error);
}
