const statusText = { pending: 'Ödeme bekliyor', paid: 'Ödendi', failed: 'Başarısız', review: 'İncelemede' };
const statusClass = { paid: 'good', failed: 'bad' };

const eventText = {
  created: ['Sunucu', 'Fiyatı kendi kaydından okudu ve siparişi oluşturdu.'],
  initialized: ['Sunucu', "iyzico'da ödeme oturumu açtı ve token değerini sakladı."],
  init_failed: ['iyzico', 'Ödeme oturumu açılamadı.'],
  callback: ['Tarayıcı', 'iyzico sayfasından token ile geri döndü.'],
  manual_check: ['Sen', 'Sonucu yeniden sorgulattın.'],
  query_failed: ['Sunucu', "Sonucu iyzico'ya soramadı. Biraz sonra yeniden dene."],
  verified: ['Sunucu', "Sonucu iyzico'ya sordu: ödeme başarılı; imza, tutar ve sipariş eşleşiyor."],
  delivered: ['Sunucu', 'Premium erişimi açtı.'],
  duplicate: ['Sunucu', 'Sipariş zaten ödenmiş, erişimi ikinci kez vermedi.'],
  declined: ['iyzico', 'Ödeme reddedildi.'],
  not_completed: ['iyzico', 'Ödeme henüz tamamlanmamış.'],
  fraud_review: ['iyzico', 'Ödeme risk incelemesinde, erişim bekletiliyor.'],
  mismatch: ['Sunucu', 'Dönen bilgiler siparişle eşleşmedi, erişim açılmadı.'],
};

const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};

async function api(path, options) {
  const res = await fetch(`api/${path}`, { cache: 'no-store', ...options });
  const body = await res.json();
  if (!res.ok) throw new Error(body.detail || body.error);
  return body;
}

const post = (path, body = {}) =>
  api(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Victoria': '1' }, body: JSON.stringify(body) });

function orderCard(order, onCheck) {
  const card = element('article', '', 'card');
  const head = element('div', '', 'row between');
  head.append(element('h3', `Sipariş ${order.id}`), element('span', `${Number(order.price)} TL`));

  const state = element('dl', '', 'state');
  for (const [label, value, className] of [
    ['Sipariş', statusText[order.status], statusClass[order.status]],
    ['Premium erişim', order.access ? 'Açık' : 'Kapalı', order.access ? 'good' : ''],
  ]) {
    const item = element('div');
    item.append(element('dt', label), element('dd', value, className));
    state.append(item);
  }

  const steps = element('ol', '', 'steps');
  for (const event of order.events) {
    const [actor, text] = eventText[event.code] ?? ['Sunucu', event.code];
    const step = element('li');
    step.append(element('b', actor), element('span', event.detail ? `${text} ${event.detail}` : text));
    steps.append(step);
  }
  card.append(head, state, steps);

  if (order.events.some((e) => e.code === 'initialized')) {
    const row = element('div', '', 'row');
    const button = element('button', "Sonucu iyzico'ya sor", 'btn ghost');
    button.type = 'button';
    button.addEventListener('click', () => onCheck(order.id, button));
    row.append(button);
    card.append(row);
  }
  return card;
}

export async function mountPaymentIyzico(root, orderId) {
  root.innerHTML = '<h2>iyzico sandbox</h2><div class="stack" data-body></div>';
  const body = root.querySelector('[data-body]');

  if (!['localhost', '127.0.0.1'].includes(location.hostname)) {
    body.append(element('p', 'Bu bölüm gizli anahtar kullandığı için yalnızca yerel sunucuda (baslat.bat) çalışır.', 'muted'));
    return;
  }

  let data;
  try {
    data = await api('status');
  } catch {
    body.append(element('p', 'Yerel sunucuya ulaşılamadı. baslat.bat dosyasını çalıştırıp sayfayı yenile.', 'muted'));
    return;
  }
  if (!data.configured) {
    body.append(element('p', 'Önce iyzico-ayarla.bat dosyasını çalıştırıp sandbox anahtarlarını gir, sonra sayfayı yenile.'));
    return;
  }

  body.innerHTML = `
    <div class="card">
      <h3>Premium Üyelik (deneme), 100 TL</h3>
      <p>iyzico'nun test sayfasına gidersin. Gerçek para çekilmez; <strong>gerçek kart bilgisi girme</strong>.</p>
      <dl class="state">
        <div><dt>Başarılı kart</dt><dd>5528 7900 0000 0008</dd></div>
        <div><dt>Yetersiz bakiye</dt><dd>4111 1111 1111 1129</dd></div>
        <div><dt>Son kullanma ve CVC</dt><dd>12/30, 123</dd></div>
        <div><dt>SMS kodu</dt><dd>123456</dd></div>
      </dl>
      <p class="bad" role="alert" data-error hidden></p>
      <div class="row"><button class="btn" type="button" data-pay>iyzico ile öde</button></div>
    </div>
    <div class="stack" data-orders></div>`;

  const error = body.querySelector('[data-error]');
  const orders = body.querySelector('[data-orders]');
  const pay = body.querySelector('[data-pay]');
  const showError = (message) => {
    error.textContent = message;
    error.hidden = !message;
  };

  function showOrders(list) {
    const sorted = [...list].sort((a, b) => (b.id === orderId) - (a.id === orderId));
    orders.replaceChildren(...sorted.map((order) => orderCard(order, check)));
  }

  async function check(id, button) {
    button.disabled = true;
    showError('');
    try {
      await post(`orders/${id}/check`);
      showOrders((await api('status')).orders);
    } catch (e) {
      showError(`Sorgu yapılamadı: ${e.message}`);
      button.disabled = false;
    }
  }

  pay.addEventListener('click', async () => {
    pay.disabled = true;
    showError('');
    try {
      const { paymentPageUrl } = await post('checkout', { productId: 'premium' });
      location.assign(paymentPageUrl);
    } catch (e) {
      showError(`Ödeme başlatılamadı: ${e.message}`);
      pay.disabled = false;
      api('status').then((fresh) => showOrders(fresh.orders)).catch(() => {});
    }
  });
  // The browser may restore this page with the button still disabled after "back".
  window.addEventListener('pageshow', () => { pay.disabled = false; }, { once: true });

  showOrders(data.orders);
  if (orderId && orders.firstElementChild) orders.scrollIntoView();
}
