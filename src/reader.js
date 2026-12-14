import {
  addStudySeconds,
  ensureStory,
  normalizeWord,
  progressSteps,
  recordStudy,
  removeFavorite,
  setFavorite,
  totalProgress,
} from './state.js';

const steps = [
  {label: '通读故事', key: 'read', icon: 'book-open'},
  {label: '揭晓中文', key: 'zh', icon: 'eye'},
  {label: '回想英文', key: 'en', icon: 'refresh'},
  {label: '词汇清单', key: 'list', icon: 'list'},
  {label: '手写拼词', key: 'spelling', icon: 'keyboard'},
];
const initialProgress = {read: 0, zhRevealed: [], enRevealed: [], listDone: false, spelled: [], spellingCursor: 0, scrollFraction: 0};
const pageSize = 10;
const sessions = new WeakMap();

const inRange = (value, max) => Math.min(max, Math.max(0, Number.isInteger(value) ? value : 0));
const ratio = value => Math.max(0, Math.min(1, Number(value) || 0));

export function mountReader(root, ctx) {
  sessions.get(root)?.();
  const {story = {}, meta = {}, escape, icon, getState, update, speak, go} = ctx;
  const storyId = meta.id ?? story.id;
  const title = meta.title || story.title || '故事研读';
  const subtitle = story.englishTitle || meta.englishTitle || '';
  const words = [];
  const wordIndices = new Map();
  for (const entry of story.words ?? []) {
    const lemma = normalizeWord(entry?.word);
    if (!lemma || wordIndices.has(lemma)) continue;
    wordIndices.set(lemma, words.length);
    words.push({...entry, lemma});
  }
  const paragraphs = (story.paragraphs ?? []).filter(paragraph => paragraph?.segments?.length);
  const cover = ctx.cover?.(meta);
  const savedStory = () => getState().stories?.[storyId] ?? initialProgress;
  const eligible = Boolean(storyId && (paragraphs.length || words.length));
  const lastPage = Math.max(0, Math.ceil(words.length / pageSize) - 1);
  const lastWord = Math.max(0, words.length - 1);
  const saved = savedStory();
  const firstPage = revealed => {
    const next = words.findIndex(entry => !revealed.includes(entry.lemma));
    return next < 0 ? 0 : Math.floor(next / pageSize);
  };
  const pages = {1: firstPage(saved.zhRevealed), 2: firstPage(saved.enRevealed), 3: 0};
  let step = inRange(saved.step, steps.length - 1);
  let cursor = inRange(saved.spellingCursor, lastWord);
  let paused = Boolean(saved.paused);
  let finished = false;
  let inlineChinese = true;
  let roomier = false;
  let destroyed = false;
  let foreground = document.hasFocus();
  let pageLive = true;
  let activeSince = null;
  let pendingMillis = 0;
  let readingPosition = ratio(saved.scrollFraction);
  let readingProgress = ratio(saved.read);
  let lastScrollY = 0;
  let restoring = false;
  let scrollFrame = 0;
  let restoreFrame = 0;
  let scrollTimer = 0;
  let clock = 0;
  let wordDialogTrigger = null;
  let dialogWord = null;
  const listeners = new AbortController();
  const events = {signal: listeners.signal};

  const button = (label, action, {symbol, style = 'secondary', attributes = ''} = {}) => `
    <button type="button" class="button ${style}" data-reader-action="${action}" ${attributes}>
      ${symbol ? icon(symbol, 17) : ''}<span>${label}</span>
    </button>`;

  root.innerHTML = `<div class="reader" data-reader>
    <a class="reader-back" href="#/" data-reader-action="leave">${icon('arrow-left', 17)}<span>返回书架</span></a>
    <header class="reader-header${cover?.image ? ' reader-header--cover' : ''}">
      <div class="reader-header-copy">
        ${storyId || meta.category ? `<p class="reader-kicker">${storyId ? `第 ${escape(storyId)} 封来信` : ''}${storyId && meta.category ? '<span aria-hidden="true">·</span>' : ''}${meta.category ? escape(meta.category) : ''}</p>` : ''}
        <h1>${escape(title)}</h1>
        ${subtitle ? `<p class="reader-subtitle" lang="en">${escape(subtitle)}</p>` : ''}
        ${eligible ? `<div class="reader-meta">
          ${words.length ? `<span>${icon('bookmark', 15)}${words.length} 个目标词</span>` : ''}
          ${story.readingMinutes > 0 ? `<span>${icon('clock', 15)}约 ${Math.round(story.readingMinutes)} 分钟阅读</span>` : ''}
          <button type="button" class="reader-pause" data-reader-action="pause">${icon('pause', 15)}<span>暂停学习</span></button>
        </div>` : ''}
      </div>
      ${cover?.image ? `<img class="reader-cover" src="${escape(cover.image)}" alt=""${cover.position ? ` style="object-position:${escape(cover.position)}"` : ''}>` : ''}
    </header>
    <div class="reader-sequence" data-reader-sequence></div>
    <section class="reader-stage" data-reader-stage></section>
    <dialog class="reader-dialog" data-reader-dialog aria-labelledby="reader-dialog-word"></dialog>
    <div class="reader-sr-only" data-reader-status role="status" aria-live="polite" aria-atomic="true"></div>
  </div>`;

  const view = root.querySelector('[data-reader]');
  const sequence = view.querySelector('[data-reader-sequence]');
  const stage = view.querySelector('[data-reader-stage]');
  const dialog = view.querySelector('[data-reader-dialog]');
  const status = view.querySelector('[data-reader-status]');
  const pauseControl = view.querySelector('[data-reader-action="pause"]');
  const isCurrent = () => !destroyed && sessions.get(root) === teardown && root.contains(view);
  const canUpdate = () => eligible && isCurrent();
  const change = mutate => {
    if (!canUpdate()) return;
    update(state => mutate(ensureStory(state, storyId), state));
  };
  const percent = () => totalProgress(savedStory(), words);
  const active = () => canUpdate() && view.isConnected && foreground && pageLive && document.visibilityState === 'visible' && !paused && !finished;

  function finishInterval(now = performance.now()) {
    if (activeSince === null) return;
    pendingMillis += Math.max(0, now - activeSince);
    activeSince = null;
  }

  function syncClock() {
    const now = performance.now();
    finishInterval(now);
    const seconds = Math.floor(pendingMillis / 1000);
    if (seconds && canUpdate()) {
      pendingMillis -= seconds * 1000;
      update(state => addStudySeconds(state, seconds));
    }
    if (active()) activeSince = now;
  }

  function saveReading() {
    clearTimeout(scrollTimer);
    scrollTimer = 0;
    if (!canUpdate()) return;
    const progress = savedStory();
    if (Math.abs(ratio(progress.scrollFraction) - readingPosition) < 0.001 && ratio(progress.read) >= readingProgress) return;
    change(current => {
      current.scrollFraction = readingPosition;
      current.read = Math.max(ratio(current.read), readingProgress);
    });
    renderSequence();
  }

  function captureReadingScroll() {
    if (step !== 0 || paused || finished || restoring || !active()) return;
    const manuscript = stage.querySelector('[data-reader-manuscript]');
    if (!manuscript) return;
    const currentY = window.scrollY;
    if (currentY === lastScrollY) return;
    lastScrollY = currentY;
    const rect = manuscript.getBoundingClientRect();
    const toolbar = stage.querySelector('.reader-reading-tools');
    const toolbarBottom = Math.max(0, toolbar.getBoundingClientRect().bottom);
    const mobileNav = document.querySelector('#mobile-nav');
    const viewportBottom = mobileNav?.getBoundingClientRect().top || window.innerHeight;
    const position = ratio((toolbarBottom - rect.top) / Math.max(1, rect.height));
    const lastVisible = ratio((Math.min(viewportBottom, window.innerHeight) - rect.top) / Math.max(1, rect.height));
    readingPosition = position;
    readingProgress = Math.max(readingProgress, lastVisible);
    if (!scrollTimer) scrollTimer = window.setTimeout(saveReading, 550);
  }

  function onScroll() {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = 0;
      captureReadingScroll();
    });
  }

  function restoreReading() {
    if (!(step === 0 && readingPosition > 0 && !paused && !finished)) return;
    restoring = true;
    window.cancelAnimationFrame(restoreFrame);
    restoreFrame = window.requestAnimationFrame(() => {
      if (isCurrent() && step === 0 && !paused && !finished) {
        const manuscript = stage.querySelector('[data-reader-manuscript]');
        if (manuscript) {
          const rect = manuscript.getBoundingClientRect();
          const toolbar = stage.querySelector('.reader-reading-tools');
          const top = window.scrollY + rect.top + rect.height * readingPosition - toolbar.offsetHeight;
          window.scrollTo({top, behavior: 'instant'});
        }
      }
      lastScrollY = window.scrollY;
      restoreFrame = window.requestAnimationFrame(() => { restoring = false; });
    });
  }

  function renderSequence() {
    sequence.hidden = !eligible || paused || finished;
    if (sequence.hidden) return;
    const progress = progressSteps(savedStory(), words);
    const total = percent();
    if (!sequence.firstElementChild) {
      sequence.innerHTML = `<div class="reader-overall">
        <div class="reader-overall-label"><span>本篇进度</span><strong data-reader-percent></strong></div>
        <progress max="100" value="0" aria-label="本篇进度"></progress>
      </div>
      <div class="reader-tabs" role="tablist" aria-label="五步学习">${steps.map((item, index) => `
        <button type="button" class="reader-tab" id="reader-step-${index}" role="tab" aria-controls="reader-stage-panel" data-reader-action="step" data-index="${index}">
          <span class="reader-tab-number" aria-hidden="true" data-reader-step-number></span>
          <span class="reader-tab-copy"><span>${item.label}</span><small data-reader-step-progress></small></span>
        </button>`).join('')}</div>`;
    }
    sequence.querySelector('[data-reader-percent]').textContent = `${total}%`;
    sequence.querySelector('progress').value = total;
    sequence.querySelectorAll('[role="tab"]').forEach((tab, index) => {
      const result = progress[steps[index].key];
      tab.setAttribute('aria-selected', String(step === index));
      tab.tabIndex = step === index ? 0 : -1;
      tab.classList.toggle('reader-tab--done', result === 100);
      const number = tab.querySelector('[data-reader-step-number]');
      const numberMarkup = result === 100 ? icon('check', 15) : String(index + 1);
      if (number.dataset.complete !== String(result === 100)) {
        number.innerHTML = numberMarkup;
        number.dataset.complete = String(result === 100);
      }
      tab.querySelector('[data-reader-step-progress]').textContent = `${result}%`;
    });
  }

  function stageHeader(description, count = '') {
    const item = steps[step];
    return `<header class="reader-stage-header">
      <div class="reader-stage-icon" aria-hidden="true">${icon(item.icon, 22)}</div>
      <div class="reader-stage-heading"><h2 tabindex="-1" data-reader-heading>${item.label}</h2>
      <p>${description}</p></div>
      ${count ? `<span class="reader-stage-count">${count}</span>` : ''}
    </header>`;
  }

  function stageFooter(label, action, {symbol = 'arrow-right'} = {}) {
    return `<footer class="reader-stage-footer">${button(label, action, {symbol, style: 'primary'})}</footer>`;
  }

  function readingText() {
    return paragraphs.map(paragraph => `<p>${paragraph.segments.map(segment => {
      if (typeof segment === 'string') return escape(segment);
      const text = escape(segment?.text ?? segment?.word ?? '');
      const index = wordIndices.get(normalizeWord(segment?.word));
      if (index === undefined) return text;
      const entry = words[index];
      const gloss = segment.gloss || entry.gloss || '';
      return `<button type="button" class="reader-target" data-reader-action="inline-word" data-index="${index}" data-spoken="${text}" data-gloss="${escape(gloss || entry.zh || '')}" aria-haspopup="dialog" lang="en">${text}</button>${gloss ? `<span class="reader-inline-zh" lang="zh-Hans">（${escape(gloss)}）</span>` : ''}`;
    }).join('')}</p>`).join('');
  }

  function renderReading() {
    if (!paragraphs.length) return `${stageHeader('正文暂无内容。')}${stageFooter('进入揭晓中文', 'continue')}`;
    const fontSize = Number.parseFloat(getState().settings?.font);
    const styles = fontSize >= 16 && fontSize <= 24 ? ` style="--reader-user-font:${fontSize}px"` : '';
    return `${stageHeader('读完这封来信。点按英文词可听发音、查看完整释义。')}
      <div class="reader-reading-tools" role="group" aria-label="阅读设置">
        ${button(inlineChinese ? '隐藏释义' : '显示释义', 'bilingual', {symbol: 'eye', attributes: `aria-pressed="${inlineChinese}"`})}
        ${button('舒展阅读', 'roomier', {symbol: 'book-open', attributes: `aria-pressed="${roomier}"`})}
        <button type="button" class="icon-button reader-icon-button reader-reading-pause" data-reader-action="pause" aria-label="暂停学习" title="暂停学习">${icon('pause', 17)}</button>
      </div>
      <article class="reader-manuscript" data-reader-manuscript${styles}>${readingText()}</article>
      ${stageFooter('读完了，进入揭晓中文', 'continue')}`;
  }

  function pageWords() {
    const page = pages[step];
    return words.slice(page * pageSize, (page + 1) * pageSize);
  }

  function pagination() {
    if (!lastPage) return '';
    const page = pages[step];
    const previousDisabled = page === 0 ? 'disabled' : '';
    const nextDisabled = page === lastPage ? 'disabled' : '';
    return `<nav class="reader-pagination" aria-label="词汇分页">
      ${button('上一页', 'previous-page', {symbol: 'chevron-left', attributes: previousDisabled})}
      <span>${page * pageSize + 1}–${Math.min((page + 1) * pageSize, words.length)} / ${words.length}</span>
      ${button('下一页', 'next-page', {symbol: 'chevron-right', attributes: nextDisabled})}
    </nav>`;
  }

  function speakButton(entry, index) {
    return `<button type="button" class="icon-button reader-icon-button" data-reader-action="speak" data-index="${index}" aria-label="播放 ${escape(entry.word)} 的发音" title="播放发音">${icon('volume', 19)}</button>`;
  }

  function renderReveal() {
    const zhStep = step === 1;
    const reveals = new Set(zhStep ? savedStory().zhRevealed : savedStory().enRevealed);
    const count = words.filter(entry => reveals.has(entry.lemma)).length;
    const description = zhStep
      ? '释义已隐藏。先回想这个词在句中的意思，再点按英文词揭开中文。'
      : '英文词已收起。根据括号里的提示回想原词，再点按提示核对。';
    const label = zhStep ? '进入回想英文' : '进入词汇清单';
    if (!paragraphs.length || !words.length) return `${stageHeader('这篇来信暂无目标词。')}${stageFooter(label, 'continue')}`;
    const text = paragraphs.map(paragraph => `<p>${paragraph.segments.map(segment => {
      if (typeof segment === 'string') return escape(segment);
      const index = wordIndices.get(normalizeWord(segment?.word));
      if (index === undefined) return escape(segment?.text ?? '');
      const entry = words[index];
      const gloss = escape(segment.gloss || entry.gloss || entry.zh || '暂无释义');
      const revealed = reveals.has(entry.lemma);
      if (zhStep) {
        return `<span class="reader-reveal-wrap"><button type="button" class="reader-target" data-reader-action="${revealed ? 'speak' : 'reveal'}" data-index="${index}"${revealed ? ` aria-label="播放 ${escape(entry.word)} 的发音" aria-expanded="true"` : ` aria-expanded="false" aria-label="揭开 ${escape(entry.word)} 的中文释义"`} lang="en">${escape(segment.text)}</button>${revealed ? `<span class="reader-revealed-zh" tabindex="-1" data-reader-answer="${index}" lang="zh-Hans">（${gloss}）</span>` : ''}</span>`;
      }
      return revealed
        ? `<span class="reader-reveal-wrap"><button type="button" class="reader-target reader-surface" data-reader-action="speak" data-index="${index}" aria-label="播放 ${escape(entry.word)} 的发音" lang="en">${escape(segment.text)}</button><span class="reader-inline-zh" lang="zh-Hans">（${gloss}）</span></span>`
        : `<span class="reader-reveal-wrap"><button type="button" class="reader-clue" data-reader-action="reveal" data-index="${index}" aria-label="根据中文提示核对英文单词" lang="zh-Hans">（${gloss}）</button></span>`;
    }).join('')}</p>`).join('');
    return `${stageHeader(description, `已揭晓 ${count} / ${words.length}`)}
      <article class="reader-manuscript reader-manuscript--reveal" data-reader-manuscript>${text}</article>
      ${stageFooter(label, 'continue')}`;
  }

  function isFavorite(entry) {
    return Object.hasOwn(getState().favorites ?? {}, entry.lemma);
  }

  function favoriteLabel(entry, favorite) {
    return `${favorite ? '取消收藏' : '收藏'} ${entry.word}`;
  }

  function favoriteButton(entry, index, withLabel = false) {
    const favorite = isFavorite(entry);
    const label = favoriteLabel(entry, favorite);
    return `<button type="button" class="${withLabel ? 'button secondary' : 'icon-button reader-icon-button'} reader-favorite${favorite ? ' reader-favorite--saved' : ''}" data-reader-action="favorite" data-index="${index}" aria-pressed="${favorite}" aria-label="${escape(label)}" title="${escape(label)}">${icon('star', 19)}${withLabel ? `<span data-reader-favorite-text>${favorite ? '已收藏' : '收藏'}</span>` : ''}</button>`;
  }

  function displayIpa(ipa) {
    if (!ipa) return '';
    return /^[\/\[]/.test(ipa) ? ipa : `/${ipa}/`;
  }

  function renderList() {
    if (!words.length) return `${stageHeader('这篇来信暂无目标词。')}${stageFooter('进入手写拼词', 'continue')}`;
    const listDone = savedStory().listDone;
    const showFinish = pages[step] === lastPage || listDone;
    return `${stageHeader('核对语境义和词典义，收藏想再复习的词。', `${words.length} 个目标词`)}
      <ul class="reader-word-list">${pageWords().map(entry => {
        const index = wordIndices.get(entry.lemma);
        return `<li class="reader-word-row">
          <div class="reader-word-copy">
            <div class="reader-word-heading"><h3 lang="en">${escape(entry.word)}</h3>${entry.ipa ? `<span class="reader-ipa">${escape(displayIpa(entry.ipa))}</span>` : ''}</div>
            ${entry.gloss || entry.zh ? `<p>${escape(entry.gloss || entry.zh)}</p>` : ''}
            ${entry.gloss && entry.zh && entry.zh !== entry.gloss ? `<p class="reader-word-definition">${escape(entry.zh)}</p>` : ''}
          </div>
          <div class="reader-word-actions">${speakButton(entry, index)}${favoriteButton(entry, index)}</div>
        </li>`;
      }).join('')}</ul>
      ${pagination()}
      ${showFinish ? stageFooter(listDone ? '进入手写拼词' : '看完清单，开始拼写', 'continue') : ''}`;
  }

  function spellingNavigation(hasNext, correct) {
    return `<nav class="reader-pagination reader-spelling-nav" aria-label="拼写进度">
      ${button('上一个', 'previous-spelling', {symbol: 'chevron-left', attributes: cursor === 0 ? 'disabled' : ''})}
      <span>第 ${cursor + 1} / ${words.length} 词</span>
      ${button('下一个', 'next-spelling', {symbol: 'chevron-right', style: correct && hasNext ? 'primary' : 'secondary', attributes: hasNext ? '' : 'disabled'})}
    </nav>`;
  }

  function renderSpelling() {
    if (!words.length) return `${stageHeader('这篇来信暂无可拼写的目标词。')}${stageFooter('返回书架', 'leave', {symbol: 'arrow-left'})}`;
    const entry = words[cursor];
    const spelled = new Set(savedStory().spelled);
    const count = words.filter(word => spelled.has(word.lemma)).length;
    const correct = spelled.has(entry.lemma);
    const ready = percent() === 100;
    const nextIncomplete = words.some(word => !spelled.has(word.lemma) && word !== entry);
    const hasNext = cursor < lastWord || nextIncomplete;
    return `${stageHeader('看中文释义，输入对应的英文单词。', `已拼对 ${count} / ${words.length}`)}
      <div class="reader-spelling-card">
        <p class="reader-spelling-prompt">${escape(entry.gloss || entry.zh || '暂无释义')}</p>
        ${entry.gloss && entry.zh && entry.gloss !== entry.zh ? `<p class="reader-spelling-definition">${escape(entry.zh)}</p>` : ''}
        ${correct ? `<div class="reader-spelling-success" tabindex="-1" data-reader-spelling-result>
          ${icon('check', 20)}<span>拼写正确</span><strong lang="en">${escape(entry.word)}</strong>${speakButton(entry, cursor)}
        </div>` : `<form class="reader-spelling-form" data-reader-spelling-form>
          <label for="reader-spelling-answer">英文拼写</label>
          <div class="reader-spelling-controls">
            <input id="reader-spelling-answer" name="answer" type="text" placeholder="输入英文单词" aria-describedby="reader-spelling-feedback" lang="en" maxlength="128" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
            <button class="button primary" type="submit">${icon('check', 17)}<span>检查拼写</span></button>
          </div>
          <p id="reader-spelling-feedback" class="reader-spelling-feedback" aria-live="polite" aria-atomic="true"></p>
        </form>`}
      </div>
      ${spellingNavigation(hasNext, correct)}
      ${ready ? stageFooter('完成本篇学习', 'finish', {symbol: 'check'}) : ''}
      ${count === words.length && !ready ? '<p class="reader-completion-note">拼写已完成。可以从上方切换到还有进度的步骤。</p>' : ''}`;
  }

  function renderInterstitial() {
    if (!eligible) return `<div class="reader-interstitial">${icon('book-open', 30)}<h2 data-reader-heading tabindex="-1">暂无故事内容</h2><p>这封来信暂时无法阅读。</p>${button('返回书架', 'leave', {symbol: 'arrow-left', style: 'primary'})}</div>`;
    if (finished) return `<div class="reader-interstitial">${icon('check', 30)}<h2 data-reader-heading tabindex="-1">本篇学习已完成</h2>${words.length ? `<p>你已经走完了五个步骤，拼对了 ${words.length} 个目标词。</p>` : ''}${button('返回书架', 'leave', {symbol: 'arrow-left', style: 'primary'})}</div>`;
    return `<div class="reader-interstitial">${icon('bookmark', 30)}<h2 data-reader-heading tabindex="-1">进度已保存</h2><p>继续学习时，将回到「${steps[step].label}」。</p><div class="reader-interstitial-actions">
      ${button('继续学习', 'resume', {symbol: 'play', style: 'primary'})}${button('返回书架', 'leave', {symbol: 'arrow-left'})}
    </div></div>`;
  }

  function renderStage() {
    const showStep = eligible && !paused && !finished;
    stage.id = 'reader-stage-panel';
    stage.classList.toggle('reader-stage--bilingual', inlineChinese);
    stage.classList.toggle('reader-stage--roomier', roomier);
    stage.classList.toggle('reader-stage--interstitial', !showStep);
    if (showStep) {
      stage.setAttribute('role', 'tabpanel');
      stage.setAttribute('aria-labelledby', `reader-step-${step}`);
      stage.innerHTML = [renderReading, renderReveal, renderReveal, renderList, renderSpelling][step]();
    } else {
      stage.removeAttribute('role');
      stage.removeAttribute('aria-labelledby');
      stage.innerHTML = renderInterstitial();
    }
    if (pauseControl) pauseControl.hidden = !showStep;
  }

  function render() {
    renderSequence();
    renderStage();
  }

  function focusHeading(scroll = true) {
    const heading = stage.querySelector('[data-reader-heading]');
    heading?.focus({preventScroll: true});
    if (scroll) stage.scrollIntoView({block: 'start', behavior: 'instant'});
  }

  function activateStep(index, {markRead = false, markList = false, fromTabs = false} = {}) {
    if (paused || finished || index === step || !steps[index]) return;
    captureReadingScroll();
    saveReading();
    syncClock();
    closeWordDialog(false);
    step = index;
    if (markRead && paragraphs.length) readingProgress = 1;
    change(progress => {
      progress.step = step;
      if (markRead && paragraphs.length) progress.read = 1;
      if (markList && words.length) progress.listDone = true;
    });
    render();
    if (fromTabs) {
      sequence.querySelector(`[data-index="${step}"]`)?.focus({preventScroll: true});
    } else {
      focusHeading();
    }
    lastScrollY = window.scrollY;
    restoreReading();
  }

  function flipPage(direction) {
    if (!(step in pages)) return;
    const next = inRange(pages[step] + direction, lastPage);
    if (pages[step] === next) return;
    pages[step] = next;
    renderStage();
    focusHeading();
  }

  function revealWord(entry, index) {
    if (step !== 1 && step !== 2) return;
    const field = step === 1 ? 'zhRevealed' : 'enRevealed';
    if (savedStory()[field].includes(entry.lemma)) return;
    change((progress, state) => {
      if (!progress[field].includes(entry.lemma)) progress[field].push(entry.lemma);
      recordStudy(state, entry.word);
    });
    render();
    const replacement = stage.querySelector(`.reader-revealed-zh[data-reader-answer="${index}"], .reader-surface[data-index="${index}"]`);
    replacement?.focus({preventScroll: true});
  }

  function playWord(entry, spoken = entry.word) {
    change((_, state) => recordStudy(state, entry.word));
    speak(spoken);
  }

  function toggleFavorite(entry, index) {
    const favorite = !isFavorite(entry);
    const gloss = dialogWord?.index === index ? dialogWord.gloss : entry.gloss;
    change((_, state) => {
      if (favorite) setFavorite(state, {...entry, gloss, storyId});
      else removeFavorite(state, entry.word);
    });
    const label = favoriteLabel(entry, favorite);
    view.querySelectorAll(`[data-reader-action="favorite"][data-index="${index}"]`).forEach(control => {
      control.classList.toggle('reader-favorite--saved', favorite);
      control.setAttribute('aria-pressed', String(favorite));
      control.setAttribute('aria-label', label);
      control.title = label;
      const text = control.querySelector('[data-reader-favorite-text]');
      if (text) text.textContent = favorite ? '已收藏' : '收藏';
    });
    status.textContent = `${entry.word}${favorite ? ' 已收藏' : ' 已取消收藏'}`;
  }

  function openWordDialog(entry, index, trigger) {
    if (step !== 0) return;
    const gloss = trigger.dataset.gloss || entry.gloss;
    wordDialogTrigger = trigger;
    dialogWord = {index, gloss};
    dialog.innerHTML = `<div class="reader-dialog-body">
      <button type="button" class="icon-button reader-icon-button reader-dialog-close" data-reader-action="close-dialog" aria-label="关闭词义" autofocus>${icon('x', 20)}</button>
      <h2 id="reader-dialog-word" lang="en">${escape(entry.word)}</h2>
      ${entry.ipa ? `<p class="reader-ipa">${escape(displayIpa(entry.ipa))}</p>` : ''}
      ${gloss || entry.zh ? `<p>${escape(gloss || entry.zh)}</p>` : ''}
      ${gloss && entry.zh && gloss !== entry.zh ? `<p class="reader-word-definition">${escape(entry.zh)}</p>` : ''}
      <div class="reader-dialog-actions">
        ${button('听发音', 'speak', {symbol: 'volume', attributes: `data-index="${index}"`})}
        ${favoriteButton(entry, index, true)}
      </div>
    </div>`;
    if (!dialog.open) dialog.showModal();
    playWord(entry, trigger.dataset.spoken || entry.word);
  }

  function closeWordDialog(restoreFocus = true) {
    if (!dialog.open) return;
    const trigger = wordDialogTrigger;
    wordDialogTrigger = null;
    dialogWord = null;
    dialog.close();
    if (restoreFocus && trigger?.isConnected) trigger.focus({preventScroll: true});
  }

  function moveCursor(direction) {
    if (step !== 4 || !words.length) return;
    let index = cursor + direction;
    if (index > lastWord) {
      const spelled = savedStory().spelled;
      index = words.findIndex((entry, position) => position !== cursor && !spelled.includes(entry.lemma));
    }
    if (!words[index]) return;
    cursor = index;
    change(progress => { progress.spellingCursor = cursor; });
    renderStage();
    const input = stage.querySelector('#reader-spelling-answer');
    const success = stage.querySelector('[data-reader-spelling-result]');
    input?.focus({preventScroll: true});
    success?.focus({preventScroll: true});
  }

  function submitSpelling(event) {
    if (!event.target.matches('[data-reader-spelling-form]')) return;
    event.preventDefault();
    if (!canUpdate() || paused || finished || step !== 4) return;
    const entry = words[cursor];
    const input = event.target.elements.namedItem('answer');
    const feedback = event.target.querySelector('#reader-spelling-feedback');
    if (!entry || !input || !feedback) return;
    if (normalizeWord(input.value) !== entry.lemma) {
      input.setAttribute('aria-invalid', 'true');
      feedback.textContent = input.value.trim() ? '拼写还不正确，再检查一下字母和顺序。' : '请先输入英文单词。';
      input.focus({preventScroll: true});
      input.select();
      return;
    }
    change((progress, state) => {
      if (!progress.spelled.includes(entry.lemma)) progress.spelled.push(entry.lemma);
      progress.spellingCursor = cursor;
      recordStudy(state, entry.word);
    });
    render();
    stage.querySelector('[data-reader-spelling-result]')?.focus({preventScroll: true});
  }

  function pause() {
    if (paused || finished) return;
    captureReadingScroll();
    saveReading();
    paused = true;
    syncClock();
    change(progress => { progress.paused = true; });
    render();
    focusHeading();
  }

  function resume() {
    if (!paused) return;
    paused = false;
    change(progress => { progress.paused = false; });
    render();
    focusHeading();
    restoreReading();
    syncClock();
  }

  function finish() {
    if (step !== 4 || percent() !== 100 || finished) return;
    finished = true;
    syncClock();
    render();
    focusHeading();
  }

  function handleClick(event) {
    if (!isCurrent()) return;
    if (event.target === dialog) {
      closeWordDialog();
      return;
    }
    const control = event.target.closest('[data-reader-action]');
    if (!control || !view.contains(control) || control.disabled) return;
    const action = control.dataset.readerAction;
    if (action === 'leave') {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      teardown();
      go('#/');
      return;
    }
    if (!eligible || ((paused || finished) && action !== 'resume')) return;
    const index = Number(control.dataset.index);
    const word = words[index];
    switch (action) {
      case 'step': activateStep(index, {fromTabs: true}); break;
      case 'continue': activateStep(step + 1, {markRead: step === 0, markList: step === 3}); break;
      case 'previous-page': flipPage(-1); break;
      case 'next-page': flipPage(1); break;
      case 'previous-spelling': moveCursor(-1); break;
      case 'next-spelling': moveCursor(1); break;
      case 'reveal': if (word) revealWord(word, index); break;
      case 'inline-word': if (word) openWordDialog(word, index, control); break;
      case 'close-dialog': closeWordDialog(); break;
      case 'speak': if (word) playWord(word); break;
      case 'favorite': if (word) toggleFavorite(word, index); break;
      case 'pause': pause(); break;
      case 'resume': resume(); break;
      case 'finish': finish(); break;
      case 'bilingual':
        syncClock();
        inlineChinese = !inlineChinese;
        stage.classList.toggle('reader-stage--bilingual', inlineChinese);
        control.setAttribute('aria-pressed', String(inlineChinese));
        {
          const label = control.querySelector('span');
          if (label) label.textContent = inlineChinese ? '隐藏释义' : '显示释义';
        }
        break;
      case 'roomier':
        syncClock();
        roomier = !roomier;
        stage.classList.toggle('reader-stage--roomier', roomier);
        control.setAttribute('aria-pressed', String(roomier));
        break;
    }
  }

  function handleTabKeys(event) {
    if (!isCurrent() || !event.target.matches('[role="tab"]')) return;
    const index = Number(event.target.dataset.index);
    const next = {'ArrowLeft': (index + steps.length - 1) % steps.length, 'ArrowRight': (index + 1) % steps.length, 'Home': 0, 'End': steps.length - 1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    sequence.querySelector(`[data-index="${next}"]`)?.focus({preventScroll: true});
  }

  function flush() {
    saveReading();
    syncClock();
  }

  function teardown() {
    if (destroyed) return;
    captureReadingScroll();
    pageLive = false;
    flush();
    destroyed = true;
    listeners.abort();
    window.clearInterval(clock);
    window.clearTimeout(scrollTimer);
    window.cancelAnimationFrame(scrollFrame);
    window.cancelAnimationFrame(restoreFrame);
    closeWordDialog(false);
    if (sessions.get(root) === teardown) sessions.delete(root);
  }

  sessions.set(root, teardown);
  if (eligible && getState().lastStory !== storyId) {
    change((_, state) => { state.lastStory = storyId; });
  }
  render();
  view.addEventListener('click', handleClick, events);
  view.addEventListener('keydown', handleTabKeys, events);
  view.addEventListener('submit', submitSpelling, events);
  view.addEventListener('input', event => {
    if (!event.target.matches('#reader-spelling-answer[aria-invalid]')) return;
    event.target.removeAttribute('aria-invalid');
    stage.querySelector('#reader-spelling-feedback').textContent = '';
  }, events);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    closeWordDialog();
  }, events);
  if (eligible) {
    lastScrollY = window.scrollY;
    restoreReading();
    window.addEventListener('scroll', onScroll, {...events, passive: true});
    window.addEventListener('blur', () => { foreground = false; flush(); }, events);
    window.addEventListener('focus', () => { foreground = true; syncClock(); }, events);
    document.addEventListener('visibilitychange', () => { foreground = document.hasFocus(); flush(); }, events);
    window.addEventListener('pagehide', () => { pageLive = false; flush(); }, events);
    window.addEventListener('pageshow', () => { pageLive = true; foreground = document.hasFocus(); syncClock(); }, events);
    clock = window.setInterval(syncClock, 15000);
    syncClock();
  }
  return teardown;
}
