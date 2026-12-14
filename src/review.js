import {
  addStudySeconds,
  localDate,
  priorityReviewBatch,
  quickReviewBatch,
  removeFavorite,
  reviewFavorite,
  totalProgress,
} from './state.js';

const mastery = {
  unmarked: '未标记',
  hard: '困难',
  learning: '学习中',
  mastered: '已掌握',
};
const reviewRatings = [
  { key: 'hard', label: '没想起来' },
  { key: 'learning', label: '有点印象' },
  { key: 'mastered', label: '记住了' },
];
const reviewTitles = {
  quick: '快速复习',
  hard: '重点复习',
  day: '按日期复习',
  word: '单词复习',
};
const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
const firstCalendarDate = '0001-01-01';
const lastCalendarDate = '9999-12-31';
const dateLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' });
const fullDateLabel = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
const timeLabel = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

function dateFromKey(date) {
  return new Date(`${date}T12:00:00`);
}

function shiftDay(key, offset) {
  const date = dateFromKey(key);
  date.setDate(date.getDate() + offset);
  return localDate(date);
}

function shiftMonth(key, offset) {
  const date = dateFromKey(key);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + offset);
  const end = new Date(date);
  end.setMonth(end.getMonth() + 1, 0);
  date.setDate(Math.min(day, end.getDate()));
  return localDate(date);
}

function limitCalendarDate(date) {
  if (date < firstCalendarDate) return firstCalendarDate;
  return date.length > lastCalendarDate.length ? lastCalendarDate : date;
}

function shortDate(key) {
  const [, month, day] = key.split('-');
  return `${Number(month)}/${Number(day)}`;
}

function favoriteStatus(favorite) {
  return Object.hasOwn(mastery, favorite.status) ? favorite.status : 'unmarked';
}

function favoriteList(state) {
  return Object.values(state.favorites ?? {});
}

function wordMeaning(favorite) {
  return [favorite.zh, favorite.gloss].filter((value, index, values) => value && values.indexOf(value) === index).join(' · ');
}

function statusTag(status) {
  const key = favoriteStatus({ status });
  return `<span class="rv-status" data-status="${key}">${mastery[key]}</span>`;
}

function normalizeSearch(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase().trim();
}

function makeReviewIndex(state) {
  const recorded = new Map();
  const scheduled = new Map();
  const favorites = favoriteList(state);
  for (const entry of state.reviewLog ?? []) {
    if (!recorded.has(entry.date)) recorded.set(entry.date, new Map());
    const day = recorded.get(entry.date);
    if (!day.has(entry.word)) day.set(entry.word, entry);
  }
  for (const favorite of favorites) {
    if (!favorite.due) continue;
    if (!scheduled.has(favorite.due)) scheduled.set(favorite.due, []);
    scheduled.get(favorite.due).push(favorite);
  }
  return { favorites, recorded, scheduled };
}

function renderForecast(index, today, selectedDate, ctx) {
  const dates = Array.from({ length: 7 }, (_, offset) => shiftDay(today, offset));
  const overdue = index.favorites.filter((favorite) => favorite.due && favorite.due < today).length;
  const unmarked = index.favorites.filter((favorite) => favoriteStatus(favorite) === 'unmarked').length;
  const counts = dates.map((date) => index.scheduled.get(date)?.length ?? 0);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const peak = Math.max(1, ...counts);
  return `<section class="rv-panel rv-forecast" aria-labelledby="rv-forecast-title">
    <div class="rv-panel-heading">
      <div><h3 id="rv-forecast-title">未来 7 日</h3><p>今天起预计到期 ${total} 词</p></div>
      ${ctx.icon('calendar', 21)}
    </div>
    <ol class="rv-forecast-days">
      ${dates.map((date, i) => `<li><button type="button" class="rv-forecast-day" data-action="forecast-date" data-date="${date}" aria-label="${fullDateLabel.format(dateFromKey(date))}，预计到期 ${counts[i]} 词" aria-pressed="${date === selectedDate}">
        <strong>${counts[i]}</strong><span class="rv-forecast-track" aria-hidden="true"><i style="--rv-bar:${counts[i] / peak * 100}%"></i></span>
        <span>${i === 0 ? '今天' : shortDate(date)}</span>
      </button></li>`).join('')}
    </ol>
    <p class="rv-forecast-note">已逾期 <strong>${overdue}</strong> 词<span aria-hidden="true"> · </span>待首次复习 <strong>${unmarked}</strong> 词</p>
  </section>`;
}

