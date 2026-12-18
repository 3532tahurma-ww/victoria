const STORAGE_KEY = 'victoria:payment-sim:tried';

// Each step: [actor, text, resulting order status, access granted]
const start = [
  ['Tarayıcı', '"Satın al" isteği gönderilir. İstekte yalnızca ürün kodu var, fiyat yok.'],
  ['Sunucu', 'Fiyatı kendi kaydından okur (100 TL) ve siparişi oluşturur.', 'Ödeme bekliyor'],
  ['Sunucu', 'Ödeme kuruluşunda oturum başlatır, dönen token değerini siparişe kaydeder.'],
  ['Tarayıcı', 'Kullanıcı ödeme kuruluşunun sayfasına gider ve kartını orada girer.'],
];
const threeDS = ['Banka', '3D Secure onay kodu ister, kullanıcı kodu girer.'];
const verify = ['Sunucu', 'Sonucu ödeme kuruluşuna sorar: ödeme başarılı, tutar ve sipariş eşleşiyor.', 'Ödendi'];
const deliver = ['Sunucu', 'Erişimi bir kez açar.', undefined, true];

const scenarios = {
  success: {
    label: 'Başarılı ödeme',
    steps: [...start, threeDS,
      ['Tarayıcı', 'Kullanıcı, token ile birlikte siteye geri döner. Bu henüz ödeme kanıtı değildir.'],
      verify, deliver],
    lesson: 'Ürünü "başarılı" sayfası değil, sunucudaki doğrulama teslim eder.',
  },
  declined: {
    label: 'Yetersiz bakiye',
    steps: [...start, threeDS,
      ['Banka', 'Bakiye yetersiz olduğu için ödemeyi reddeder.'],
      ['Sunucu', 'Sonucu sorgular, ret bilgisini alır.', 'Başarısız'],
      ['Tarayıcı', 'Kullanıcıya nedeni ve "tekrar dene" seçeneği gösterilir.']],
    lesson: 'Başarısız ödeme beklenen bir durumdur; erişim açılmaz, kullanıcıya yeniden deneme yolu sunulur.',
  },
  canceled: {
    label: '3D Secure onayından vazgeçme',
    steps: [...start,
      ['Banka', '3D Secure onay kodu ister, kullanıcı vazgeçer.'],
      ['Sunucu', 'Sonucu sorgular, ödeme tamamlanmamıştır.', 'Başarısız']],
    lesson: 'Onay tamamlanmadan para çekilmez. Yarım kalan siparişler "bekliyor" durumunda unutulmamalıdır.',
  },
  closed: {
    label: 'Ödeyip sekmeyi kapatma',
    steps: [...start, threeDS,
      ['Tarayıcı', 'Para çekilir ama kullanıcı sekmeyi kapatır, siteye dönüş gerçekleşmez.'],
      ['Kuruluş', 'Sonucu webhook ile doğrudan sunucuya bildirir.'],
      verify, deliver],
    lesson: 'Webhook olmasaydı kullanıcı parasını ödemiş ama ürünü alamamış olurdu.',
  },
  duplicate: {
    label: 'Aynı bildirimin iki kez gelmesi',
    steps: [...start, threeDS,
      ['Kuruluş', 'Ödeme sonucunu webhook ile bildirir.'],
      verify, deliver,
      ['Kuruluş', 'Aynı bildirimi ikinci kez gönderir.'],
      ['Sunucu', 'Siparişin zaten "Ödendi" olduğunu görür ve tekrar teslim etmez.']],
    lesson: 'Bildirimi iki kez işlemek ikinci bir teslimata yol açmamalıdır (idempotency).',
  },
};

function readTried() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return new Set(Array.isArray(saved) ? saved.filter((key) => key in scenarios) : []);
  } catch {
    return new Set();
  }
}

function saveTried(tried) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...tried]));
  } catch {
    // progress is optional when storage is unavailable
  }
}

export function mountPaymentSim(root) {
  const tried = readTried();
  let selected = 'success';
  let index = 0;

  root.innerHTML = `
    <h2>Simülasyon</h2>
    <p class="muted">Gerçek ödeme yapılmaz, kart bilgisi istenmez. Bir senaryo seç ve adım adım ilerle.</p>
    <div class="card">
      <fieldset class="scenarios">
        <legend>Premium Üyelik (deneme), 100 TL</legend>
        ${Object.entries(scenarios).map(([key, s]) => `
          <label><input type="radio" name="scenario" value="${key}" ${key === selected ? 'checked' : ''}>
            ${s.label}<span class="tried" data-tried="${key}"></span></label>`).join('')}
      </fieldset>
      <p class="muted" data-progress></p>
      <dl class="state">
        <div><dt>Sipariş</dt><dd data-order></dd></div>
        <div><dt>Premium erişim</dt><dd data-access></dd></div>
      </dl>
      <ol class="steps" aria-live="polite"></ol>
      <p class="lesson" role="status" hidden></p>
      <div class="row">
        <button class="btn" type="button" data-next></button>
        <button class="btn ghost" type="button" data-reset>Baştan al</button>
      </div>
    </div>`;

  const $ = (selector) => root.querySelector(selector);
  const steps = $('.steps');
  const lesson = $('.lesson');
  const next = $('[data-next]');
  const reset = $('[data-reset]');

  function update() {
    const scenario = scenarios[selected];
    const shown = scenario.steps.slice(0, index);
    const status = shown.findLast((s) => s[2])?.[2] ?? 'Yok';
    const access = shown.some((s) => s[3]);
    const finished = index === scenario.steps.length;

    $('[data-order]').textContent = status;
    $('[data-order]').className = { Ödendi: 'good', Başarısız: 'bad' }[status] ?? '';
    $('[data-access]').textContent = access ? 'Açık' : 'Kapalı';
    $('[data-access]').className = access ? 'good' : '';

    if (finished) {
      tried.add(selected);
      saveTried(tried);
    }
    lesson.hidden = !finished;
    lesson.textContent = finished ? scenario.lesson : '';
    next.disabled = finished;
    next.textContent = finished ? 'Tamamlandı' : index ? 'Sonraki adım' : 'Satın al';
    reset.hidden = index === 0;
    root.querySelectorAll('[data-tried]').forEach((el) => {
      el.textContent = tried.has(el.dataset.tried) ? 'Denendi' : '';
    });
    $('[data-progress]').textContent = `${Object.keys(scenarios).length} senaryodan ${tried.size} tanesi denendi.`;
  }

  function restart() {
    index = 0;
    steps.replaceChildren();
    update();
  }

  next.addEventListener('click', () => {
    const [actor, text] = scenarios[selected].steps[index++];
    const item = document.createElement('li');
    const who = document.createElement('b');
    const what = document.createElement('span');
    who.textContent = actor;
    what.textContent = text;
    item.append(who, what);
    steps.append(item);
    update();
    if (next.disabled) reset.focus();
  });
  reset.addEventListener('click', () => {
    restart();
    next.focus();
  });
  $('.scenarios').addEventListener('change', (event) => {
    selected = event.target.value;
    restart();
  });

  update();
}
