function splitList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  return value.split(/[、,，]/u).map((part) => part.trim()).filter(Boolean);
}

function normalizeEntry(raw) {
  const digit = Number(raw.digit ?? raw['対象数字']);
  const variantsText = raw.readingVariants ?? raw['読み・表記バリエーション'] ?? '';
  const scene = raw.anxietyScene ?? raw['不安を感じる具体的な場面と理由'] ?? '';
  const firstVariant = Array.isArray(variantsText) ? variantsText[0] : String(variantsText).split(/[、,，]/u)[0].replace(/（.*$/u, '').trim();
  const rawTitle = raw.title ?? raw['名前'] ?? firstVariant ?? raw.id ?? raw['資料ID'];
  const keywords = raw.searchKeywords ?? raw['検索キーワード'] ?? [];
  const source = raw.sourceTitle ?? raw['出典タイトル・媒体名'] ?? '';
  return {
    id: raw.id ?? raw['資料ID'] ?? `NUM${digit}-000`,
    digit,
    readingVariants: Array.isArray(variantsText) ? variantsText : variantsText ? [String(variantsText)] : [],
    categoryTag: raw.categoryTag ?? raw['分類タグ'] ?? '',
    genre: raw.genre ?? raw['ジャンル'] ?? '',
    title: rawTitle,
    dictionaryGloss: raw.dictionaryGloss ?? raw['辞典の語釈案'] ?? '',
    anxietyScene: scene,
    reason: raw.reason ?? '',
    status: raw.status ?? raw['資料の「生死・時間軸」ステータス'] ?? raw['生死・時間軸ステータス'] ?? '',
    searchKeywords: splitList(keywords),
    sourceTitle: source,
    mediaName: raw.mediaName ?? '',
    referenceUrl: raw.referenceUrl ?? raw['参照URL'] ?? '',
    collectedAt: raw.collectedAt ?? raw['収集日'] ?? '',
    image: raw.image ?? raw['写真'] ?? '',
    imageKind: raw.imageKind ?? (raw['ビジュアル種類'] === '生成SVGイラスト' ? 'svg' : /\.svg(?:$|\?)/iu.test(raw.image ?? raw['写真'] ?? '') ? 'svg' : ''),
    photoCaptionMemo: raw.photoCaptionMemo ?? raw['写真キャプション／撮影メモ'] ?? `撮影メモ案：${scene.split('。')[0]}。`
  };
}