function renderMastery(favorites, ctx) {
  const counts = { unmarked: 0, hard: 0, learning: 0, mastered: 0 };
  for (const favorite of favorites) counts[favoriteStatus(favorite)]++;
  return `<section class="rv-panel rv-mastery" aria-labelledby="rv-mastery-title">
    <div class="rv-panel-heading">
      <div><h3 id="rv-mastery-title">掌握度分布</h3><p>已掌握 ${counts.mastered} / ${favorites.length} 词</p></div>
      ${ctx.icon('chart', 21)}
    </div>
    <ul class="rv-mastery-chart">
      ${['mastered', 'learning', 'hard', 'unmarked'].map((status) => {
        const percent = favorites.length ? counts[status] / favorites.length * 100 : 0;
        return `<li data-status="${status}"><span>${mastery[status]}</span><span class="rv-mastery-track" aria-hidden="true"><i style="--rv-bar:${percent}%"></i></span><span><strong>${counts[status]}</strong> 词</span></li>`;
      }).join('')}
    </ul>
  </section>`;
}

function renderCalendar(index, today, selectedDate, focusDate, ctx) {
  const month = focusDate.slice(0, 7);
  const first = `${month}-01`;
  const offset = (dateFromKey(first).getDay() + 6) % 7;
  const end = dateFromKey(first);
  end.setMonth(end.getMonth() + 1, 0);
  const length = end.getDate();
  const rows = Math.ceil((offset + length) / 7);
  const [year, monthNumber] = month.split('-');
  const cells = Array.from({ length: rows * 7 }, (_, i) => {
    const day = i - offset + 1;
    if (day < 1 || day > length) return '<td></td>';
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const reviewed = index.recorded.get(date)?.size ?? 0;
    const due = index.scheduled.get(date)?.length ?? 0;
    const info = [reviewed ? `已复习 ${reviewed} 词` : '', due ? `到期 ${due} 词` : ''].filter(Boolean).join('，');
    return `<td><button type="button" class="rv-calendar-day" data-action="calendar-date" data-date="${date}" tabindex="${date === focusDate ? 0 : -1}"
      aria-label="${fullDateLabel.format(dateFromKey(date))}${info ? `，${info}` : '，无记录'}" aria-pressed="${date === selectedDate}"${date === today ? ' aria-current="date"' : ''}>
      <span>${day}</span><span class="rv-day-dots" aria-hidden="true">${reviewed ? '<i data-kind="reviewed"></i>' : ''}${due ? '<i data-kind="due"></i>' : ''}</span>
    </button></td>`;
  });
  return `<div class="rv-calendar">
    <div class="rv-calendar-controls">
      <button type="button" class="rv-icon-button" data-action="previous-month" aria-label="上个月"${month === firstCalendarDate.slice(0, 7) ? ' disabled' : ''}>${ctx.icon('chevron-left', 20)}</button>
      <h4 id="rv-calendar-month">${Number(year)} 年 ${Number(monthNumber)} 月</h4>
      <button type="button" class="rv-icon-button" data-action="next-month" aria-label="下个月"${month === lastCalendarDate.slice(0, 7) ? ' disabled' : ''}>${ctx.icon('chevron-right', 20)}</button>
    </div>
    <table class="rv-calendar-table" aria-labelledby="rv-calendar-month" aria-describedby="rv-calendar-legend">
      <thead><tr>${weekdays.slice(1).concat(weekdays[0]).map((day) => `<th scope="col"><abbr title="星期${day}">${day}</abbr></th>`).join('')}</tr></thead>
      <tbody>${Array.from({ length: rows }, (_, i) => `<tr>${cells.slice(i * 7, i * 7 + 7).join('')}</tr>`).join('')}</tbody>
    </table>
    <div class="rv-calendar-legend" id="rv-calendar-legend"><span><i data-kind="reviewed"></i> 已复习</span><span><i data-kind="due"></i> 待复习</span></div>
    <div class="rv-date-controls">
      <label>选择日期 <input type="date" data-control="date" value="${selectedDate}" min="${firstCalendarDate}" max="${lastCalendarDate}"></label>
      <button type="button" class="rv-text-button" data-action="today">回到今天</button>
    </div>
  </div>`;
}

