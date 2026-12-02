import {documents} from './operations.mjs';

const $ = id => document.getElementById(id);
const restaurants = {
  r1: {name: 'Тесто', type: 'Итальянская кухня', title: 'Паста, пицца\nи всё к столу',
    description: 'Классика из ресторана «Тесто» с доставкой на дом.', photo: 'hero-pasta'},
  r2: {name: 'Пар', type: 'Паназиатская кухня', title: 'Рамен, бао\nи немного острого',
    description: 'Горячие блюда, паровые булочки и закуски из ресторана «Пар».', photo: 'hero-ramen'}
};
const names = {NEW: 'Новый', COOKING: 'Готовится', READY: 'Готов к выдаче',
  ON_WAY: 'В пути', DELIVERED: 'Доставлен', CANCELLED: 'Отменён'};
const money = new Intl.NumberFormat('ru-RU', {style: 'currency', currency: 'RUB', maximumFractionDigits: 2});
const time = new Intl.DateTimeFormat('ru-RU', {dateStyle: 'short', timeStyle: 'short'});
const formatPrice = n => money.format(n / 100);
const restaurantName = id => restaurants[id]?.name || id;
const terminal = status => status === 'DELIVERED' || status === 'CANCELLED';
const state = {
  account: null,
  view: 'menu', restaurant: 'r1', category: '', orderFilter: 'active', menu: null, orders: null,
  menuRequest: 0, orderRequest: 0, notice: 0, checkout: false, pendingOrders: new Set()
};
const menus = new Map();

