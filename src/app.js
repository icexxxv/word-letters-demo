import { icon } from './icons.js';
import { importState, loadState, mergeStates, saveState, serializeState, totalProgress } from './state.js';
import { cover, mountLibrary } from './library.js';
import { mountReader } from './reader.js';
import { mountStats, mountWords } from './review.js';
import { mountAbout, mountGuide, mountSettings, saveBackup } from './settings.js';

const base = new URL('./', location.href);
const topbar = document.querySelector('#topbar');
const mobileNav = document.querySelector('#mobile-nav');
const view = document.querySelector('#view');
const dialog = document.querySelector('#app-modal');
const toastElement = document.querySelector('#toast');
const labels = {library: '故事书架', words: '生词本', stats: '学习统计', settings: '设置', guide: '使用说明', about: '关于与隐私'};
const links = [['library', '/', 'book-open'], ['words', '/words', 'bookmark'], ['stats', '/stats', 'chart'], ['settings', '/settings', 'settings']];
const browsing = {query: '', category: '全部', limit: 9};
const profile = { paid: false, trialStoryIds: ['01', '02', '03'], user: null, hasServer: false };
let catalog = [];
let state = loadState();
let current = {page: 'library'};
let routeGeneration = 0;
let profileGeneration = 0;
let teardown;
let installEvent;
let toastTimer;
let syncTimer;
let syncWork;
let hasLocalChanges = false;
let appReady = false;
let warnedStorage = false;
let context;

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
const url = file => new URL(file, base).href;
const email = () => profile.user?.email ?? null;
const trial = id => profile.trialStoryIds.includes(id);
const isLocked = id => profile.paid && !profile.user?.pro && !trial(id);

function toast(text) {
  clearTimeout(toastTimer);
  toastElement.textContent = text;
  toastElement.classList.add('visible');
  toastTimer = setTimeout(() => toastElement.classList.remove('visible'), 3400);
}

function speak(text) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { toast('当前设备没有可用的英语发音服务'); return; }
  const engine = window.speechSynthesis;
  engine.cancel();
  const utterance = new SpeechSynthesisUtterance(String(text));
  const voices = engine.getVoices();
  const voice = voices.find(item => item.lang === 'en-GB') ?? voices.find(item => item.lang.startsWith('en'));
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang || 'en-GB';
  utterance.rate = .88;
  utterance.addEventListener('error', event => {
    if (!['canceled', 'interrupted'].includes(event.error)) toast('无法发音，请检查设备的英语语音设置');
  });
  engine.speak(utterance);
}

function persist() {
  if (!saveState(state, email()) && !warnedStorage) {
    toast('当前设备无法保存学习数据，可在设置导出备份。');
    warnedStorage = true;
  }
}

function scheduleSync() {
  if (profile.user?.pro) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, 900);
  }
}

function update(mutator) {
  mutator(state);
  persist();
  hasLocalChanges = true;
  scheduleSync();
}

function replace(transform) {
  state = transform(state);
  persist();
  hasLocalChanges = true;
  scheduleSync();
  render({keepScroll: true, keepFocus: true});
}

async function request(file, options = {}) {
  const timeout = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(8000) : undefined;
  const response = await fetch(url(file), {
    credentials: 'same-origin', cache: 'no-store', signal: timeout, ...options,
    headers: {'Accept': 'application/json', ...(options.body ? {'Content-Type': 'application/json'} : {})}
  });
  let payload;
  try { payload = await response.json(); }
  catch { throw new Error('invalid_response'); }
  if (!response.ok) throw Object.assign(new Error(payload.error ?? 'network'), {status: response.status, payload});
  return payload;
}

const post = (file, data) => request(file, {method: 'POST', body: JSON.stringify(data)});

async function configureProfile() {
  try {
    const build = await request('data/build.json');
    if (typeof build.paid === 'boolean') profile.paid = build.paid;
    if (Array.isArray(build.trialStoryIds)) profile.trialStoryIds = build.trialStoryIds;
  } catch { /* App shell can still render an error or the cached catalog. */ }
  if (!profile.paid) return;
  try {
    const config = await request('api/config');
    if (typeof config.paid !== 'boolean' || !Array.isArray(config.trialStoryIds)) return;
    profile.paid = config.paid;
    profile.trialStoryIds = config.trialStoryIds;
    profile.hasServer = true;
    const {user} = await request('api/session');
    if (user?.email) await selectUser(user, true);
  } catch { /* Keep paid mode and trial access when the server is offline. */ }
}