function renderDiary(index, selectedDate, stories, ctx) {
  const { escape, icon } = ctx;
  const reviewed = [...(index.recorded.get(selectedDate)?.values() ?? [])];
  const due = index.scheduled.get(selectedDate) ?? [];
  const liveWords = new Set(index.favorites.map((favorite) => favorite.word));
  const canReview = [...due, ...reviewed].some(({ word }) => liveWords.has(word));
  const rows = (entries) => `<ul class="rv-diary-words">${entries.map((entry) => `<li>
    <div><strong lang="en">${escape(entry.word)}</strong>${stories.has(entry.storyId) ? `<small>${escape(stories.get(entry.storyId).title)}</small>` : ''}</div>
    ${statusTag(entry.status)}<button type="button" class="rv-icon-button" data-action="audio" data-word="${escape(entry.word)}" aria-label="播放 ${escape(entry.word)} 的发音">${icon('volume', 17)}</button>
  </li>`).join('')}</ul>`;
  return `<div class="rv-diary">
    <div class="rv-diary-heading">
      <div><h4>${dateLabel.format(dateFromKey(selectedDate))}</h4><p>已复习 ${reviewed.length} 词 · 待复习 ${due.length} 词</p></div>
      ${canReview ? '<button type="button" class="rv-text-button" data-action="day-review">复习这天的词</button>' : ''}
    </div>
    ${due.length ? `<h5>待复习</h5>${rows(due)}` : ''}
    ${reviewed.length ? `<h5>复习记录</h5>${rows(reviewed)}` : ''}
    ${due.length || reviewed.length ? '' : `<div class="rv-diary-empty">${icon('calendar', 25)}<p>这天没有待复习单词或复习记录。</p></div>`}
  </div>`;
}