function el(tag, words = '', cls = '') {
  const node = document.createElement(tag);
  node.textContent = words;
  if (cls) node.className = cls;
  return node;
}
function button(words, cls, click, label) {
  const node = el('button', words, cls);
  node.type = 'button';
  node.onclick = click;
  if (label) node.setAttribute('aria-label', label);
  return node;
}
function photo(key, cls = '') {
  const img = el('img', '', cls);
  img.src = '/photos/' + key + '.webp';
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  return img;
}
function remember(button, key) {
  button.dataset.focus = key;
  return button;
}
function preserveFocus(container, children) {
  const previous = container.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
  container.replaceChildren(...children);
  if (!previous) return;
  const controls = Array.from(container.querySelectorAll('button:not(:disabled)'));
  const match = controls.find(node => node.dataset.focus === previous);
  const related = controls.find(node => node.dataset.focus?.split(':')[0] === previous.split(':')[0]);
  (match || related || controls[0])?.focus({preventScroll: true});
}
function isCustomer() { return state.account?.role === 'customer'; }
function isKitchen() { return state.account?.role === 'restaurant'; }
function isMenu() { return (!state.account || isCustomer()) && state.view === 'menu'; }
function storageKey(name, profile = state.account?.id || 'guest', restaurant = state.restaurant) {
  return ['vilka', name, profile, restaurant].join(':');
}
function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* The cart remains usable in this tab if storage is unavailable. */ }
}
const carts = new Map();
function cart() {
  const key = storageKey('cart');
  if (!carts.has(key)) {
    const saved = readLocal(key, {});
    carts.set(key, saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {});
  }
  return carts.get(key);
}
function saveCart() {
  writeLocal(storageKey('cart'), cart());
}
function selected() {
  return (state.menu || []).flatMap(dish => cart()[dish.id] ? [{dish, qty: cart()[dish.id]}] : []);
}
function changeQty(dish, by) {
  if (!state.account) {
    $('details').close();
    openAuth();
    return;
  }
  const current = cart()[dish.id] || 0;
  if (!current && by > 0 && selected().length >= 20) {
    notify('В корзине может быть до 20 разных блюд.', true);
    return;
  }
  const qty = Math.max(0, Math.min(20, current + by));
  if (qty) cart()[dish.id] = qty;
  else delete cart()[dish.id];
  saveCart();
  renderCatalog();
  renderBasket();
}
function notify(message, error = false) {
  const node = $('notice');
  const current = ++state.notice;
  node.dataset.error = String(error);
  node.textContent = message;
  node.hidden = false;
  setTimeout(() => { if (current === state.notice) node.hidden = true; }, 4500);
}
async function api(operation, variables = {}) {
  const response = await fetch('/graphql', {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-expected-account': state.account?.id || ''},
    body: JSON.stringify({query: documents[operation], variables}),
    signal: AbortSignal.timeout(8000)
  });
  const result = await response.json();
  if (!response.ok || result.errors) throw new Error(result.error || result.errors?.[0]?.message || 'Ошибка сервиса');
  return result.data[operation];
}
function chip(words, pressed, click, key = words) {
  const node = remember(button(words, 'chip', click), key);
  node.setAttribute('aria-pressed', String(pressed));
  return node;
}
function setRestaurant(id) {
  state.restaurant = id;
  state.category = '';
  $('search').value = '';
  const info = restaurants[id];
  $('hero').dataset.restaurant = id;
  $('hero-type').textContent = info.type;
  $('hero-title').replaceChildren(...info.title.split('\n').flatMap((line, index) => index ? [el('br'), line] : [line]));
  $('hero-description').textContent = info.description;
  $('hero-photo').src = '/photos/' + info.photo + '.webp';
  $('menu-restaurant').textContent = '«' + info.name + '»';
  for (const control of $('restaurants').querySelectorAll('button')) {
    control.setAttribute('aria-pressed', String(control.dataset.restaurant === id));
  }
  state.menu = menus.get(id) || null;
  renderCategories();
  renderCatalog();
  renderBasket();
  return loadMenu(id);
}
async function loadMenu(id) {
  const request = ++state.menuRequest;
  try {
    const menu = await api('menu', {restaurant: id});
    if (request !== state.menuRequest || !isMenu()) return false;
    menus.set(id, menu);
    state.menu = menu;
    if (!menu.some(dish => dish.category === state.category)) state.category = '';
    renderCategories();
    renderCatalog();
    renderBasket();
    return true;
  } catch (error) {
    if (request === state.menuRequest && isMenu()) {
      if (!state.menu) {
        $('results').textContent = '';
        const empty = el('div', 'Меню пока недоступно. ', 'empty');
        empty.append(button('Повторить', 'button button-outline', () => loadMenu(id)));
        $('dishes').replaceChildren(empty);
      }
      notify(error.message, true);
    }
    return false;
  }
}
function renderCategories() {
  const categories = ['', ...new Set((state.menu || []).map(dish => dish.category))];
  preserveFocus($('categories'), categories.map(name => chip(name || 'Все блюда', name === state.category, () => {
    state.category = name;
    renderCategories();
    renderCatalog();
  })));
}
function stepper(dish, qty) {
  const remove = remember(button('−', '', () => changeQty(dish, -1), 'Убрать одну порцию: ' + dish.title), dish.id + ':minus');
  const add = remember(button('+', '', () => changeQty(dish, 1), 'Добавить одну порцию: ' + dish.title), dish.id + ':plus');
  add.disabled = qty >= 20;
  const node = el('div', '', 'stepper');
  node.append(remove, el('strong', qty), add);
  return node;
}
function openDetails(dish) {
  const body = el('div', '', 'detail-body');
  body.append(el('p', dish.category, 'eyebrow'));
  const title = el('h2', dish.title);
  title.id = 'detail-title';
  const foot = el('div', '', 'section-bar');
  foot.append(el('strong', formatPrice(dish.price)), button('В корзину', 'button button-accent', () => {
    changeQty(dish, 1);
    $('details').close();
  }));
  body.append(title, el('p', dish.size + ' · На фото пример подачи', 'muted'), el('p', dish.description), foot);
  $('detail-content').replaceChildren(photo(dish.photo, 'detail-photo'), body);
  $('details').showModal();
}
function dishCard(dish) {
  const card = el('article', '', 'dish');
  const cover = remember(button('', 'dish-photo', () => openDetails(dish), 'О блюде: ' + dish.title), dish.id + ':photo');
  cover.append(photo(dish.photo));
  // These images represent menu categories. The description identifies the exact ingredients.
  if (dish.badge) cover.append(el('span', dish.badge, 'badge'));
  const title = el('h3');
  title.append(remember(button(dish.title, 'dish-title', () => openDetails(dish)), dish.id + ':title'));
  const body = el('div', '', 'dish-body');
  const foot = el('div', '', 'card-foot');
  const qty = cart()[dish.id] || 0;
  foot.append(el('strong', formatPrice(dish.price)), qty ? stepper(dish, qty) :
    remember(button('+', 'add', () => changeQty(dish, 1), 'Добавить: ' + dish.title), dish.id + ':plus'));
  body.append(title, el('p', dish.size, 'dish-size'), el('p', dish.description, 'dish-description'), foot);
  card.append(cover, body);
  return card;
}
function renderCatalog() {
  if (!state.menu) {
    $('results').textContent = 'Загружаем меню…';
    $('dishes').replaceChildren();
    return;
  }
  const normalize = value => value.toLocaleLowerCase('ru').replaceAll('ё', 'е');
  const query = normalize($('search').value.trim());
  const shown = state.menu.filter(dish => (!state.category || dish.category === state.category) &&
    normalize(dish.title + ' ' + dish.description + ' ' + dish.category).includes(query));
  const order = $('sort').value;
  if (order !== 'menu') shown.sort((a, b) => order === 'price' ? a.price - b.price : b.price - a.price);
  $('results').textContent = 'Показано ' + shown.length + ' из ' + state.menu.length;
  preserveFocus($('dishes'), shown.length ? shown.map(dishCard) : [el('p', 'Блюда не найдены. Попробуйте изменить поиск или категорию.', 'empty')]);
}
function renderBasket() {
  const items = selected();
  const total = items.reduce((sum, {dish, qty}) => sum + dish.price * qty, 0);
  $('basket-restaurant').textContent = 'Ресторан «' + restaurantName(state.restaurant) + '»';
  $('basket-count').textContent = items.reduce((sum, {qty}) => sum + qty, 0);
  $('clear').hidden = !items.length;
  $('basket-total').hidden = !items.length;
  $('checkout-open').disabled = !items.length;
  $('sum').textContent = formatPrice(total);
  const blank = el('div', '', 'basket-empty');
  blank.append(el('strong', 'Корзина пуста'), el('p', 'Добавьте блюда из меню ресторана.', 'muted'));
  preserveFocus($('basket-lines'), items.length ? items.map(({dish, qty}) => {
    const row = el('div', '', 'basket-line');
    row.append(el('strong', dish.title), el('small', formatPrice(dish.price * qty)), stepper(dish, qty));
    return row;
  }) : [blank]);
}
const attempts = new Map();
async function checkoutKey(variables) {
  const key = storageKey('attempt');
  const bytes = new TextEncoder().encode(JSON.stringify(variables));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const signature = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  const previous = attempts.get(key) || readLocal(key, null);
  if (previous?.signature === signature) return previous.id;
  const attempt = {signature, id: crypto.randomUUID()};
  attempts.set(key, attempt);
  writeLocal(key, attempt);
  return attempt.id;
}
async function submitCheckout(event) {
  event.preventDefault();
  if (state.checkout) return;
  const items = selected().map(({dish, qty}) => ({id: dish.id, qty})).sort((a, b) => a.id.localeCompare(b.id));
  if (!items.length) return;
  const variables = {restaurant: state.restaurant, address: $('address').value.trim(), note: $('note').value.trim(), items};
  const form = $('checkout-form');
  state.checkout = true;
  for (const control of form.elements) control.disabled = true;
  $('checkout-error').textContent = '';
  const accountId = state.account?.id;
  try {
    const key = await checkoutKey(variables);
    if (accountId !== state.account?.id) return;
    const order = await api('create', {...variables, key});
    if (accountId !== state.account?.id) return;
    for (const id of Object.keys(cart())) delete cart()[id];
    saveCart();
    attempts.delete(storageKey('attempt'));
    writeLocal(storageKey('attempt'), null);
    $('checkout').close();
    form.reset();
    renderBasket();
    await showView('orders', true);
    notify('Заказ № ' + order.id.slice(0, 8) + ' оформлен.');
  } catch (error) {
    $('checkout-error').textContent = error.message;
  } finally {
    state.checkout = false;
    for (const control of form.elements) control.disabled = false;
  }
}
function orderFilters() {
  if (isCustomer()) return [['active', 'Активные'], ['archive', 'Завершённые'], ['all', 'Все']];
  if (isKitchen()) return [['active', 'В работе'], ['NEW', 'Новые'], ['COOKING', 'Готовятся'], ['READY', 'К выдаче'], ['archive', 'История']];
  return [['READY', 'Доступные'], ['ON_WAY', 'Мои доставки'], ['archive', 'История']];
}
function filterOrders(order) {
  if (state.orderFilter === 'all') return true;
  if (state.orderFilter === 'archive') return terminal(order.status) || (isKitchen() && order.status === 'ON_WAY');
  if (state.orderFilter === 'active') return !terminal(order.status) && (!isKitchen() || order.status !== 'ON_WAY');
  return order.status === state.orderFilter;
}
function renderOrderTabs() {
  preserveFocus($('order-tabs'), orderFilters().map(([key, title]) => chip(title, key === state.orderFilter, () => {
    state.orderFilter = key;
    renderOrderTabs();
    renderOrders();
  }, key)));
}
async function advance(order, status) {
  if (state.pendingOrders.has(order.id)) return;
  const profile = state.account?.id;
  state.pendingOrders.add(order.id);
  renderOrders();
  try {
    await api('advance', {id: order.id, version: order.version, status});
    if (profile !== state.account?.id) return;
    if (status === 'ON_WAY' && !isCustomer() && !isKitchen()) {
      state.orderFilter = 'ON_WAY';
      renderOrderTabs();
    }
    notify('Заказ № ' + order.id.slice(0, 8) + ': ' + names[status].toLowerCase() + '.');
  } catch (error) {
    if (profile === state.account?.id) notify(error.message, true);
  } finally {
    state.pendingOrders.delete(order.id);
    if (profile === state.account?.id) {
      renderOrders();
      await loadOrders();
    }
  }
}
function formatDate(value) {
  return value ? time.format(new Date(value)) : '—';
}
async function repeatOrder(order) {
  const profile = state.account?.id;
  state.view = 'menu';
  updateView();
  if (!await setRestaurant(order.restaurant) || profile !== state.account?.id) return;
  let added = 0;
  let skipped = 0;
  for (const line of order.lines) {
    if (!state.menu.some(dish => dish.id === line.id) || (!cart()[line.id] && selected().length >= 20)) {
      skipped += line.qty;
      continue;
    }
    const current = cart()[line.id] || 0;
    const qty = Math.min(20, current + line.qty);
    cart()[line.id] = qty;
    added += qty - current;
    skipped += line.qty - qty + current;
  }
  saveCart();
  renderCatalog();
  renderBasket();
  focusBasket();
  notify(added ? 'Блюда добавлены по текущим ценам.' + (skipped ? ' Некоторые порции недоступны или превышают лимит.' : '') :
    'Добавить блюда не удалось. Проверьте меню и количество в корзине.', !added);
}
function orderCard(order) {
  const article = el('article', '', 'order-card');
  const bar = el('div', '', 'section-bar');
  const badge = el('span', names[order.status], 'status');
  badge.dataset.status = order.status;
  bar.append(el('h2', 'Заказ № ' + order.id.slice(0, 8)), badge);
  const about = el('p', '«' + restaurantName(order.restaurant) + '» · ' + formatDate(order.history[0]?.at), 'muted');
  const lines = el('ul');
  for (const line of order.lines) {
    const row = el('li');
    row.append(el('span', line.title + ' × ' + line.qty), el('span', formatPrice(line.price * line.qty)));
    lines.append(row);
  }
  const total = el('div', '', 'amount-row');
  total.append(el('span', 'Итого'), el('strong', formatPrice(order.total)));
  article.append(bar, about, lines, total, el('p', order.address));
  if (order.note) article.append(el('p', 'Комментарий: ' + order.note, 'muted'));
  const timeline = el('details');
  timeline.dataset.order = order.id;
  timeline.append(el('summary', 'История заказа'));
  const events = el('ul');
  for (const event of order.history) {
    const row = el('li');
    row.append(el('span', names[event.status]), el('span', formatDate(event.at)));
    events.append(row);
  }
  timeline.append(events);
  article.append(timeline);
  const actions = el('div', '', 'order-actions');
  const next = isKitchen() ? {NEW: ['COOKING', 'Начать готовить'], COOKING: ['READY', 'Готов к выдаче']} :
    isCustomer() ? {} : {READY: ['ON_WAY', 'Забрать заказ'], ON_WAY: ['DELIVERED', 'Подтвердить доставку']};
  function action(status, label, cls, confirmText) {
    const control = remember(button(label, cls, () => {
      if (!confirmText || window.confirm(confirmText)) void advance(order, status);
    }), order.id + ':' + status);
    control.disabled = state.pendingOrders.has(order.id);
    actions.append(control);
  }
  if (next[order.status]) action(...next[order.status], 'button button-accent');
  if ((isCustomer() && order.status === 'NEW') || (isKitchen() && ['NEW', 'COOKING'].includes(order.status))) {
    action('CANCELLED', 'Отменить заказ', 'button button-outline', 'Отменить этот заказ?');
  }
  if (isCustomer() && terminal(order.status)) {
    actions.append(remember(button('Повторить заказ', 'button button-outline', () => repeatOrder(order)), order.id + ':repeat'));
  }
  if (actions.children.length) article.append(actions);
  return article;
}
function renderOrders() {
  if (!state.orders) {
    $('orders').replaceChildren(el('p', 'Загружаем заказы…', 'empty'));
    return;
  }
  const opened = new Set(Array.from($('orders').querySelectorAll('details[open]'), node => node.dataset.order));
  const shown = state.orders.filter(filterOrders);
  const cards = shown.map(order => {
    const card = orderCard(order);
    card.querySelector('details').open = opened.has(order.id);
    return card;
  });
  preserveFocus($('orders'), cards.length ? cards : [el('p', 'Здесь пока нет заказов.', 'empty')]);
}
async function loadOrders(quiet = false) {
  const request = ++state.orderRequest;
  try {
    const orders = await api('orders');
    if (request !== state.orderRequest || isMenu()) return;
    if (JSON.stringify(orders) === JSON.stringify(state.orders)) return;
    state.orders = orders;
    renderOrders();
  } catch (error) {
    if (request !== state.orderRequest || isMenu() || quiet) return;
    if (!state.orders) $('orders').replaceChildren(el('p', 'Не удалось получить заказы. Нажмите «Обновить».', 'empty'));
    notify(error.message, true);
  }
}
function updateView() {
  $('customer-nav').hidden = !isCustomer();
  $('basket-shortcut').hidden = !isCustomer();
  $('shop').hidden = !isMenu();
  $('board').hidden = isMenu();
  $('login-open').hidden = Boolean(state.account);
  $('logout').hidden = !state.account;
  $('account-name').hidden = !state.account;
  $('account-name').textContent = state.account?.name || '';
  for (const tab of $('customer-nav').querySelectorAll('button')) {
    if (tab.dataset.view === state.view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
}
async function showView(view, focus = false) {
  state.view = view;
  updateView();
  if (isMenu()) {
    renderBasket();
    await loadMenu(state.restaurant);
    if (focus) $('menu-title').focus();
    return;
  }
  $('board-title').textContent = isCustomer() ? 'Мои заказы' : isKitchen() ? 'Кухня «' +
    restaurantName(state.account.id) + '»' : 'Доставки курьера';
  $('board-role').textContent = isCustomer() ? 'Личный кабинет' : isKitchen() ? 'Ресторан' : 'Курьер';
  $('board-description').textContent = isCustomer() ? 'Статусы, состав и история ваших заказов.' :
    isKitchen() ? 'Принимайте заказы и отмечайте готовность к выдаче.' : 'Заберите готовый заказ и подтвердите вручение.';
  renderOrderTabs();
  renderOrders();
  if (focus) $('board-title').focus();
  await loadOrders();
}
function focusBasket() {
  $('basket').focus({preventScroll: true});
  $('basket').scrollIntoView({block: 'nearest', behavior: 'instant'});
}
let authMode = 'login';
function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === 'register';
  $('auth-title').textContent = registering ? 'Создать аккаунт' : 'Вход в аккаунт';
  $('auth-submit').textContent = registering ? 'Зарегистрироваться' : 'Войти';
  $('auth-toggle').textContent = registering ? 'Уже есть аккаунт? Войти' : 'Создать аккаунт';
  $('auth-name-label').hidden = !registering;
  $('auth-name').required = registering;
  $('auth-password').autocomplete = registering ? 'new-password' : 'current-password';
  $('auth-error').textContent = '';
}
function openAuth() {
  $('auth-form').reset();
  setAuthMode('login');
  $('auth').showModal();
}
async function authRequest(path, body) {
  const options = body === undefined ? {} : {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)};
  const response = await fetch('/auth/' + path, {...options,signal:AbortSignal.timeout(8000)});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Ошибка входа');
  return result;
}
async function useAccount(account) {
  state.account = account;
  state.orders = null;
  state.orderRequest++;
  state.menuRequest++;
  state.orderFilter = account?.role === 'courier' ? 'READY' : 'active';
  $('checkout-form').reset();
  if (!account || isCustomer()) {
    state.view = 'menu';
    updateView();
    await setRestaurant(state.restaurant);
    return;
  }
  await showView('orders');
}
$('login-open').onclick = openAuth;
$('auth-toggle').onclick = () => setAuthMode(authMode === 'login' ? 'register' : 'login');
$('auth-form').onsubmit = async event => {
  event.preventDefault();
  const submit = $('auth-submit');
  if (submit.disabled) return;
  const fields = {email:$('auth-email').value,password:$('auth-password').value,name:$('auth-name').value};
  const form = $('auth-form');
  for (const control of form.elements) control.disabled = true;
  $('auth-error').textContent = '';
  try {
    const {account} = await authRequest(authMode, fields);
    form.reset();
    $('auth').close();
    writeLocal('vilka:auth-change',crypto.randomUUID());
    await useAccount(account);
    notify('Вы вошли как ' + account.name + '.');
  } catch (error) {
    $('auth-error').textContent = error.message;
  } finally {
    for (const control of form.elements) control.disabled = false;
  }
};
$('auth').addEventListener('cancel', event => { if ($('auth-submit').disabled) event.preventDefault(); });
$('logout').onclick = async () => {
  $('logout').disabled = true;
  try {
    await authRequest('logout', {});
    writeLocal('vilka:auth-change',crypto.randomUUID());
    await useAccount(null);
    notify('Вы вышли из аккаунта.');
  } catch (error) {
    notify(error.message, true);
  } finally {
    $('logout').disabled = false;
  }
};
for (const tab of $('customer-nav').querySelectorAll('button')) tab.onclick = () => showView(tab.dataset.view, true);
for (const tab of $('restaurants').querySelectorAll('button')) tab.onclick = () => {
  if (state.restaurant !== tab.dataset.restaurant) setRestaurant(tab.dataset.restaurant);
};
for (const control of document.querySelectorAll('[data-close]')) control.onclick = () => {
  if (!state.checkout && !$('auth-submit').disabled) $(control.dataset.close).close();
};
$('checkout').addEventListener('cancel', event => { if (state.checkout) event.preventDefault(); });
$('search').oninput = $('sort').onchange = renderCatalog;
$('basket-shortcut').onclick = async () => {
  if (!isMenu()) await showView('menu');
  focusBasket();
};
$('clear').onclick = () => {
  if (!window.confirm('Очистить корзину этого ресторана?')) return;
  for (const id of Object.keys(cart())) delete cart()[id];
  saveCart();
  renderCatalog();
  renderBasket();
};
$('checkout-open').onclick = () => {
  $('checkout-summary').textContent = '«' + restaurantName(state.restaurant) + '» · ' + $('sum').textContent;
  $('checkout-error').textContent = '';
  $('checkout').showModal();
};
$('checkout-form').onsubmit = submitCheckout;
$('refresh').onclick = () => loadOrders();
setInterval(() => { if (!isMenu() && !document.hidden && !state.pendingOrders.size) void loadOrders(true); }, 8000);
async function initialize() {
  try {
    const {account} = await authRequest('me');
    await useAccount(account);
  } catch (error) {
    await useAccount(null);
    notify(error.message, true);
  }
}
window.addEventListener('storage', event => {
  if (event.key === 'vilka:auth-change') void initialize();
});
void initialize();
