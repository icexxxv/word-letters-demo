import { localDate, totalProgress } from './state.js';

const covers = {
  '01': ['lighthouse.webp', '50% 47%'],
  '02': ['mountains.webp', '50% 50%'],
  '03': ['science.webp', '50% 52%'],
  '04': ['garden.webp', '50% 54%'],
  '05': ['train.webp', '50% 58%']
};
const categoryCovers = {
  悬疑: ['library.webp', '50% 50%'], 冒险: ['mountains.webp', '50% 48%'], 成长: ['city.webp', '50% 50%'],
  治愈: ['garden.webp', '50% 53%'], 科幻: ['science.webp', '50% 50%']
};

export function cover(meta, url) {
  const [file, position] = covers[meta?.id] ?? categoryCovers[meta?.category] ?? ['library.webp', '50% 50%'];
  return {image: url(`assets/${file}`), position};
}

export function mountLibrary(root, ctx, browsing) {
  const {catalog, escape, icon, getState, url, isLocked} = ctx;
  const state = getState();
  const first = catalog.find(meta => meta.ready && !isLocked(meta.id));
  const latest = catalog.find(meta => meta.id === state.lastStory && meta.ready && !isLocked(meta.id));
  const featured = latest ?? first;
  const art = cover(featured, url);
  const categories = ['全部', ...new Set(catalog.map(meta => meta.category))];
  const today = state.studyWordsByDate[localDate()]?.length ?? 0;
  const completed = catalog.filter(meta => totalProgress(state.stories[meta.id], meta.wordCount) === 100).length;
  const favorites = Object.keys(state.favorites).length;
  const publishedCount = catalog.filter(meta => meta.ready).length;
  const wordCount = catalog.filter(meta => meta.ready).reduce((total, meta) => total + meta.wordCount, 0);
  const link = featured ? `#/story/${featured.id}` : '#/';
  const metric = (glyph, value, text, target = '#/stats') => `<a class="metric" href="${target}"><span class="metric-icon">${icon(glyph, 17)}</span><span class="metric-text"><strong>${value}</strong><span>${text}</span></span></a>`;
  root.innerHTML = `
    <section class="library-hero" aria-labelledby="home-heading">
      <div class="hero-copy">
        <p class="hero-label">${icon('feather', 15)} 考研英语 · 故事词汇</p>
        <h1 id="home-heading">把单词<br><em>读进故事里。</em></h1>
        <p>${publishedCount} 篇原创中文故事，${wordCount.toLocaleString('zh-CN')} 个目标词。在情节中读懂词义，再用填空、拼写和复习记牢。</p>
        <div class="hero-actions">
          ${featured ? `<a class="button primary" href="${link}">${icon('book-open', 17)} ${latest ? '继续阅读' : '开始第一篇'} ${icon('arrow-right', 15)}</a>` : ''}
          <a class="hero-guide" href="#/guide">五步学习法 ${icon('chevron-right', 14)}</a>
        </div>
      </div>
      <figure class="hero-art">
        <img src="${escape(art.image)}" alt="" fetchpriority="high" width="1920" height="1120" style="object-position:${featured?.id === '01' ? '50% 30%' : art.position}">
        ${featured ? `<figcaption class="hero-caption"><span class="chapter-no">Chapter ${featured.id}</span><strong><a href="${link}">${escape(featured.title)}</a></strong></figcaption>` : ''}
      </figure>
    </section>
    <section class="library-metrics" aria-label="学习概况">
      ${metric('target', `${today} / ${state.settings.goal}`, '今日学习目标')}
      ${metric('book-open', `${completed} / ${publishedCount}`, '已学完故事')}
      ${metric('bookmark', favorites, '收藏生词', '#/words')}
      <a class="metric action-metric" href="#/words?tab=overview"><span class="metric-icon">${icon('calendar', 17)}</span><span class="metric-text"><strong>安排复习</strong><span>查看今日待复习</span></span>${icon('chevron-right', 16)}</a>
    </section>
    <section class="shelf" aria-labelledby="shelf-heading">
      <header class="shelf-heading"><div><h2 id="shelf-heading" class="section-heading">故事书架</h2><p>选一篇感兴趣的故事，从阅读开始。</p></div>
        <label class="shelf-search search-box">${icon('search', 17)}<span class="sr-only">搜索故事</span><input id="story-search" type="search" placeholder="搜索故事、题材" value="${escape(browsing.query)}"></label>
      </header>
      <div class="shelf-toolbar"><div class="category-tabs" aria-label="故事题材">
        ${categories.map(category => `<button class="category-button" type="button" data-category="${escape(category)}" aria-pressed="${category === browsing.category}">${escape(category)}</button>`).join('')}
      </div><span class="shelf-results" aria-live="polite"></span></div>
      <div class="story-grid"></div><div class="more-wrap"><button class="button secondary" type="button" data-more>显示更多故事 ${icon('chevron-down', 16)}</button></div>
    </section>
    <footer class="home-footer"><span>词间来信 · 考研英语故事词汇</span><div><a href="#/guide">使用说明</a><a href="#/about">关于与隐私</a></div></footer>`;
  const grid = root.querySelector('.story-grid');
  const results = root.querySelector('.shelf-results');
  const more = root.querySelector('[data-more]');
  const search = root.querySelector('#story-search');
  const tabs = root.querySelector('.category-tabs');
  function card(meta) {
    const locked = isLocked(meta.id);
    const art = cover(meta, url);
    const progress = totalProgress(getState().stories[meta.id], meta.wordCount);
    const badge = !meta.ready ? '整理中' : locked ? '完整版' : ctx.profile?.paid && ctx.trial(meta.id) ? '可试读' : '';
    return `<a class="story-card" href="#/story/${meta.id}" aria-label="${escape(meta.title)}，${escape(meta.category)}，${meta.wordCount} 个目标词${locked ? '，需要解锁' : ''}">
      <div class="card-cover"><img src="${escape(art.image)}" alt="" loading="lazy" width="700" height="350" style="object-position:${art.position}">
        ${badge ? `<span class="card-status">${locked ? icon('lock', 11) : ''}${badge}</span>` : ''}<span class="card-no" aria-hidden="true">${meta.id}</span></div>
      <div class="card-body"><span class="card-kicker">${escape(meta.category)}</span><h3 class="card-title">${escape(meta.title)}</h3>
        <p class="card-description">${escape(meta.description)}</p>
        <div class="card-footer"><span>${icon('book-open', 13)} ${meta.wordCount} 词</span>${meta.readingMinutes ? `<span>${icon('clock', 13)} ${meta.readingMinutes} 分钟</span>` : ''}
          ${icon(locked ? 'lock' : 'arrow-right', 15).replace('class="icon"', 'class="icon card-arrow"')}</div>
        ${progress ? `<div class="card-progress" aria-label="学习进度 ${progress}%" style="--story-progress:${progress}%"><i></i></div>` : ''}
      </div></a>`;
  }
  function redraw() {
    const query = browsing.query.trim().toLowerCase();
    const match = catalog.filter(meta => (browsing.category === '全部' || meta.category === browsing.category) &&
      (!query || `${meta.id} ${meta.title} ${meta.englishTitle ?? ''} ${meta.description} ${meta.category}`.toLowerCase().includes(query)));
    results.textContent = `${match.length} 篇故事`;
    grid.classList.toggle('empty-panel', !match.length);
    grid.innerHTML = match.length ? match.slice(0, browsing.limit).map(card).join('') : '<h3>没有找到相关故事</h3><p>试试别的关键词或题材。</p>';
    more.parentElement.hidden = match.length <= browsing.limit;
  }
  search.addEventListener('input', () => { browsing.query = search.value; browsing.limit = 9; redraw(); });
  tabs.addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    browsing.category = button.dataset.category;
    browsing.limit = 9;
    for (const tab of tabs.querySelectorAll('button')) tab.setAttribute('aria-pressed', String(tab === button));
    redraw();
  });
  more.addEventListener('click', () => { browsing.limit += 9; redraw(); });
  redraw();
}