export function mountWords(root, ctx) {
  const { catalog, getState, update, icon, escape, speak, toast } = ctx;
  const stories = new Map(catalog.map((story) => [story.id, story]));
  const events = new AbortController();
  const { signal } = events;
  let query = '';
  let statusFilter = '';
  let storyFilter = '';
  let selectedDate = localDate();
  let focusDate = selectedDate;
  let session = null;
  let opener = null;
  let activeSince = null;
  let pendingMillis = 0;

  function syncReviewTime(continueSession = true) {
    const now = performance.now();
    if (activeSince !== null) pendingMillis += Math.max(0, now - activeSince);
    activeSince = continueSession && dialog.open && session?.step < session?.words.length && document.visibilityState === 'visible' ? now : null;
    const seconds = Math.floor(pendingMillis / 1000);
    if (!seconds) return;
    pendingMillis -= seconds * 1000;
    update((state) => { addStudySeconds(state, seconds); });
  }

  root.innerHTML = `<div class="rv-page rv-words">
    <header class="rv-page-header">
      <div><h1>生词本</h1><p>收藏在故事里遇见的词，按自己的节奏复习。</p></div>
      <button type="button" class="rv-text-button rv-overview-link" data-action="overview">${icon('calendar', 18)} 查看复习概览</button>
    </header>
    <section class="rv-review-intro" aria-labelledby="rv-start-title">
      <div class="rv-review-copy">
        <span class="rv-emblem" aria-hidden="true">${icon('bookmark', 25)}</span>
        <div><h2 id="rv-start-title">翻开生词本</h2><p data-role="review-note"></p></div>
      </div>
      <div class="rv-review-actions">
        <button type="button" class="button primary" data-action="quick-review">快速复习 ${icon('arrow-right', 17)}</button>
        <button type="button" class="button secondary" data-action="hard-review">重点复习</button>
      </div>
    </section>
    <section class="rv-collection" aria-labelledby="rv-collection-title">
      <div class="rv-section-heading"><h2 id="rv-collection-title" tabindex="-1">我的收藏</h2><p data-role="result-count" aria-live="polite"></p></div>
      <div class="rv-filters" role="search" aria-label="搜索生词本">
        <label class="rv-search">${icon('search', 19)}<span class="rv-sr-only">搜索单词、中文释义或故事</span><input type="search" data-control="search" placeholder="搜索单词、中文释义或故事" autocomplete="off"></label>
        <label class="rv-filter"><span>掌握度</span><select data-control="status"><option value="">全部</option>${Object.entries(mastery).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select></label>
        <label class="rv-filter"><span>来源故事</span><select data-control="story"></select></label>
      </div>
      <div data-role="favorites"></div>
    </section>
    <section class="rv-overview" aria-labelledby="rv-overview-title">
      <div class="rv-section-heading"><h2 id="rv-overview-title" tabindex="-1">复习概览</h2></div>
      <div class="rv-overview-grid" data-role="overview-charts"></div>
      <section class="rv-panel rv-calendar-panel" aria-labelledby="rv-calendar-title">
        <div class="rv-panel-heading"><div><h3 id="rv-calendar-title">复习日历</h3><p>选择日期，查看待复习单词和复习记录。</p></div></div>
        <p class="rv-sr-only" data-role="calendar-status" role="status"></p>
        <div class="rv-calendar-layout" data-role="calendar-layout"></div>
      </section>
    </section>
    <dialog class="rv-dialog" aria-labelledby="rv-dialog-title">
      <div class="rv-dialog-inner">
        <div class="rv-dialog-heading"><h2 id="rv-dialog-title"></h2><button type="button" class="rv-icon-button" data-action="close-review" aria-label="关闭复习">${icon('close', 22)}</button></div>
        <div data-role="card"></div>
      </div>
    </dialog>
  </div>`;

  const find = (role) => root.querySelector(`[data-role="${role}"]`);
  const dialog = root.querySelector('dialog');
  const storySelect = root.querySelector('[data-control="story"]');
  const overviewHeading = root.querySelector('#rv-overview-title');
  const collectionHeading = root.querySelector('#rv-collection-title');
  const dialogTitle = root.querySelector('#rv-dialog-title');
  const reviewButtons = root.querySelectorAll('[data-action="quick-review"], [data-action="hard-review"]');

  function renderFavorites() {
    const state = getState();
    const favorites = favoriteList(state);
    const sourceIds = new Set(favorites.map((favorite) => favorite.storyId).filter(Boolean));
    if (storyFilter && !sourceIds.has(storyFilter)) storyFilter = '';
    const options = [...sourceIds].map((id) => ({ id, title: stories.get(id)?.title ?? id }));
    const filterOptions = `<option value="">全部</option>${options.map(({ id, title }) => `<option value="${escape(id)}">${escape(title)}</option>`).join('')}`;
    if (storySelect.innerHTML !== filterOptions) storySelect.innerHTML = filterOptions;
    storySelect.value = storyFilter;
    const tokens = normalizeSearch(query).split(/\s+/).filter(Boolean);
    const filtered = favorites.filter((favorite) => {
      if (statusFilter && favoriteStatus(favorite) !== statusFilter) return false;
      if (storyFilter && favorite.storyId !== storyFilter) return false;
      if (!tokens.length) return true;
      const story = stories.get(favorite.storyId);
      const text = normalizeSearch([favorite.word, favorite.zh, favorite.gloss, story?.title, story?.id].join(' '));
      return tokens.every((token) => text.includes(token));
    }).sort((a, b) => (b.addedAt ?? b.updatedAt ?? '').localeCompare(a.addedAt ?? a.updatedAt ?? '') || a.word.localeCompare(b.word));

    for (const button of reviewButtons) button.disabled = !favorites.length;
    const today = localDate();
    const ready = favorites.filter((favorite) => !favorite.due || favorite.due <= today).length;
    find('review-note').textContent = favorites.length ? `${ready} 词待复习 · ${favorites.length} 词已收藏` : '先收藏几个单词，就可以开始第一轮复习。';
    find('result-count').textContent = tokens.length || statusFilter || storyFilter ? `显示 ${filtered.length} / ${favorites.length} 词` : `${favorites.length} 词`;
    if (!favorites.length) {
      find('favorites').innerHTML = `<div class="rv-empty"><span class="rv-emblem" aria-hidden="true">${icon('book-open', 24)}</span><h3>生词本还是空的</h3><p>阅读时点亮单词的书签，就能把它留在这里。</p><a href="#/" class="button secondary">去故事书架 ${icon('arrow-right', 16)}</a></div>`;
      return;
    }
    if (!filtered.length) {
      find('favorites').innerHTML = `<div class="rv-empty"><span class="rv-emblem" aria-hidden="true">${icon('search', 24)}</span><h3>没有匹配的单词</h3><p>换个关键词，或清除筛选看全部收藏。</p><button type="button" class="button secondary" data-action="clear-filters">清除筛选</button></div>`;
      return;
    }
    find('favorites').innerHTML = `<ul class="rv-favorite-list">${filtered.map((favorite) => {
      const word = escape(favorite.word);
      const story = stories.get(favorite.storyId);
      const status = favoriteStatus(favorite);
      return `<li class="rv-favorite">
        <div class="rv-favorite-main">
          <div class="rv-favorite-word"><h3 lang="en">${word}</h3><button type="button" class="rv-icon-button" data-action="audio" data-word="${word}" aria-label="播放 ${word} 的发音">${icon('volume', 18)}</button></div>
          ${favorite.ipa ? `<p class="rv-phonetic">${escape(favorite.ipa)}</p>` : ''}
          ${wordMeaning(favorite) ? `<p class="rv-meaning">${escape(wordMeaning(favorite))}</p>` : ''}
          ${story ? `<a class="rv-source" href="#/story/${encodeURIComponent(story.id)}">${icon('book-open', 15)} ${escape(story.title)}</a>` : ''}
        </div>
        <div class="rv-favorite-tools">
          <select class="rv-status-select" data-status="${status}" data-control="rate" data-word="${word}" aria-label="${word} 的掌握度">
            ${Object.entries(mastery).map(([key, label]) => `<option value="${key}"${key === status ? ' selected' : ''}${key === 'unmarked' ? ' disabled' : ''}>${label}</option>`).join('')}
          </select>
          <button type="button" class="rv-text-button" data-action="word-review" data-word="${word}" aria-label="复习 ${word}">复习</button>
          <button type="button" class="rv-icon-button rv-remove" data-action="remove" data-word="${word}" aria-label="移出收藏 ${word}" title="移出收藏">${icon('close', 18)}</button>
        </div>
      </li>`;
    }).join('')}</ul>`;
  }

  function renderOverview(restore = '') {
    const index = makeReviewIndex(getState());
    const today = localDate();
    find('overview-charts').innerHTML = renderForecast(index, today, selectedDate, ctx) + renderMastery(index.favorites, ctx);
    find('calendar-layout').innerHTML = renderCalendar(index, today, selectedDate, focusDate, ctx) + renderDiary(index, selectedDate, stories, ctx);
    const calendarFocus = root.querySelector('.rv-calendar-day[tabindex="0"]');
    const status = find('calendar-status');
    if (restore === 'previous-month' || restore === 'next-month') {
      const button = root.querySelector(`[data-action="${restore}"]`);
      status.textContent = root.querySelector('#rv-calendar-month').textContent;
      (button.disabled ? calendarFocus : button).focus();
      return;
    }
    const reviewed = index.recorded.get(selectedDate)?.size ?? 0;
    const due = index.scheduled.get(selectedDate)?.length ?? 0;
    const announcement = `${fullDateLabel.format(dateFromKey(selectedDate))}，已复习 ${reviewed} 词，待复习 ${due} 词`;
    if (status.textContent !== announcement) status.textContent = announcement;
    if (restore === 'date-input') root.querySelector('[data-control="date"]').focus();
    else if (restore === 'calendar-date') calendarFocus.focus();
  }

  function refresh() {
    renderFavorites();
    renderOverview();
  }

  function selectDate(date, restore = 'calendar-date') {
    const parsed = dateFromKey(date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || localDate(parsed) !== date) return;
    selectedDate = date;
    focusDate = date;
    renderOverview(restore);
  }

  function restoreOpener() {
    syncReviewTime(false);
    session = null;
    const action = opener?.dataset.action;
    const replacement = [...root.querySelectorAll('button[data-action]')].find((button) => button.dataset.action === action && button.dataset.word === opener?.dataset.word);
    const anchor = opener?.isConnected ? opener : replacement;
    (anchor && !anchor.disabled ? anchor : collectionHeading).focus();
    opener = null;
  }

  function renderCard(focus = '') {
    if (!session) return;
    const card = find('card');
    const favorite = session.words[session.step];
    if (!favorite) {
      card.innerHTML = `<div class="rv-session-summary"><span class="rv-emblem" aria-hidden="true">${icon('check', 25)}</span><h3>完成这一轮复习</h3>
        <p>共复习 ${session.words.length} 词，已更新复习日期。</p>
        <ul>${reviewRatings.map(({ key }) => `<li>${statusTag(key)}<strong>${session.ratings[key]} 词</strong></li>`).join('')}</ul>
        <button type="button" class="button primary" data-action="close-review" data-role="done">完成</button>
      </div>`;
      find('done').focus();
      return;
    }
    const { word, ipa, storyId } = favorite;
    const story = stories.get(storyId);
    card.innerHTML = `<div class="rv-session-progress"><span>第 ${session.step + 1} / ${session.words.length} 词</span><progress value="${session.step}" max="${session.words.length}" aria-label="本轮复习完成进度"></progress></div>
      <div class="rv-flashcard">
        <div class="rv-flashcard-word"><h3 lang="en" tabindex="-1">${escape(word)}</h3><button type="button" class="rv-icon-button" data-action="audio" data-word="${escape(word)}" aria-label="播放 ${escape(word)} 的发音">${icon('volume', 21)}</button></div>
        ${ipa ? `<p class="rv-phonetic">${escape(ipa)}</p>` : ''}
        ${session.revealed ? `<p class="rv-answer" data-role="meaning" tabindex="-1">${escape(wordMeaning(favorite) || '这个单词暂无释义。')}</p>${story ? `<p class="rv-flashcard-source">${icon('book-open', 15)} ${escape(story.title)}</p>` : ''}` : '<p class="rv-recall">先试着回想它的意思。</p>'}
      </div>
      ${session.revealed ? `<div class="rv-ratings" role="group" aria-label="刚才记得怎么样">${reviewRatings.map(({ key, label }) => `<button type="button" class="rv-rating" data-status="${key}" data-action="rate-review">${label}</button>`).join('')}</div>` : '<button type="button" class="button primary rv-reveal" data-action="reveal">查看释义</button>'}`;
    if (focus === 'meaning') find('meaning')?.focus();
    if (focus === 'word') card.querySelector('h3')?.focus();
  }

  function openReview(mode, words, button) {
    const favorites = getState().favorites ?? {};
    const queue = [...new Set(words.map(({ word }) => word))].map((word) => favorites[word]).filter(Boolean);
    if (!queue.length) {
      toast('暂时没有可复习的单词');
      return;
    }
    opener = button;
    session = { words: queue, step: 0, revealed: false, ratings: { hard: 0, learning: 0, mastered: 0 } };
    dialogTitle.textContent = reviewTitles[mode];
    renderCard();
    dialog.showModal();
    syncReviewTime();
    find('card').querySelector('h3')?.focus();
  }

  function rateFavorite(word, status) {
    update((state) => { reviewFavorite(state, word, status); });
    refresh();
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action, word, date, status } = button.dataset;
    switch (action) {
      case 'overview':
        overviewHeading.focus();
        break;
      case 'audio':
        speak(word);
        break;
      case 'clear-filters':
        query = statusFilter = storyFilter = '';
        root.querySelector('[data-control="status"]').value = '';
        const search = root.querySelector('[data-control="search"]');
        search.value = '';
        renderFavorites();
        search.focus();
        break;
      case 'remove': {
        const adjacent = button.closest('.rv-favorite');
        const nextWord = (adjacent.nextElementSibling ?? adjacent.previousElementSibling)?.querySelector('[data-action="remove"]')?.dataset.word;
        update((state) => { removeFavorite(state, word); });
        refresh();
        const nextButton = [...root.querySelectorAll('[data-action="remove"]')].find((candidate) => candidate.dataset.word === nextWord);
        (nextButton ?? collectionHeading).focus();
        toast('已移出生词本');
        break;
      }
      case 'quick-review':
        openReview('quick', quickReviewBatch(getState()), button);
        break;
      case 'hard-review':
        openReview('hard', priorityReviewBatch(getState()), button);
        break;
      case 'word-review': {
        const favorite = getState().favorites?.[word];
        if (favorite) openReview('word', [favorite], button);
        break;
      }
      case 'day-review': {
        const index = makeReviewIndex(getState());
        const reviewed = index.recorded.get(selectedDate);
        openReview('day', [...(index.scheduled.get(selectedDate) ?? []), ...(reviewed?.values() ?? [])], button);
        break;
      }
      case 'forecast-date':
      case 'calendar-date':
        selectDate(date);
        break;
      case 'previous-month':
      case 'next-month':
        focusDate = shiftMonth(focusDate, action === 'previous-month' ? -1 : 1);
        renderOverview(action);
        break;
      case 'today':
        selectDate(localDate());
        break;
      case 'reveal':
        session.revealed = true;
        renderCard('meaning');
        break;
      case 'rate-review':
        if (!session?.revealed) break;
        rateFavorite(session.words[session.step].word, status);
        session.ratings[status]++;
        session.step++;
        session.revealed = false;
        syncReviewTime();
        renderCard('word');
        break;
      case 'close-review':
        dialog.close();
        break;
    }
  }, { signal });

  root.addEventListener('input', (event) => {
    if (event.target.dataset.control !== 'search') return;
    query = event.target.value;
    renderFavorites();
  }, { signal });

  root.addEventListener('change', (event) => {
    const { control, word } = event.target.dataset;
    const { value } = event.target;
    switch (control) {
      case 'story':
        storyFilter = value;
        renderFavorites();
        break;
      case 'status':
        statusFilter = value;
        renderFavorites();
        break;
      case 'date':
        if (event.target.validity.valid && value) selectDate(value, 'date-input');
        break;
      case 'rate': {
        rateFavorite(word, value);
        const control = [...root.querySelectorAll('[data-control="rate"]')].find((candidate) => candidate.dataset.word === word);
        (control ?? collectionHeading).focus();
        toast(`已标记为${mastery[value]}`);
        break;
      }
    }
  }, { signal });

  root.addEventListener('keydown', (event) => {
    const date = event.target.dataset.date;
    if (event.target.dataset.action !== 'calendar-date') return;
    const column = (dateFromKey(date).getDay() + 6) % 7;
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -column, End: 6 - column };
    if (Object.hasOwn(offsets, event.key)) focusDate = limitCalendarDate(shiftDay(date, offsets[event.key]));
    else if (event.key === 'PageUp' || event.key === 'PageDown') focusDate = limitCalendarDate(shiftMonth(date, event.key === 'PageUp' ? -1 : 1));
    else return;
    event.preventDefault();
    if (focusDate.slice(0, 7) === date.slice(0, 7)) {
      const next = root.querySelector(`.rv-calendar-day[data-date="${focusDate}"]`);
      event.target.tabIndex = -1;
      next.tabIndex = 0;
      next.focus();
    } else renderOverview('calendar-date');
  }, { signal });

  dialog.addEventListener('close', restoreOpener, { signal });
  document.addEventListener('visibilitychange', () => syncReviewTime(), { signal });
  window.addEventListener('pagehide', () => syncReviewTime(false), { signal });
  window.addEventListener('pageshow', () => syncReviewTime(), { signal });
  refresh();
  const initialFocus = ctx.tab === 'overview' ? requestAnimationFrame(() => overviewHeading.focus()) : 0;
  return () => {
    cancelAnimationFrame(initialFocus);
    syncReviewTime(false);
    events.abort();
    if (dialog.open) dialog.close();
  };
}