async function selectUser(user, quiet = false) {
  if (user?.email !== profile.user?.email) {
    teardown?.();
    teardown = null;
    clearTimeout(syncTimer);
    profileGeneration++;
    syncWork = null;
    hasLocalChanges = false;
    state = loadState(user?.email ?? null);
  }
  profile.user = user;
  if (user?.pro) await sync(false, quiet);
  if (appReady) render({keepScroll: true});
}

async function sync(notice = false, quiet = false) {
  if (!profile.user?.pro) return;
  if (syncWork) {
    if (notice) toast('正在同步学习记录…');
    return syncWork;
  }
  clearTimeout(syncTimer);
  const generation = profileGeneration;
  const perform = async () => {
    try {
      let cloud = await request('api/sync');
      for (let attempt = 0; attempt < 3; attempt++) {
        if (generation !== profileGeneration) return;
        if (cloud.data) {
          state = mergeStates(state, importState(cloud.data));
          persist();
        }
        const local = serializeState(state);
        const remote = cloud.data ? serializeState(importState(cloud.data)) : null;
        hasLocalChanges = false;
        if (remote === local) break;
        const body = JSON.stringify({revision: cloud.revision, data: JSON.parse(local)});
        if (new Blob([body]).size > 5 * 1024 * 1024) throw new Error('sync_limit');
        try {
          await request('api/sync', {method: 'PUT', body});
          break;
        } catch (error) {
          if (error.status !== 409 || attempt === 2) throw error;
          cloud = error.payload;
          hasLocalChanges = true;
        }
      }
      if (notice && generation === profileGeneration) {
        toast('学习记录已同步');
        if (current.page !== 'story') render({keepScroll: true, keepFocus: true});
      }
    } catch (error) {
      hasLocalChanges = true;
      if ((notice || error.message === 'sync_limit') && !quiet) toast(error.message === 'sync_limit' ? '学习记录超过云同步容量，可在设置导出完整备份。' : '暂时无法同步，学习记录已保存在本机。');
    }
  };
  const work = perform();
  syncWork = work;
  await work;
  if (syncWork === work) syncWork = null;
}

function modal(title, body) {
  if (dialog.open) dialog.close();
  dialog.innerHTML = `<h2 id="dialog-heading">${escape(title)}</h2><button class="icon-button dialog-close" type="button" aria-label="关闭">${icon('close')}</button>${body}`;
  dialog.setAttribute('aria-labelledby', 'dialog-heading');
  dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
  dialog.showModal();
}

function ask(title, text) {
  modal(title, `<p>${escape(text)}</p><form method="dialog" class="modal-actions"><button class="button secondary" value="cancel">取消</button><button class="button primary" value="confirm">确认</button></form>`);
  dialog.returnValue = 'cancel';
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), {once: true}));
}

async function install() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) { toast('你已从主屏幕打开词间来信'); return; }
  if (installEvent) {
    const event = installEvent;
    installEvent = null;
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === 'accepted') toast('已请求添加到主屏幕');
      return;
    } catch { /* Browser may no longer expose its saved prompt. */ }
  }
  modal('安装到手机', '<p><strong>iPhone</strong>　用 Safari 打开此页面，选择「分享」→「添加到主屏幕」。</p><p><strong>Android</strong>　用支持网页应用安装的浏览器打开，从菜单选择「安装应用」或「添加到主屏幕」。</p><p>在小红书内打开时，如浏览器菜单没有安装选项，可用手机系统浏览器打开同一应用地址。</p>');
}

