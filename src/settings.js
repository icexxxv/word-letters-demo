import { createState, importState, localDate, MAX_SNAPSHOT_BYTES, replaceState, serializeState } from './state.js';

export function saveBackup(state) {
  const file = new Blob([serializeState(state)], {type: 'application/json'});
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `词间来信-${localDate()}-学习备份.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function mountSettings(root, ctx) {
  const {getState, update, replace, ask, toast, escape, profile} = ctx;
  const state = getState();
  const row = (title, description, action, danger = false) => `<div class="settings-row${danger ? ' is-danger' : ''}"><div><strong>${title}</strong><p>${description}</p></div>${action}</div>`;
  const action = (label, name) => `<button type="button" class="button secondary" data-setting="${name}">${label}</button>`;
  const accountName = profile.user?.email ?? '未登录';
  const accountHint = profile.user?.pro ? '已解锁完整版。登录同一邮箱可恢复云同步记录。'
    : profile.user ? '邮箱已验证。输入购买时发放的授权码可解锁完整故事。'
    : profile.paid ? '登录邮箱并兑换授权码，解锁完整故事和云同步。'
    : '本机体验版，含试读故事与完整复习功能。';
  root.innerHTML = `
    <header class="page-top"><h1 class="section-heading">设置</h1><p class="page-lede">管理学习偏好、安装与数据备份。</p></header>
    <div class="settings-layout">
      <section class="settings-card"><h2>学习偏好</h2>
        <div class="settings-row"><div><label for="daily-goal">每日目标</label><p>每天计划学习的词数，5–200 个。</p></div><input type="number" id="daily-goal" value="${state.settings.goal}" min="5" max="200" step="1" inputmode="numeric"></div>
        <div class="settings-row"><div><label for="reading-font">正文字号</label><p>适用于五步学习的阅读正文。</p></div><select id="reading-font"><option value="">默认</option>${[16,18,20,22,24].map(size => `<option value="${size}"${Number(state.settings.font) === size ? ' selected' : ''}>${size} px</option>`).join('')}</select></div>
        ${row('添加到主屏幕', '从手机桌面直接打开词间来信。', action('查看方法', 'install'))}
      </section>
      <section class="settings-card"><h2>账户与同步</h2>
        ${profile.paid ? row(escape(accountName), accountHint, action(profile.user ? '管理账户' : '登录 / 解锁', 'account'))
        : row(escape(accountName), accountHint, '<a class="text-link" href="#/about">了解详情</a>')}
        ${profile.user?.pro ? row('云同步', '同步进度、生词与复习记录。', action('立即同步', 'sync')) : ''}
      </section>
      <section class="settings-card"><h2>学习备份</h2>
        ${row('导出 JSON', '下载进度、生词、复习及学习时长。', action('下载', 'export'))}
        ${row('导入 JSON', '将当前学习记录替换为备份文件。', action('选择文件', 'import'))}
        ${row('复制备份', '将备份内容复制到剪贴板。', action('复制', 'copy'))}
        <input type="file" id="backup-file" accept=".json,application/json" hidden>
      </section>
      <section class="settings-card"><h2>重置与帮助</h2>
        ${row('重置故事进度', '清除五步进度与阅读位置。', action('重置进度', 'reset-stories'), true)}
        ${row('重置全部学习数据', '清除进度、生词、学习记录和偏好。', action('重置全部', 'reset-all'), true)}
        ${row('使用说明', '查看五步学习、复习规则和数据来源。', '<a class="text-link" href="#/guide">打开说明</a>')}
      </section>
    </div>`;
  root.querySelector('#daily-goal').addEventListener('change', event => {
    const goal = Math.round(event.target.valueAsNumber);
    if (!Number.isFinite(goal) || goal < 5 || goal > 200) {
      event.target.value = getState().settings.goal;
      toast('每日目标可设为 5–200 个词');
      return;
    }
    update(current => { current.settings.goal = goal; });
    toast('每日目标已更新');
  });
  root.querySelector('#reading-font').addEventListener('change', event => {
    update(current => { current.settings.font = event.target.value ? Number(event.target.value) : null; });
    toast('正文字号已更新');
  });
  root.querySelector('#backup-file').addEventListener('change', async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_SNAPSHOT_BYTES) throw new Error(`备份文件超过 ${MAX_SNAPSHOT_BYTES / (1024 * 1024)} MB`);
      const restored = importState(await file.text());
      if (await ask('导入学习备份', '当前进度和生词会被备份中的记录替换。')) {
        replace(current => replaceState(current, restored));
        toast('学习备份已恢复');
      }
    } catch (error) { toast(`无法导入备份。${error.message}`); }
  });
  root.querySelectorAll('[data-setting]').forEach(button => button.addEventListener('click', async () => {
    const name = button.dataset.setting;
    if (name === 'install') return ctx.install();
    if (name === 'account') return ctx.account();
    if (name === 'sync') return ctx.sync(true);
    if (name === 'export') return saveBackup(getState());
    if (name === 'import') return root.querySelector('#backup-file').click();
    if (name === 'copy') {
      try { await navigator.clipboard.writeText(serializeState(getState())); toast('备份已复制'); }
      catch { toast('当前浏览器无法访问剪贴板，可下载备份文件。'); }
      return;
    }
    if (name === 'reset-stories' && await ask('重置故事进度', '五步进度与阅读位置将被清除，你的生词和学习时长会保留。')) {
      replace(current => replaceState(current, {...current, stories: {}, lastStory: null}));
      toast('故事进度已重置');
    }
    if (name === 'reset-all' && await ask('重置全部学习数据', '当前资料将被清空。已解锁的故事权限继续绑定在邮箱账户。')) {
      replace(current => replaceState(current, createState()));
      toast('学习数据已重置');
    }
  }));
}

export function mountGuide(root, ctx) {
  const steps = [
    ['阅读', '阅读完整英文故事，同时查看目标词的语境义。轻点单词可听发音和标记生词。'],
    ['中文填空', '看英文回忆中文，点一下显示释义。'],
    ['英文填空', '看中文提示回忆英文，点一下核对原词。'],
    ['单词表', '浏览词汇、音标和释义，点星标把难词存入生词本。'],
    ['手打单词', '根据释义、音标拼写单词。正确拼出后自动记录，退出后可接着练。']
  ];
  root.innerHTML = `
    <header class="page-top"><h1 class="section-heading">使用说明</h1><p class="page-lede">选一篇故事，按自己的节奏阅读和练习。</p></header>
    <div class="guide-layout">
      <section class="guide-card"><h2>故事学习五步</h2><ol>${steps.map(([label, text]) => `<li><strong>${label}</strong>　${text}</li>`).join('')}</ol></section>
      <section class="guide-card"><h2>复习生词</h2><p>在生词本搜索或按掌握度筛选，可快速抽查或优先复习困难词。标为已掌握后，复习间隔依次延长为 1、3、7、14、30、60、90 天；困难词次日再练。</p><p>学习统计显示每日用时和故事进度。生词本的复习概览可查看未来七天复习量和历史记录。</p><a class="text-link" href="#/words">打开生词本</a></section>
      <section class="guide-card"><h2>在手机上安装</h2><p>iPhone 上用 Safari 打开，点分享，选「添加到主屏幕」。Android 上用支持安装网页应用的浏览器打开，在菜单选择「安装应用」或「添加到主屏幕」。</p><p>系统英语语音是否可用取决于设备和浏览器。完整版故事需联网验证访问权限。</p><button type="button" class="button secondary" data-install>安装到手机</button></section>
      <section class="guide-card"><h2>保存学习记录</h2><p>进度默认保存在当前浏览器或主屏幕应用。可在设置下载 JSON 备份，换设备后导入。如果使用付费部署的已解锁账户，可用同一个邮箱恢复进度。</p><a class="text-link" href="#/settings">打开设置</a></section>
    </div>`;
  root.querySelector('[data-install]').addEventListener('click', ctx.install);
}

export function mountAbout(root, ctx) {
  const {escape, url, profile} = ctx;
  const credits = escape(url('assets/credits.txt'));
  const license = escape(url('licenses/LICENSE-ECDICT.txt'));
  const sources = escape(url('licenses/SOURCES.md'));
  root.innerHTML = `<header class="page-top"><h1 class="section-heading">关于与隐私</h1><p class="page-lede">词间来信用原创故事串联考研英语目标词。</p></header>
    <div class="guide-layout">
      <section class="guide-card"><h2>词汇与插图来源</h2><p>词库基于 ECDICT 考研标签、补充词频及考试词标记整理。故事中的释义按语境编写。</p><p><a class="text-link" href="https://github.com/skywind3000/ECDICT" target="_blank" rel="noopener">ECDICT</a> · <a class="text-link" href="${sources}" target="_blank" rel="noopener">词表来源说明</a> · <a class="text-link" href="${license}" target="_blank" rel="noopener">词库许可</a> · <a class="text-link" href="${credits}" target="_blank" rel="noopener">封面素材署名</a></p></section>
      <section class="guide-card"><h2>学习记录如何保存</h2><p>本机记录包括阅读进度、学习时长、收藏和复习结果。你可以导出备份或在设置中清除。</p>${profile.paid ? '<p>邮箱用于验证登录、识别故事访问权限。开启云同步后，学习记录与账户绑定。可向购买渠道中公示的运营方联系方式提出导出、删除等请求。</p>' : ''}<p>发音调用设备提供的语音服务，实际语音合成方式取决于设备和浏览器。</p></section>
    </div>`;
}