function duration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours) return `${hours} 小时 ${minutes % 60} 分钟`;
  if (minutes) return `${minutes} 分 ${seconds % 60} 秒`;
  return `${seconds} 秒`;
}

function renderTimeTrend(state, today, range, icon) {
  const days = Array.from({ length: range }, (_, i) => shiftDay(today, i - range + 1));
  const seconds = days.map((day) => state.secondsByDate?.[day] ?? 0);
  const total = seconds.reduce((sum, amount) => sum + amount, 0);
  const active = seconds.filter((amount) => amount > 0).length;
  const maxMinutes = Math.max(1, Math.ceil(Math.max(...seconds) / 60));
  const scale = Math.ceil(maxMinutes / 5) * 5;
  return `<div class="rv-panel-heading rv-time-heading">
    <div><h2 id="rv-time-title">学习时长</h2><p>最近 ${range} 天 · ${shortDate(days[0])}–${shortDate(today)}</p></div>
    <div class="rv-range" role="group" aria-label="学习时长统计范围">
      <button type="button" data-range="7" aria-pressed="${range === 7}">7 天</button>
      <button type="button" data-range="30" aria-pressed="${range === 30}">30 天</button>
    </div>
  </div>
  <dl class="rv-time-totals">
    <div><dt>累计时长</dt><dd>${duration(total)}</dd></div><div><dt>学习天数</dt><dd>${active} 天</dd></div>
    <div><dt>日均时长</dt><dd>${duration(Math.round(total / range))}</dd></div>
  </dl>
  ${total ? `<figure class="rv-time-figure" aria-label="每天的学习时长">
    <div class="rv-time-scale" aria-hidden="true"><span>${scale} 分</span><span>${timeLabel.format(scale / 2)} 分</span><span>0</span></div>
    <div class="rv-time-plot">
      <ol class="rv-time-bars ${range === 30 ? 'rv-time-bars-long' : ''}">${days.map((day, i) => `<li${day === today ? ' data-today="true"' : ''}>
        <span class="rv-sr-only">${dateLabel.format(dateFromKey(day))}，${duration(seconds[i])}</span>
        <span class="rv-time-bar" aria-hidden="true" title="${shortDate(day)} · ${duration(seconds[i])}" style="--rv-bar:${seconds[i] / (scale * 60) * 100}%;--rv-min:${seconds[i] ? '3px' : '0px'}"></span>
        ${(range === 7 || i === 0 || i === 7 || i === 14 || i === 21 || i === 29) ? `<small aria-hidden="true">${shortDate(day)}</small>` : ''}
      </li>`).join('')}</ol>
    </div>
  </figure>` : `<div class="rv-time-empty">${icon('clock', 25)}<p>这段时间还没有学习记录。</p></div>`}`;
}