function account() {
  if (!profile.paid) return;
  const user = profile.user;
  if (!user) {
    modal('邮箱登录', `<p>输入邮箱接收一次性登录链接。登录后可兑换完整版授权。</p><form id="login-form"><label for="login-email">邮箱地址</label><input id="login-email" name="email" type="email" maxlength="254" autocomplete="email" required><button class="button primary" type="submit">${icon('mail', 17)} 发送登录链接</button><p class="form-status" aria-live="polite"></p></form>`);
    const form = dialog.querySelector('#login-form');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button');
      const status = form.querySelector('.form-status');
      button.disabled = true;
      status.textContent = '正在提交…';
      try {
        await post('api/login', {email: form.elements.email.value});
        status.textContent = '请查收邮箱并打开链接确认登录。';
      } catch (error) {
        status.textContent = error.status === 429 ? '请求过于频繁，请稍后重试。' : '发送失败，请检查地址和网络后再试。';
      } finally { button.disabled = false; }
    });
    return;
  }
  modal(user.pro ? '完整版账户' : '解锁完整故事', `<p>${escape(user.email)}</p>${user.pro ? '<p>完整故事与云同步已启用。</p>' : `<form id="redeem-form"><label for="access-code">完整版授权码</label><input id="access-code" name="code" type="text" maxlength="90" autocomplete="off" spellcheck="false" required><button class="button primary" type="submit">${icon('lock', 17)} 兑换授权</button><p class="form-status" aria-live="polite"></p></form>`}<div class="modal-actions"><button class="button secondary" type="button" data-logout>退出账户</button></div>`);
  const form = dialog.querySelector('#redeem-form');
  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    const status = form.querySelector('.form-status');
    button.disabled = true;
    try {
      const result = await post('api/redeem', {code: form.elements.code.value.trim()});
      dialog.close();
      await selectUser(result.user);
      toast('完整版已解锁');
    } catch (error) {
      status.textContent = error.status === 429 ? '尝试过于频繁，请稍后再试。' : error.status >= 500 || !error.status ? '暂时无法兑换，请检查网络。' : '兑换未完成，请核对授权码、绑定邮箱和有效期。';
    } finally { button.disabled = false; }
  });
  dialog.querySelector('[data-logout]').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (profile.user?.pro && hasLocalChanges) await sync();
      await post('api/logout', {});
      dialog.close();
      await selectUser(null);
      toast('已退出账户');
    } catch { toast('暂时无法退出，请检查网络后重试。'); }
    finally { button.disabled = false; }
  });
}

function renderNavigation() {
  const navigation = links.map(([page, path, glyph]) => `<a class="nav-link" href="#${path}"${current.page === page || (page === 'library' && current.page === 'story') ? ' aria-current="page"' : ''}>${icon(glyph, 17)}<span>${labels[page]}</span></a>`).join('');
  topbar.innerHTML = `<div class="topbar-inner"><a class="brand" href="#/" aria-label="词间来信首页"><span class="brand-mark">${icon('book-open', 22)}</span><span class="brand-name">词间来信</span></a>
    <nav class="desktop-nav" aria-label="主导航">${navigation}</nav>
    <div class="top-actions"><a href="#/guide" class="icon-button" aria-label="使用说明">${icon('circle-help', 18)}</a>
      ${profile.paid ? `<button class="button secondary" type="button" data-account>${icon(profile.user ? 'user' : 'lock', 16)} ${profile.user ? '我的账户' : '登录 / 解锁'}</button>` : ''}
      <button class="button secondary" type="button" data-install>${icon('smartphone', 16)}<span class="install-text">安装到手机</span></button>
    </div></div>`;
  mobileNav.innerHTML = navigation;
  topbar.querySelector('[data-install]').addEventListener('click', install);
  topbar.querySelector('[data-account]')?.addEventListener('click', account);
}