async function startArchive() {
  let entries;
  try {
    let rawEntries = window.NUMBER_ARCHIVE_RAW;
    if (!Array.isArray(rawEntries)) {
      const response = await fetch('archive_data.json');
      if (!response.ok) throw new Error(`データを読み込めませんでした (${response.status})`);
      rawEntries = await response.json();
    }
    entries = rawEntries.map(normalizeEntry);
  } catch (error) {
    const grid = document.querySelector('#entries-grid');
    grid.hidden = true;
    const message = document.createElement('p');
    message.className = 'load-error';
    message.textContent = '資料データを読み込めませんでした。ローカルサーバーからページを開いてください。';
    grid.after(message);
    return;
  }

  const grid = document.querySelector('#entries-grid');
  const searchInput = document.querySelector('#search-input');
  const categoryFilter = document.querySelector('#category-filter');
  const genreFilter = document.querySelector('#genre-filter');
  const statusFilter = document.querySelector('#status-filter');
  const resultCount = document.querySelector('#result-count');
  const emptyState = document.querySelector('#empty-state');
  const activeFilterRow = document.querySelector('#active-filter-row');
  const detailDialog = document.querySelector('#detail-dialog');
  const detailContent = document.querySelector('#detail-content');
  const viewSwitch = document.querySelector('#view-switch');
  const numberPanel = document.querySelector('#number-panel');
  const facetPanel = document.querySelector('#facet-panel');
  const facetGuidance = document.querySelector('#facet-guidance');
  const facetIndex = document.querySelector('#facet-index');
  const facetTagRow = document.querySelector('#facet-tag-row');
  const indexHeading = document.querySelector('#number-heading');
  const indexNote = document.querySelector('#index-note');
  document.querySelector('#filter-form').addEventListener('submit', (event) => event.preventDefault());

  const state = { view: 'number', digit: 'all', query: '', category: '', genre: '', status: '', page: 0 };
  const pageSize = 6;
  const pageTurner = document.querySelector('#page-turner');
  const pagePrev = document.querySelector('#page-prev');
  const pageNext = document.querySelector('#page-next');
  const pageNumber = document.querySelector('#page-number');
  const readingChapter = document.querySelector('#reading-chapter');
  const readingFolio = document.querySelector('#reading-folio');
  const unique = (field) => [...new Set(entries.map((entry) => entry[field]))].sort((a, b) => a.localeCompare(b, 'ja'));

  function fillOptions(select, values) {
    values.forEach((value) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      select.append(option);
    });
  }
  fillOptions(categoryFilter, unique('categoryTag'));
  fillOptions(genreFilter, unique('genre'));
  fillOptions(statusFilter, unique('status'));
  document.querySelector('#hero-total').textContent = String(entries.length);

  const genreDescriptions = new Map([
    ['①民俗・文化・歴史', '言葉の由来、忌避、節目の記憶'],
    ['②デザイン・空間・生活ルール', '番号の配置や、日常に定着した運用'],
    ['③心理学・認知科学・教育', '計算、判断、学びに現れる認知'],
    ['④ネット上の生の声', 'オンラインで共有・反復される受け止め']
  ]);
  const statusOrder = [
    '古くから残る定説',
    '制度・空間に定着',
    '現代のネット・SNSで流通',
    '一時的・個人的な感覚'
  ];
  const statusDescriptions = new Map([
    ['古くから残る定説', '言い伝えや慣習として積み重なった意味'],
    ['制度・空間に定着', '建物や表示、生活ルールに現れる状態'],
    ['現代のネット・SNSで流通', 'オンラインで共有される現在の感覚'],
    ['一時的・個人的な感覚', '経験や状況によって変わる受け止め']
  ]);

  function renderView() {
    document.querySelectorAll('.view-choice').forEach((button) => {
      const active = button.dataset.view === state.view;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    numberPanel.hidden = state.view !== 'number';
    facetPanel.hidden = state.view === 'number';
    facetIndex.replaceChildren();
    facetTagRow.replaceChildren();

    if (state.view === 'number') {
      indexHeading.textContent = '数字から探す';
      indexNote.textContent = 'ひとつの数字に、複数の読み方。';
      return;
    }

    if (state.view === 'category') {
      indexHeading.textContent = '分類から探す';
      indexNote.textContent = '資料の背景にある視点を選ぶ。';
      facetGuidance.textContent = 'ジャンルで大きくたどり、分類タグで焦点を絞ります。';
      facetIndex.className = 'facet-index';
      unique('genre').forEach((genre, index) => {
        const description = genreDescriptions.get(genre) || '資料を集めた視点';
        const count = entries.filter((entry) => entry.genre === genre).length;
        facetIndex.append(makeFacetCard({ value: genre, field: 'genre', index, count, description }));
      });
      renderCategoryTags();
      return;
    }

    indexHeading.textContent = '時間軸でたどる';
    indexNote.textContent = '数字の意味が残り、定着し、移り変わる様子。';
    facetGuidance.textContent = '由来の古さや、制度・ネット・個人の場面への広がりから探します。';
    facetIndex.className = 'facet-index is-lifecycle';
    statusOrder.filter((status) => entries.some((entry) => entry.status === status)).forEach((status, index) => {
      const description = statusDescriptions.get(status) || '';
      const count = entries.filter((entry) => entry.status === status).length;
      facetIndex.append(makeFacetCard({ value: status, field: 'status', index, count, description }));
    });
    renderCategoryTags();
  }

  function makeFacetCard({ value, field, index, count, description }) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'facet-card';
    button.dataset.facetField = field;
    button.dataset.facetValue = value;
    button.setAttribute('aria-pressed', String(state[field] === value));
    button.classList.toggle('is-active', state[field] === value);
    const top = document.createElement('span');
    top.className = 'facet-card-top';
    const number = document.createElement('span');
    number.className = 'facet-index-number';
    number.textContent = `VIEW / ${String(index + 1).padStart(2, '0')}`;
    const tally = document.createElement('span');
    tally.className = 'facet-count';
    tally.textContent = `${count} 件`;
    top.append(number, tally);
    const title = document.createElement('span');
    title.className = 'facet-title';
    title.textContent = value;
    const note = document.createElement('span');
    note.className = 'facet-description';
    note.textContent = description;
    button.append(top, title, note);
    return button;
  }

  function renderCategoryTags() {
    const label = document.createElement('span');
    label.className = 'facet-tag-label';
    label.textContent = '分類タグ';
    facetTagRow.append(label);
    unique('categoryTag').forEach((category) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'facet-tag';
      button.classList.toggle('is-active', state.category === category);
      button.setAttribute('aria-pressed', String(state.category === category));
      button.textContent = category;
      button.addEventListener('click', () => {
        state.category = state.category === category ? '' : category;
        state.page = 0;
        categoryFilter.value = state.category;
        render();
      });
      facetTagRow.append(button);
    });
  }

  viewSwitch.addEventListener('click', (event) => {
    const button = event.target.closest('[data-view]');
    if (!button) return;
    state.view = button.dataset.view;
    state.page = 0;
    render();
  });
  facetIndex.addEventListener('click', (event) => {
    const button = event.target.closest('[data-facet-field]');
    if (!button) return;
    const field = button.dataset.facetField;
    state[field] = state[field] === button.dataset.facetValue ? '' : button.dataset.facetValue;
    state.page = 0;
    if (field === 'genre') genreFilter.value = state.genre;
    if (field === 'status') statusFilter.value = state.status;
    render();
  });

  function photoFrame(entry, detail = false) {
    const frame = document.createElement('div');
    frame.className = 'photo-frame';
    const figureIndex = entries.indexOf(entry) + 1;

    const art = document.createElement('div');
    art.className = 'placeholder-art';
    const digit = document.createElement('span');
    digit.className = 'placeholder-digit';
    digit.textContent = String(entry.digit);
    const mark = document.createElement('span');
    mark.className = 'placeholder-mark';
    mark.setAttribute('aria-hidden', 'true');
    art.append(digit, mark);
    frame.append(art);

    if (entry.image) {
      const image = document.createElement('img');
      image.src = entry.image;
      image.alt = `${entry.imageKind === 'svg' ? '事例を描いた生成イラスト' : '事例の写真'}：${entry.title}。${entry.photoCaptionMemo}`;
      image.loading = 'lazy';
      image.addEventListener('load', () => frame.classList.add('has-image'), { once: true });
      image.addEventListener('error', () => image.remove(), { once: true });
      frame.append(image);
    }

    const photoLabel = document.createElement('span');
    photoLabel.className = 'photo-label';
    photoLabel.textContent = entry.imageKind === 'svg' ? '図版 / SVG' : entry.image ? '写真資料' : '撮影メモ';
    frame.append(photoLabel);

    const wrapper = document.createElement('figure');
    wrapper.className = detail ? 'detail-photo entry-figure' : 'entry-figure';
    wrapper.append(frame);
    const caption = document.createElement('figcaption');
    caption.className = 'figure-caption';
    const figureNumber = document.createElement('span');
    figureNumber.className = 'figure-number';
    figureNumber.textContent = `Fig. ${String(figureIndex).padStart(2, '0')}`;
    const figureText = document.createElement('span');
    figureText.className = 'figure-text';
    figureText.textContent = entry.photoCaptionMemo;
    caption.append(figureNumber, figureText);
    wrapper.append(caption);
    return wrapper;
  }

  function makeCard(entry) {
    const article = document.createElement('article');
    article.className = 'entry-card';
    article.tabIndex = 0;
    article.setAttribute('role', 'button');
    article.setAttribute('aria-label', `資料 ${entry.id}「${entry.title}」の詳細を読む`);
    article.addEventListener('click', () => openDetail(entry));
    article.addEventListener('keydown', (event) => {
      if (event.target !== article || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      openDetail(entry);
    });

    const body = document.createElement('div');
    body.className = 'entry-card-body';
    const meta = document.createElement('div');
    meta.className = 'entry-meta-row';
    const number = document.createElement('span');
    number.className = 'entry-digit';
    number.textContent = `NUMBER  ${String(entry.digit).padStart(2, '0')}`;
    const id = document.createElement('span');
    id.className = 'entry-id';
    id.textContent = entry.id;
    meta.append(number, id);

    const title = document.createElement('span');
    title.className = 'entry-title';
    title.textContent = entry.title;
    const gloss = document.createElement('span');
    gloss.className = 'entry-gloss';
    gloss.textContent = entry.dictionaryGloss;

    const tags = document.createElement('span');
    tags.className = 'entry-tags';
    [entry.categoryTag, entry.status].forEach((value) => {
      const tag = document.createElement('span');
      tag.className = 'entry-tag';
      tag.textContent = value;
      tags.append(tag);
    });

    const footer = document.createElement('span');
    footer.className = 'entry-footer';
    const genre = document.createElement('span');
    genre.className = 'entry-genre';
    genre.textContent = entry.genre;
    const openIcon = document.createElement('span');
    openIcon.className = 'open-icon';
    openIcon.setAttribute('aria-hidden', 'true');
    openIcon.textContent = '↗';
    footer.append(genre, openIcon);
    body.append(meta, title, gloss, tags, footer);
    article.append(photoFrame(entry), body);
    return article;
  }

  function addDetailSection(parent, heading, content) {
    const section = document.createElement('section');
    section.className = 'detail-section';
    const title = document.createElement('h3');
    title.textContent = heading;
    const text = document.createElement('p');
    text.textContent = content;
    section.append(title, text);
    parent.append(section);
    return section;
  }

  function openDetail(entry) {
    document.querySelector('#detail-id').textContent = `MATERIAL ID  /  ${entry.id}`;
    detailContent.replaceChildren();

    const heading = document.createElement('div');
    heading.className = 'detail-heading';
    const headingCopy = document.createElement('div');
    const eyebrow = document.createElement('p');
    eyebrow.className = 'section-kicker';
    eyebrow.textContent = `NUMBER ${String(entry.digit).padStart(2, '0')}  /  ${entry.genre}`;
    const title = document.createElement('h2');
    title.id = 'detail-title';
    title.textContent = entry.title;
    const variants = document.createElement('p');
    variants.className = 'detail-variants';
    variants.textContent = `読み・表記：${entry.readingVariants.join(' ／ ')}`;
    headingCopy.append(eyebrow, title, variants);
    const digitBadge = document.createElement('span');
    digitBadge.className = 'detail-digit';
    digitBadge.textContent = String(entry.digit);
    heading.append(headingCopy, digitBadge);
    detailContent.append(heading, photoFrame(entry, true));

    addDetailSection(detailContent, '辞典の語釈案', entry.dictionaryGloss);
    addDetailSection(detailContent, '不安を感じる具体的な場面と理由', entry.anxietyScene);
    if (entry.reason) addDetailSection(detailContent, 'そう感じる理由の仮説', entry.reason);

    const statusSection = document.createElement('section');
    statusSection.className = 'detail-section';
    const statusTitle = document.createElement('h3');
    statusTitle.textContent = '分類と時間軸';
    const category = document.createElement('p');
    category.textContent = `${entry.categoryTag} ／ ${entry.genre}`;
    const status = document.createElement('span');
    status.className = 'detail-status';
    status.textContent = entry.status;
    statusSection.append(statusTitle, category, status);
    detailContent.append(statusSection);

    const keywordSection = document.createElement('section');
    keywordSection.className = 'detail-section';
    const keywordTitle = document.createElement('h3');
    keywordTitle.textContent = '検索キーワード';
    const keywordList = document.createElement('ul');
    keywordList.className = 'detail-keywords';
      entry.searchKeywords.forEach((keyword) => {
      const item = document.createElement('li');
      item.textContent = keyword;
      keywordList.append(item);
    });
    keywordSection.append(keywordTitle, keywordList);
    detailContent.append(keywordSection);

    const sourceSection = document.createElement('section');
    sourceSection.className = 'detail-section';
    const sourceTitle = document.createElement('h3');
    sourceTitle.textContent = '出典・参照';
    const sourceCard = document.createElement('div');
    sourceCard.className = 'source-card';
    const sourceName = document.createElement('p');
    sourceName.className = 'source-title';
    sourceName.textContent = entry.sourceTitle;
    const sourceMedia = document.createElement('div');
    sourceMedia.className = 'source-meta';
    const collected = document.createElement('span');
    collected.textContent = `参照日 ${entry.collectedAt}`;
    if (entry.mediaName) {
      const mediaName = document.createElement('span');
      mediaName.textContent = entry.mediaName;
      sourceMedia.append(mediaName);
    }
    sourceMedia.append(collected);
    sourceCard.append(sourceName, sourceMedia);
    if (entry.referenceUrl) {
      const sourceLink = document.createElement('a');
      sourceLink.href = entry.referenceUrl;
      sourceLink.target = '_blank';
      sourceLink.rel = 'noreferrer noopener';
      sourceLink.textContent = entry.referenceUrl;
      sourceLink.setAttribute('aria-label', `${entry.sourceTitle}（新しいタブで開く）`);
      sourceCard.append(sourceLink);
    }
    const sourceNote = document.createElement('p');
    sourceNote.className = 'detail-footnote';
    sourceNote.textContent = '出典タイトルと参照URLは提供されたデータの記載です。各記述との対応や内容の妥当性は独立検証していません。';
    sourceSection.append(sourceTitle, sourceCard, sourceNote);
    detailContent.append(sourceSection);

    if (!detailDialog.open) detailDialog.showModal();
  }

  function normalize(value) { return String(value ?? '').toLocaleLowerCase('ja').normalize('NFKC'); }
  function filteredEntries() {
    const query = normalize(state.query.trim());
    return entries.filter((entry) => {
      if (state.digit !== 'all' && entry.digit !== Number(state.digit)) return false;
      if (state.category && entry.categoryTag !== state.category) return false;
      if (state.genre && entry.genre !== state.genre) return false;
      if (state.status && entry.status !== state.status) return false;
      if (!query) return true;
      const searchable = normalize([
        entry.id, entry.digit, entry.readingVariants.join(' '), entry.categoryTag, entry.genre,
        entry.title, entry.dictionaryGloss, entry.anxietyScene, entry.reason, entry.status,
        entry.searchKeywords.join(' '), entry.sourceTitle, entry.mediaName, entry.photoCaptionMemo
      ].join(' '));
      return searchable.includes(query);
    });
  }

  function renderActiveFilters() {
    activeFilterRow.replaceChildren();
    const filters = [
      ...(state.digit !== 'all' ? [{ key: 'digit', label: `数字 ${state.digit}` }] : []),
      ...(state.query ? [{ key: 'query', label: `検索「${state.query}」` }] : []),
      ...(state.category ? [{ key: 'category', label: state.category }] : []),
      ...(state.genre ? [{ key: 'genre', label: state.genre }] : []),
      ...(state.status ? [{ key: 'status', label: state.status }] : [])
    ];
    activeFilterRow.hidden = filters.length === 0;
    filters.forEach((filter) => {
      const chip = document.createElement('span');
      chip.className = 'active-filter';
      const label = document.createElement('span');
      label.textContent = filter.label;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `${filter.label}を解除`);
      remove.addEventListener('click', () => {
        if (filter.key === 'digit') {
          state.digit = 'all';
          document.querySelector('[data-number="all"]').click();
          return;
        }
        if (filter.key === 'query') { state.query = ''; searchInput.value = ''; }
        if (filter.key === 'category') { state.category = ''; categoryFilter.value = ''; }
        if (filter.key === 'genre') { state.genre = ''; genreFilter.value = ''; }
        if (filter.key === 'status') { state.status = ''; statusFilter.value = ''; }
        state.page = 0;
        render();
      });
      chip.append(label, remove);
      activeFilterRow.append(chip);
    });
  }

  function render() {
    renderView();
    const matches = filteredEntries();
    resultCount.textContent = `${matches.length} 件`;
    const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
    state.page = Math.min(state.page, pageCount - 1);
    const start = state.page * pageSize;
    const pageEntries = matches.slice(start, start + pageSize);
    grid.replaceChildren(...pageEntries.map(makeCard));
    emptyState.hidden = matches.length !== 0;
    grid.hidden = matches.length === 0;
    pageTurner.hidden = matches.length === 0;
    pagePrev.disabled = state.page === 0;
    pageNext.disabled = state.page >= pageCount - 1;
    pageNumber.textContent = `— ${String(state.page + 1).padStart(2, '0')} —`;
    readingFolio.textContent = matches.length ? `${String(start + 1).padStart(2, '0')}—${String(Math.min(start + pageSize, matches.length)).padStart(2, '0')} / ${matches.length}` : '0 / 0';
    if (state.digit !== 'all') readingChapter.textContent = `第${String(state.digit).padStart(2, '0')}章　数字 ${state.digit}`;
    else if (state.view === 'category' && state.genre) readingChapter.textContent = `分類索引　${state.genre}`;
    else if (state.view === 'status' && state.status) readingChapter.textContent = `時間軸　${state.status}`;
    else if (state.query || state.category || state.genre || state.status) readingChapter.textContent = '索引からの検索結果';
    else readingChapter.textContent = '序章　数字の観察録';
    renderActiveFilters();
  }

  document.querySelector('#number-nav').addEventListener('click', (event) => {
    const button = event.target.closest('[data-number]');
    if (!button) return;
    state.view = 'number';
    state.digit = button.dataset.number;
    state.page = 0;
    document.querySelectorAll('.number-choice').forEach((choice) => {
      const active = choice === button;
      choice.classList.toggle('is-active', active);
      choice.setAttribute('aria-pressed', String(active));
    });
    render();
  });
  searchInput.addEventListener('input', () => { state.query = searchInput.value; state.page = 0; render(); });
  categoryFilter.addEventListener('change', () => { state.category = categoryFilter.value; state.page = 0; render(); });
  genreFilter.addEventListener('change', () => { state.genre = genreFilter.value; state.page = 0; render(); });
  statusFilter.addEventListener('change', () => { state.status = statusFilter.value; state.page = 0; render(); });

  pagePrev.addEventListener('click', () => {
    if (state.page === 0) return;
    state.page -= 1;
    render();
    document.querySelector('#reading-head').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  pageNext.addEventListener('click', () => {
    const pageCount = Math.ceil(filteredEntries().length / pageSize);
    if (state.page >= pageCount - 1) return;
    state.page += 1;
    render();
    document.querySelector('#reading-head').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function resetFilters() {
    state.digit = 'all';
    state.query = '';
    state.category = '';
    state.genre = '';
    state.status = '';
    state.page = 0;
    searchInput.value = '';
    categoryFilter.value = '';
    genreFilter.value = '';
    statusFilter.value = '';
    document.querySelectorAll('.number-choice').forEach((choice) => {
      const active = choice.dataset.number === 'all';
      choice.classList.toggle('is-active', active);
      choice.setAttribute('aria-pressed', String(active));
    });
    render();
  }
  document.querySelector('#reset-filters').addEventListener('click', resetFilters);
  document.querySelector('#empty-reset').addEventListener('click', resetFilters);
  document.querySelector('#dialog-close').addEventListener('click', () => detailDialog.close());
  detailDialog.addEventListener('click', (event) => {
    if (event.target === detailDialog) detailDialog.close();
  });
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      searchInput.focus();
    }
  });

  render();
}

startArchive();