export function mountStats(root, ctx) {
  const { catalog, getState, icon, escape } = ctx;
  const events = new AbortController();
  let range = 7;
  const state = getState();
  const today = localDate();
  const goal = state.settings?.goal ?? 20;
  const studied = state.studyWordsByDate?.[today]?.length ?? 0;
  const remaining = Math.max(0, goal - studied);
  const progress = catalog.map((story) => ({ ...story, percent: totalProgress(state.stories?.[story.id], story.wordCount) }));
  const completed = progress.filter(({ percent }) => percent >= 100).length;
  const current = catalog.find(({ id }) => id === state.lastStory);

  root.innerHTML = `<div class="rv-page rv-stats">
    <header class="rv-page-header"><div><h1>学习统计</h1><p>回看学习时长、故事进度和每日目标。</p></div></header>
    <div class="rv-stats-grid">
      <section class="rv-panel rv-goal" aria-labelledby="rv-goal-title">
        <div class="rv-panel-heading"><div><h2 id="rv-goal-title">今日目标</h2><p>${dateLabel.format(dateFromKey(today))}</p></div><span class="rv-emblem" aria-hidden="true">${icon('check', 23)}</span></div>
        <p class="rv-goal-value"><strong>${studied}</strong><span> / ${goal} 词</span></p>
        <progress value="${Math.min(studied, goal)}" max="${goal}" aria-label="今日单词目标进度"></progress>
        <p class="rv-goal-caption">${remaining ? `再学习 ${remaining} 个词，即可完成目标。` : '今天的学习目标已完成。'}</p>
        <div class="rv-goal-links"><a class="rv-text-button" href="${current ? `#/story/${encodeURIComponent(current.id)}` : '#/'}">${current ? '继续阅读' : '去故事书架'} ${icon('arrow-right', 16)}</a><a href="#/settings" class="rv-text-button">调整目标</a></div>
      </section>
      <section class="rv-panel rv-time" aria-labelledby="rv-time-title"></section>
    </div>
    <section class="rv-panel rv-stories" aria-labelledby="rv-stories-title">
      <div class="rv-panel-heading"><div><h2 id="rv-stories-title">故事进度</h2><p>已完成 ${completed} / ${catalog.length} 篇</p></div>${icon('book-open', 22)}</div>
      ${progress.length ? `<ul class="rv-story-list">${progress.map(({ id, title, category, percent }) => `<li>
        <a href="#/story/${encodeURIComponent(id)}" class="rv-story-title"><strong>${escape(title)}</strong>${category ? `<small>${escape(category)}</small>` : ''}</a>
        <div class="rv-story-progress"><progress value="${percent}" max="100" aria-label="${escape(title)}的学习进度"></progress><span>${percent}%</span></div>
        <a href="#/story/${encodeURIComponent(id)}" class="rv-icon-button" aria-label="打开${escape(title)}">${icon('arrow-right', 18)}</a>
      </li>`).join('')}</ul>` : `<div class="rv-time-empty">${icon('book-open', 24)}<p>故事入库后，学习进度会显示在这里。</p></div>`}
    </section>
  </div>`;
  const trend = root.querySelector('.rv-time');
  trend.innerHTML = renderTimeTrend(state, today, range, icon);
  trend.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-range]');
    if (!button || Number(button.dataset.range) === range) return;
    range = Number(button.dataset.range);
    trend.innerHTML = renderTimeTrend(getState(), localDate(), range, icon);
    trend.querySelector(`[data-range="${range}"]`).focus();
  }, { signal: events.signal });
  return () => events.abort();
}