function parseRoute() {
  const [path, params] = location.hash.slice(1).split('?');
  if (!path || path === '/') return {page: 'library'};
  const id = path.match(/^\/story\/(\d{2})$/)?.[1];
  if (id) return {page: 'story', id};
  const page = path.replace(/^\//, '');
  return {page: Object.hasOwn(labels, page) && page !== 'library' ? page : 'missing', params: new URLSearchParams(params)};
}

function go(hash) { location.hash = hash.startsWith('#') ? hash : `#${hash}`; }

function empty(title, text, action = '<a class="button secondary" href="#/">返回故事书架</a>') {
  view.innerHTML = `<section class="empty-panel"><h1 class="section-heading">${escape(title)}</h1><p>${escape(text)}</p>${action}</section>`;
}

async function openStory(id, generation) {
  const meta = catalog.find(item => item.id === id);
  if (!meta) return empty('这篇故事找不到了', '可以回书架打开其他故事。');
  document.title = `${meta.title} · 词间来信`;
  const showAccess = () => {
    empty(meta.title, '这篇故事属于完整版。登录邮箱并输入有效授权码即可阅读。', '<button class="button primary" data-unlock type="button">登录 / 输入授权码</button><a class="text-link" href="#/">返回故事书架</a>');
    view.querySelector('[data-unlock]').addEventListener('click', account);
  };
  if (!meta.ready) return empty(meta.title, '这篇故事正在整理中。');
  if (isLocked(id)) return showAccess();
  view.innerHTML = '<div class="loading" role="status">正在打开故事…</div>';
  try {
    const payload = await request(`stories/${id}.json`);
    if (generation !== routeGeneration) return;
    teardown = mountReader(view, {...context, story: {...meta, ...payload}, meta});
  } catch (error) {
    if (generation !== routeGeneration) return;
    if (error.status === 401 || error.status === 403) { showAccess(); return; }
    empty('暂时无法打开故事', '请检查网络后重试。已缓存的试读内容可离线使用。', '<button class="button secondary" data-retry type="button">重试</button><a class="text-link" href="#/">返回故事书架</a>');
    view.querySelector('[data-retry]').addEventListener('click', () => openStory(id, generation));
  }
}

function render({keepScroll = false, keepFocus = false} = {}) {
  if (!appReady) return;
  teardown?.();
  teardown = null;
  current = parseRoute();
  const generation = ++routeGeneration;
  const focused = keepFocus ? document.activeElement?.id : null;
  const font = Number(state.settings.font);
  if (font >= 16 && font <= 24) view.style.setProperty('--reader-font-size', `${font}px`);
  else view.style.removeProperty('--reader-font-size');
  renderNavigation();
  if (!keepScroll) window.scrollTo(0, 0);
  document.title = current.page === 'library' ? '词间来信 · 在故事里记住单词' : `${labels[current.page] ?? '阅读'} · 词间来信`;
  const pageContext = {...context, tab: current.params?.get('tab') ?? null};
  switch (current.page) {
    case 'library': mountLibrary(view, pageContext, browsing); break;
    case 'story': openStory(current.id, generation); break;
    case 'words': teardown = mountWords(view, pageContext); break;
    case 'stats': teardown = mountStats(view, pageContext); break;
    case 'settings': mountSettings(view, pageContext); break;
    case 'guide': mountGuide(view, pageContext); break;
    case 'about': mountAbout(view, pageContext); break;
    default: empty('找不到这个页面', '返回书架继续学习。');
  }
  if (focused) document.getElementById(focused)?.focus({preventScroll: true});
  else if (!keepScroll) view.focus({preventScroll: true});
}

window.addEventListener('hashchange', () => render());
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installEvent = event; });
window.addEventListener('appinstalled', () => { installEvent = null; toast('词间来信已添加到主屏幕'); });
window.addEventListener('online', () => { if (hasLocalChanges) sync(); });
document.querySelector('.skip-link').addEventListener('click', event => { event.preventDefault(); view.focus(); });

async function start() {
  try {
    [catalog] = await Promise.all([request('data/catalog.json'), configureProfile()]);
    context = {catalog, getState: () => state, update, replace, icon, escape, speak, toast, go, url, cover: meta => cover(meta, url), trial, isLocked, install, account, ask, sync, profile, totalProgress};
    appReady = true;
    render();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register(url('sw.js')).catch(() => {});
  } catch {
    appReady = false;
    renderNavigation();
    empty('暂时无法加载书架', '请检查网络后重试。', '<button class="button secondary" data-reload type="button">重新加载</button>');
    view.querySelector('[data-reload]').addEventListener('click', () => location.reload());
  }
}

start();
