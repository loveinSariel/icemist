const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const makeId = (prefix = 'item') => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const asArray = value => Array.isArray(value) ? value : [];
const toMillis = value => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now();
};
const formatDate = value => new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(toMillis(value)));
const formatDateTime = value => new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(toMillis(value)));

let appStateRef = null;
let activeEnvelopeTab = 'outbox';
let activeDiaryTab = 'mine';
let dialogSubmit = null;
let notificationTimer = null;
let identitySnapshot = '';
const openCommentPosts = new Set();
let activeReplyTarget = null;
const partnerInteractionTimers = new Set();

function showToast(message) {
  const region = $('#toast-region');
  if (!region) return;
  const item = document.createElement('div');
  item.className = 'toast';
  item.textContent = message;
  region.replaceChildren(item);
  window.setTimeout(() => { if (item.isConnected) item.remove(); }, 2600);
}

function ensureSocialShape(state) {
  state.data ??= {};
  state.data.moments ??= { posts: [], profile: {}, notifications: [] };
  state.data.moments.posts = asArray(state.data.moments.posts);
  state.data.moments.profile ??= {};
  state.data.moments.notifications = asArray(state.data.moments.notifications);
  state.data.moments.posts.forEach(post => {
    post.id ||= makeId('moment'); post.comments = asArray(post.comments); post.likes = Math.max(0, Number(post.likes || 0));
    if (post.author !== 'partner') post.author = 'me';
    post.likedByPartner = Boolean(post.likedByPartner);
    post.comments = post.comments.map(comment => {
      const item = typeof comment === 'string' ? { author: '', content: comment, createdAt: post.createdAt } : comment;
      item.id ||= makeId('comment');
      item.authorType ||= item.author === (state.profile?.partnerName || '齐司礼') || item.author === '齐司礼' ? 'partner' : 'me';
      item.replies = asArray(item.replies).map(reply => ({ ...reply, id: reply.id || makeId('reply'), authorType: reply.authorType || 'me' }));
      return item;
    });
  });
  state.data.moments.notifications.forEach(item => { item.id ||= makeId('notification'); });
  state.data.diary ??= { mine: [], partner: [] };
  state.data.diary.mine = asArray(state.data.diary.mine);
  state.data.diary.partner = asArray(state.data.diary.partner);
  state.data.diary.mine.forEach(entry => { entry.id ||= makeId('diary'); });
  state.data.diary.partner.forEach(entry => { entry.id ||= makeId('partner-diary'); entry.readAt ??= null; });
  state.data.envelopes ??= { outbox: [], inbox: [] };
  state.data.envelopes.outbox = asArray(state.data.envelopes.outbox);
  state.data.envelopes.inbox = asArray(state.data.envelopes.inbox);
  state.data.envelopes.outbox.forEach(letter => { letter.id ||= makeId('letter'); });
  state.data.envelopes.inbox.forEach(letter => { letter.id ||= makeId('letter-in'); if (letter.readAt === undefined) letter.readAt = letter.read ? toMillis(letter.createdAt) : null; });
}

function openSocialDialog({ title, eyebrow = 'A LITTLE MEMORY', body, submitText = '', onSubmit = null }) {
  const dialog = $('#social-dialog');
  if (!dialog) return;
  $('#social-dialog-title').textContent = title;
  $('#social-dialog-eyebrow').textContent = eyebrow;
  $('#social-dialog-body').innerHTML = body;
  $('#social-dialog-actions').innerHTML = `${onSubmit ? `<button class="primary-button small-button" type="submit" form="social-dialog-form">${escapeHTML(submitText || '保存')}</button>` : ''}<button class="soft-button" type="button" data-social-close>关闭</button>`;
  dialogSubmit = onSubmit;
  dialog.showModal();
}

function closeSocialDialog() {
  $('#social-dialog')?.close();
  dialogSubmit = null;
}

function buildImageHTML(images, postId) {
  const safeImages = asArray(images).filter(image => typeof image === 'string' && image);
  if (!safeImages.length) return '';
  const layoutClass = safeImages.length === 1 ? 'is-single' : safeImages.length === 2 ? 'is-double' : 'is-grid';
  return `<div class="moment-gallery ${layoutClass}">${safeImages.slice(0, 6).map((src, index) => `<button class="moment-image-button" type="button" data-moment-image="${escapeHTML(postId)}" data-image-index="${index}" aria-label="查看第 ${index + 1} 张图片"><img src="${escapeHTML(src)}" alt="动态图片 ${index + 1}" loading="lazy"></button>`).join('')}</div>`;
}

function updateMomentNotificationBadge() {
  const unread = asArray(appStateRef?.get('data.moments.notifications')).filter(item => !item.readAt).length;
  const badge = $('#moments-notification-dot');
  if (badge) { badge.hidden = unread === 0; badge.textContent = unread > 9 ? '9+' : String(unread); }
}

function renderMoments() {
  const root = appStateRef;
  if (!root) return;
  const posts = asArray(root.get('data.moments.posts'));
  const momentProfile = root.get('data.moments.profile') || {};
  updateMomentNotificationBadge();
  const profile = root.get('profile') || {};
  $('#moments-name').textContent = profile.myName || '我';
  $('#moments-bio').textContent = momentProfile.bio || '愿每一次传讯，都有回响。';
  const cover = $('#moments-cover');
  if (cover) {
    cover.classList.toggle('has-cover', Boolean(momentProfile.cover));
    cover.style.backgroundImage = momentProfile.cover ? `linear-gradient(180deg, rgba(16,55,58,.04), rgba(16,55,58,.18)), url("${momentProfile.cover}")` : '';
  }
  const container = $('#moments-list');
  const sorted = posts.slice().sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  if (!sorted.length) {
    container.className = 'empty-state moments-empty';
    container.innerHTML = '<div class="empty-icon">▣</div><strong>还没有动态，发第一条吧</strong><p>把生活里的小片段留在这里。</p>';
    return;
  }
  container.className = 'moments-feed';
  container.innerHTML = sorted.map(post => {
    const mine = post.author !== 'partner';
    const authorName = mine ? (profile.myName || '我') : (profile.partnerName || '齐司礼');
    const avatar = mine ? profile.myAvatar : profile.partnerAvatar;
    const avatarHTML = avatar ? `<img src="${escapeHTML(avatar)}" alt="">` : `<span>${escapeHTML(authorName.slice(0, 1))}</span>`;
    const images = asArray(post.images).length ? post.images : (post.image ? [post.image] : []);
    const comments = asArray(post.comments);
    const liked = Boolean(post.likedByMe);
    const commentCount = comments.length + comments.reduce((sum, comment) => sum + asArray(comment.replies).length, 0);
    const commentHTML = `<div class="moment-comments"><div class="moment-comment-list">${comments.length ? comments.map(comment => {
      const author = comment.author || (comment.authorType === 'partner' ? (profile.partnerName || '齐司礼') : '我');
      const replies = asArray(comment.replies);
      const replyMarkup = replies.map(reply => {
        const replyAuthor = reply.author || (reply.authorType === 'partner' ? (profile.partnerName || '齐司礼') : (profile.myName || '我'));
        const replyTargetAuthor = reply.replyToAuthor || comment.author || (comment.authorType === 'partner' ? (profile.partnerName || '齐司礼') : (profile.myName || '我'));
        const replyPrefix = `${replyAuthor} 回复 ${replyTargetAuthor}：`;
        return `<p class="moment-comment-reply" data-moment-comment-target="${escapeHTML(post.id)}" data-comment-id="${escapeHTML(comment.id)}" data-reply-author-type="${escapeHTML(reply.authorType || 'me')}" data-reply-author="${escapeHTML(replyAuthor)}" data-reply-target-author="${escapeHTML(replyTargetAuthor)}" role="button" tabindex="0"><strong>${escapeHTML(replyPrefix)}</strong><span class="moment-reply-content">${escapeHTML(reply.content || '')}</span>${reply.image ? `<img class="moment-comment-image" src="${escapeHTML(reply.image)}" alt="评论图片" loading="lazy">` : ''}<small>${formatDateTime(reply.createdAt)}</small></p>`;
      }).join('');
      return `<div class="moment-comment-thread"><p class="moment-comment-text" data-moment-comment-target="${escapeHTML(post.id)}" data-comment-id="${escapeHTML(comment.id)}" data-comment-author-type="${escapeHTML(comment.authorType || 'me')}" data-comment-author="${escapeHTML(author)}" role="button" tabindex="0"><strong>${escapeHTML(author)}：</strong>${escapeHTML(comment.content || '')}${comment.image ? `<img class="moment-comment-image" src="${escapeHTML(comment.image)}" alt="评论图片" loading="lazy">` : ''}<small>${formatDateTime(comment.createdAt)}</small></p><div class="moment-comment-replies">${replyMarkup}</div></div>`;
    }).join('') : '<p class="no-comments">还没有评论，留下第一句吧。</p>'}</div><form class="moment-comment-form" data-moment-comment-form="${escapeHTML(post.id)}"><input name="comment" maxlength="300" required placeholder="${activeReplyTarget?.postId === post.id ? `回复 ${escapeHTML(activeReplyTarget.author)}…` : '写一条评论…'}" aria-label="评论内容"><button type="submit">发送</button></form></div>`;
    return `<article class="moment-post" data-moment-post="${escapeHTML(post.id)}">
      <div class="moment-post-head"><div class="moment-post-avatar">${avatarHTML}</div><div class="moment-post-author"><strong>${escapeHTML(authorName)}</strong><small>${formatDateTime(post.createdAt)}${post.location ? ` · ${escapeHTML(post.location)}` : ''}</small></div><button class="moment-more-button" type="button" data-moment-menu="${escapeHTML(post.id)}" aria-label="动态管理">•••</button></div>
      ${post.content ? `<p class="moment-post-content">${escapeHTML(post.content)}</p>` : ''}
      ${buildImageHTML(images, post.id)}
      <div class="moment-post-stats"><span>${Number(post.likes || 0)} 次赞${post.likedByPartner ? ' · 齐司礼也赞了' : ''}</span><span>${commentCount} 条评论</span></div>
      <div class="moment-post-actions"><button type="button" class="${liked ? 'is-liked' : ''}" data-moment-like="${escapeHTML(post.id)}">${liked ? '♥ 已赞' : '♡ 点赞'}</button><button type="button" data-moment-comments="${escapeHTML(post.id)}">评论</button></div>
      ${commentHTML}
    </article>`;
  }).join('');
}

function showMomentMenu(postId) {
  const post = asArray(appStateRef.get('data.moments.posts')).find(item => item.id === postId);
  if (!post) return;
  openSocialDialog({
    title: '管理这条动态', eyebrow: 'MOMENTS · OPTIONS',
    body: `<p class="dialog-description">可以${post.author === 'partner' ? '删除' : '编辑或删除'}这条动态。</p><div class="social-option-list">${post.author !== 'partner' ? `<button type="button" class="soft-button" data-moment-edit="${escapeHTML(postId)}">编辑动态</button>` : ''}<button type="button" class="soft-button danger-button" data-moment-delete="${escapeHTML(postId)}">删除动态</button></div>`
  });
}

function editMoment(postId) {
  const post = asArray(appStateRef.get('data.moments.posts')).find(item => item.id === postId);
  if (!post || post.author === 'partner') return;
  openSocialDialog({
    title: '编辑动态', eyebrow: 'MOMENTS · EDIT', submitText: '保存修改',
    body: `<form id="social-dialog-form" data-social-form="edit-moment" data-record-id="${escapeHTML(postId)}"><label class="field-label" for="social-moment-edit-content">动态内容</label><textarea class="text-input social-textarea" id="social-moment-edit-content" name="content" maxlength="1200" rows="5">${escapeHTML(post.content || '')}</textarea><p class="muted-note">本次只修改文字，已发布的图片会保留。</p></form>`,
    onSubmit: async form => {
      const content = form.elements.content.value.trim();
      await appStateRef.update(draft => {
        const item = draft.data.moments.posts.find(entry => entry.id === postId);
        if (item) { item.content = content; item.updatedAt = Date.now(); }
      });
      renderMoments(); showToast('动态已更新。');
    }
  });
}

function showMomentImage(postId, index) {
  const post = asArray(appStateRef.get('data.moments.posts')).find(item => item.id === postId);
  const images = asArray(post?.images).length ? post.images : (post?.image ? [post.image] : []);
  const src = images[index];
  if (!src) return;
  openSocialDialog({ title: '动态图片', eyebrow: 'MOMENTS · PHOTO', body: `<img class="social-image-preview" src="${escapeHTML(src)}" alt="动态图片">` });
}

function renderDiaryList(tab = activeDiaryTab) {
  activeDiaryTab = tab === 'partner' ? 'partner' : 'mine';
  const root = appStateRef;
  const items = asArray(root.get(`data.diary.${activeDiaryTab}`));
  const container = $('#diary-list');
  $$('[data-diary-tab]').forEach(button => {
    const selected = button.dataset.diaryTab === activeDiaryTab;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
  });
  const addButton = $('[data-action="new-diary"]');
  const isMine = activeDiaryTab === 'mine';
  addButton.hidden = !isMine;
  addButton.disabled = !isMine;
  const note = $('#partner-diary-note');
  if (note) {
    note.hidden = isMine;
    const afterTen = new Date().getHours() >= 22;
    note.textContent = afterTen ? '已经过了 22:00，可以看看他今晚有没有留下新的日记。' : '齐司礼通常在 22:00 后才会写日记，今晚的内容还需要等一等。';
  }
  const sorted = items.slice().sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  if (!sorted.length) {
    container.className = 'empty-state diary-empty';
    container.innerHTML = isMine ? '<div class="empty-icon">✎</div><strong>还没有写过日记</strong><p>把今天的小事和心情留给未来的自己。</p>' : '<div class="empty-icon">☾</div><strong>他还没有留下新的日记</strong><p>等到夜深一点，再来看看吧。</p>';
    return;
  }
  container.className = 'diary-entry-list';
  container.innerHTML = sorted.map(entry => `<article class="diary-entry-card ${!isMine && entry.readAt ? 'is-read' : ''}" data-diary-entry="${escapeHTML(entry.id)}">
    <button class="diary-entry-open" type="button" data-diary-open="${escapeHTML(entry.id)}"><span class="diary-entry-date"><strong>${new Date(toMillis(entry.createdAt)).getDate()}</strong><small>${formatDate(entry.createdAt).slice(0, 7)}</small></span><span class="diary-entry-copy"><strong>${escapeHTML(entry.title || '无题')}</strong><small>${escapeHTML(String(entry.content || '').replace(/\s+/g, ' ').slice(0, 76))}${String(entry.content || '').length > 76 ? '…' : ''}</small></span><span class="diary-entry-arrow">›</span></button>
    <div class="diary-entry-foot"><span>${!isMine ? (entry.readAt ? `已读回执 · ${formatDateTime(entry.readAt)}` : '尚未阅读') : `写于 ${formatDateTime(entry.createdAt)}`}</span><span class="diary-entry-actions">${isMine ? `<button type="button" data-diary-edit="${escapeHTML(entry.id)}">编辑</button>` : ''}<button type="button" data-diary-delete="${escapeHTML(entry.id)}">删除</button></span></div>
  </article>`).join('');
}

function openDiaryEntry(entryId) {
  const entry = asArray(appStateRef.get(`data.diary.${activeDiaryTab}`)).find(item => item.id === entryId);
  if (!entry) return;
  const isMine = activeDiaryTab === 'mine';
  const body = `<article class="diary-reading"><small>${formatDateTime(entry.createdAt)}</small><h3>${escapeHTML(entry.title || '无题')}</h3><p>${escapeHTML(entry.content || '')}</p>${!isMine ? `<div class="read-receipt">${entry.readAt ? `已读回执 · ${formatDateTime(entry.readAt)}` : '正在记录阅读时间…'}</div>` : ''}</article>`;
  const showRead = !isMine && !entry.readAt;
  const finish = async () => {
    if (showRead) {
      await appStateRef.update(draft => {
        const item = draft.data.diary.partner.find(record => record.id === entryId);
        if (item && !item.readAt) item.readAt = Date.now();
      });
      renderDiaryList('partner');
    }
  };
  openSocialDialog({ title: isMine ? '我的日记' : '他的日记', eyebrow: 'DEAR DIARY', body, onSubmit: null });
  // 关闭阅读窗口时才写入已读状态，避免还没读就留下回执。
  if (showRead) {
    const dialog = $('#social-dialog');
    const onClose = () => { dialog.removeEventListener('close', onClose); void finish(); };
    dialog.addEventListener('close', onClose);
  }
}

function openDiaryEditor(entry = null) {
  const isEdit = Boolean(entry);
  openSocialDialog({
    title: isEdit ? '修改日记' : '写一篇新日记', eyebrow: 'DEAR DIARY', submitText: isEdit ? '保存修改' : '保存日记',
    body: `<form id="social-dialog-form" data-social-form="diary" data-record-id="${escapeHTML(entry?.id || '')}"><label class="field-label" for="social-diary-title">标题</label><input class="text-input" id="social-diary-title" name="title" maxlength="50" value="${escapeHTML(entry?.title || '')}" placeholder="给今天起个名字"><label class="field-label" for="social-diary-content">今天发生了什么？</label><textarea class="text-input social-textarea" id="social-diary-content" name="content" rows="7" maxlength="6000" required placeholder="把今天的心情留在这里…">${escapeHTML(entry?.content || '')}</textarea></form>`,
    onSubmit: async form => {
      const content = form.elements.content.value.trim();
      if (!content) throw new Error('日记内容还没有填写。');
      const title = form.elements.title.value.trim() || '无题';
      await appStateRef.update(draft => {
        if (isEdit) {
          const target = draft.data.diary.mine.find(item => item.id === entry.id);
          if (target) { target.title = title; target.content = content; target.updatedAt = Date.now(); }
        } else {
          draft.data.diary.mine.push({ id: makeId('diary'), title, content, createdAt: Date.now(), updatedAt: Date.now() });
        }
      });
      renderDiaryList('mine'); showToast(isEdit ? '日记已修改。' : '日记已保存。');
    }
  });
}

function renderEnvelopeList(tab = activeEnvelopeTab) {
  activeEnvelopeTab = tab === 'inbox' ? 'inbox' : 'outbox';
  const items = asArray(appStateRef.get(`data.envelopes.${activeEnvelopeTab}`));
  const root = appStateRef;
  const container = $('#envelope-list');
  $$('[data-envelope-tab]').forEach(button => {
    const selected = button.dataset.envelopeTab === activeEnvelopeTab;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
    if (button.dataset.envelopeTab === 'inbox') {
      const unread = asArray(root.get('data.envelopes.inbox')).filter(letter => !letter.readAt).length;
      button.innerHTML = `↗ 收到的信${unread ? `<span class="tab-count">${unread > 99 ? '99+' : unread}</span>` : ''}`;
    } else button.textContent = '➤ 寄出的信';
  });
  const sorted = items.slice().sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  if (!sorted.length) {
    container.className = 'empty-state envelope-empty';
    container.innerHTML = activeEnvelopeTab === 'outbox' ? '<div class="empty-icon">✉</div><strong>还没有寄出任何信件</strong><p>把想说的话写下来，寄给重要的人吧。</p>' : '<div class="empty-icon">♡</div><strong>暂时还没有收到回信</strong><p>也许下一封信正在路上。</p>';
    return;
  }
  container.className = 'envelope-list';
  container.innerHTML = sorted.map(letter => {
    const unread = activeEnvelopeTab === 'inbox' && !letter.readAt;
    const subtitle = activeEnvelopeTab === 'outbox' ? (letter.replyTo ? '回信 · 已寄出' : '已寄出') : (unread ? '未读来信' : '已读来信');
    return `<article class="envelope-card ${unread ? 'is-unread' : ''}"><button class="envelope-open" type="button" data-envelope-open="${escapeHTML(letter.id)}"><span class="envelope-stamp">${activeEnvelopeTab === 'outbox' ? '✉' : '♡'}</span><span class="envelope-copy"><strong>${escapeHTML(letter.title || '一封信')}</strong><small>${escapeHTML(String(letter.content || '').replace(/\s+/g, ' ').slice(0, 70))}${String(letter.content || '').length > 70 ? '…' : ''}</small><small class="envelope-meta">${subtitle} · ${formatDateTime(letter.createdAt)}</small></span><span class="envelope-arrow">›</span></button><div class="envelope-actions">${activeEnvelopeTab === 'outbox' ? `<button type="button" data-envelope-edit="${escapeHTML(letter.id)}">编辑</button>` : `<button type="button" data-envelope-reply="${escapeHTML(letter.id)}">回信</button>`}<button type="button" data-envelope-delete="${escapeHTML(letter.id)}">删除</button></div></article>`;
  }).join('');
}

function openLetter(letterId, tab = activeEnvelopeTab) {
  const letter = asArray(appStateRef.get(`data.envelopes.${tab}`)).find(item => item.id === letterId);
  if (!letter) return;
  const isInbox = tab === 'inbox';
  const readAt = letter.readAt;
  const body = `<article class="letter-reading"><div class="letter-reading-stamp">✉</div><h3>${escapeHTML(letter.title || '一封信')}</h3><small>${isInbox ? '收到的信件' : '寄出的信件'} · ${formatDateTime(letter.createdAt)}</small><p>${escapeHTML(letter.content || '')}</p>${letter.replyTo ? '<small class="reply-reference">这是一封回信</small>' : ''}${isInbox && readAt ? `<div class="read-receipt">已读 · ${formatDateTime(readAt)}</div>` : ''}<div class="letter-reading-actions"><button type="button" class="soft-button danger-button" data-letter-detail-delete="${escapeHTML(letterId)}" data-letter-detail-bucket="${tab}">删除这封信</button></div></article>`;
  openSocialDialog({ title: '信件内容', eyebrow: 'LETTERS · READ', body });
  if (isInbox && !readAt) {
    const dialog = $('#social-dialog');
    const onClose = async () => {
      dialog.removeEventListener('close', onClose);
      await appStateRef.update(draft => {
        const target = draft.data.envelopes.inbox.find(item => item.id === letterId);
        if (target && !target.readAt) target.readAt = Date.now();
      });
      renderEnvelopeList('inbox');
    };
    dialog.addEventListener('close', onClose);
  }
}

function openLetterEditor(letter = null, replyTo = null) {
  const isEdit = Boolean(letter);
  const source = replyTo ? asArray(appStateRef.get('data.envelopes.inbox')).find(item => item.id === replyTo) : null;
  const initialTitle = letter?.title || (source ? `回复：${source.title || '一封信'}` : '');
  const initialContent = letter?.content || '';
  openSocialDialog({
    title: isEdit ? '编辑信件' : source ? '写一封回信' : '提笔写信', eyebrow: 'LETTERS · FOR YOU', submitText: isEdit ? '保存修改' : '寄出信件',
    body: `<form id="social-dialog-form" data-social-form="letter" data-record-id="${escapeHTML(letter?.id || '')}" data-reply-to="${escapeHTML(source?.id || '')}"><label class="field-label" for="social-letter-title">信件标题</label><input class="text-input" id="social-letter-title" name="title" maxlength="40" value="${escapeHTML(initialTitle)}" placeholder="写一个小标题"><label class="field-label" for="social-letter-content">信件内容</label><textarea class="text-input social-textarea" id="social-letter-content" name="content" rows="7" maxlength="8000" required placeholder="想对他说的话…">${escapeHTML(initialContent)}</textarea><p class="muted-note">信件会保存在本机的${isEdit ? '寄件箱' : '寄件箱'}中，不会自动生成对方回信。</p></form>`,
    onSubmit: async form => {
      const content = form.elements.content.value.trim();
      if (!content) throw new Error('信件内容还没有填写。');
      const title = form.elements.title.value.trim() || '一封信';
      const replyToId = form.dataset.replyTo || '';
      await appStateRef.update(draft => {
        if (isEdit) {
          const target = draft.data.envelopes.outbox.find(item => item.id === letter.id);
          if (target) { target.title = title; target.content = content; target.updatedAt = Date.now(); }
        } else {
          draft.data.envelopes.outbox.push({ id: makeId('letter'), title, content, createdAt: Date.now(), updatedAt: Date.now(), status: 'sent', ...(replyToId ? { replyTo: replyToId } : {}) });
        }
      });
      renderEnvelopeList('outbox'); showToast(isEdit ? '信件已更新。' : '信件已放进寄件箱。');
    }
  });
}

function openMomentNotifications() {
  const items = asArray(appStateRef.get('data.moments.notifications')).slice().sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  const body = items.length ? `<div class="social-notification-list">${items.map(item => `<article class="social-notification"><span>♡</span><div><strong>${escapeHTML(item.title || '朋友圈互动')}</strong><p>${escapeHTML(item.message || '')}</p><small>${formatDateTime(item.createdAt)}</small></div></article>`).join('')}</div>` : '<div class="empty-state notification-empty"><div class="empty-icon">♡</div><strong>暂时没有新的通知</strong><p>有新的点赞或评论时，会在这里提醒你。</p></div>';
  openSocialDialog({ title: '新的互动', eyebrow: 'MOMENTS · NOTIFICATIONS', body });
  if (items.some(item => !item.readAt)) {
    void appStateRef.update(draft => { draft.data.moments.notifications.forEach(item => { item.readAt ||= Date.now(); }); }).then(updateMomentNotificationBadge);
  }
}

async function compressImage(file, maxEdge = 1500, quality = .84) {
  if (!file || !file.type?.startsWith('image/')) throw new Error('请选择图片文件。');
  if (file.size > 12 * 1024 * 1024) throw new Error('单张图片不能超过 12MB。');
  let bitmap;
  let width;
  let height;
  let draw;
  if ('createImageBitmap' in window) {
    bitmap = await createImageBitmap(file);
    width = bitmap.width; height = bitmap.height;
    draw = (context, w, h) => context.drawImage(bitmap, 0, 0, w, h);
  } else {
    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise((resolve, reject) => {
        const element = new Image(); element.onload = () => resolve(element); element.onerror = () => reject(new Error('图片读取失败。')); element.src = url;
      });
      width = image.naturalWidth; height = image.naturalHeight;
      draw = (context, w, h) => context.drawImage(image, 0, 0, w, h);
    } finally { URL.revokeObjectURL(url); }
  }
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('当前浏览器无法处理图片。');
  draw(context, canvas.width, canvas.height);
  bitmap?.close?.();
  const outputType = file.type === 'image/png' && file.size < 2 * 1024 * 1024 ? 'image/png' : 'image/jpeg';
  return canvas.toDataURL(outputType, quality);
}

async function createMomentFromForm(form) {
  const content = form.elements.content.value.trim();
  const images = asArray(form._images);
  if (!content && !images.length) throw new Error('写一点文字或添加图片，再发布动态吧。');
  const postId = makeId('moment');
  await appStateRef.update(draft => {
    draft.data.moments.posts.push({ id: postId, author: 'me', content, images, image: images[0] || '', createdAt: Date.now(), likes: 0, likedByMe: false, likedByPartner: false, comments: [] });
  });
  form.reset();
  form._images = [];
  $('#moment-image-preview').replaceChildren();
  $('#moment-image-count').textContent = '最多添加 6 张图片';
  renderMoments();
  showToast('动态已发布。');
  schedulePartnerMomentInteractions(postId);
}

function bindEvents() {
  const dialog = $('#social-dialog');
  dialog.addEventListener('click', async event => {
    if (event.target.closest('[data-social-close]')) { closeSocialDialog(); return; }
    const detailDelete = event.target.closest('[data-letter-detail-delete]');
    if (detailDelete) {
      const letterId = detailDelete.dataset.letterDetailDelete;
      const bucket = detailDelete.dataset.letterDetailBucket === 'outbox' ? 'outbox' : 'inbox';
      if (!window.confirm(bucket === 'inbox' ? '确定删除这封齐司礼寄来的信件吗？删除后无法恢复。' : '确定删除这封已寄出的信件吗？删除后无法恢复。')) return;
      await appStateRef.update(draft => {
        draft.data.envelopes[bucket] = asArray(draft.data.envelopes[bucket]).filter(item => item.id !== letterId);
      });
      closeSocialDialog();
      renderEnvelopeList(bucket);
      showToast('信件已删除。');
      return;
    }
    const editMomentId = event.target.closest('[data-moment-edit]')?.dataset.momentEdit;
    if (editMomentId) { closeSocialDialog(); editMoment(editMomentId); return; }
    const deleteMomentId = event.target.closest('[data-moment-delete]')?.dataset.momentDelete;
    if (deleteMomentId) {
      closeSocialDialog();
      if (!window.confirm('确定删除这条朋友圈动态吗？删除后无法恢复。')) return;
      await appStateRef.update(draft => { draft.data.moments.posts = draft.data.moments.posts.filter(post => post.id !== deleteMomentId); });
      renderMoments(); showToast('动态已删除。');
    }
  });
  dialog.addEventListener('submit', async event => {
    const form = event.target.closest('#social-dialog-form');
    if (!form || !dialogSubmit) return;
    event.preventDefault();
    const submit = dialogSubmit;
    try { await submit(form); closeSocialDialog(); }
    catch (error) { showToast(error.message || '保存失败，请重试。'); }
  });

  document.addEventListener('click', async event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'compose-letter') { openLetterEditor(); return; }
    if (action === 'new-diary') { openDiaryEditor(); return; }
    if (action === 'edit-moments-profile') {
      const profile = appStateRef.get('data.moments.profile') || {};
      openSocialDialog({ title: '编辑朋友圈资料', eyebrow: 'MOMENTS · PROFILE', submitText: '保存资料', body: `<form id="social-dialog-form" data-social-form="moments-profile"><label class="field-label" for="social-profile-bio">个性签名</label><textarea class="text-input social-textarea" id="social-profile-bio" name="bio" rows="3" maxlength="100" placeholder="写一句想留在这里的话…">${escapeHTML(profile.bio || '')}</textarea></form>`, onSubmit: async form => { await appStateRef.update(draft => { draft.data.moments.profile.bio = form.elements.bio.value.trim(); }); renderMoments(); showToast('朋友圈资料已保存。'); } });
      return;
    }
    if (action === 'moments-notifications') { openMomentNotifications(); return; }

    const envelopeTab = event.target.closest('[data-envelope-tab]')?.dataset.envelopeTab;
    if (envelopeTab) { renderEnvelopeList(envelopeTab); return; }
    const diaryTab = event.target.closest('[data-diary-tab]')?.dataset.diaryTab;
    if (diaryTab) { renderDiaryList(diaryTab); return; }

    const openLetterId = event.target.closest('[data-envelope-open]')?.dataset.envelopeOpen;
    if (openLetterId) { openLetter(openLetterId); return; }
    const editLetterId = event.target.closest('[data-envelope-edit]')?.dataset.envelopeEdit;
    if (editLetterId) {
      const letter = asArray(appStateRef.get('data.envelopes.outbox')).find(item => item.id === editLetterId);
      if (letter) openLetterEditor(letter);
      return;
    }
    const replyLetterId = event.target.closest('[data-envelope-reply]')?.dataset.envelopeReply;
    if (replyLetterId) { openLetterEditor(null, replyLetterId); return; }
    const deleteLetterId = event.target.closest('[data-envelope-delete]')?.dataset.envelopeDelete;
    if (deleteLetterId) {
      const bucket = activeEnvelopeTab;
      if (!window.confirm('确定删除这封信件吗？删除后无法恢复。')) return;
      await appStateRef.update(draft => { draft.data.envelopes[bucket] = draft.data.envelopes[bucket].filter(item => item.id !== deleteLetterId); });
      renderEnvelopeList(bucket); showToast('信件已删除。'); return;
    }

    const openDiaryId = event.target.closest('[data-diary-open]')?.dataset.diaryOpen;
    if (openDiaryId) { openDiaryEntry(openDiaryId); return; }
    const editDiaryId = event.target.closest('[data-diary-edit]')?.dataset.diaryEdit;
    if (editDiaryId) {
      const entry = asArray(appStateRef.get('data.diary.mine')).find(item => item.id === editDiaryId);
      if (entry) openDiaryEditor(entry);
      return;
    }
    const deleteDiaryId = event.target.closest('[data-diary-delete]')?.dataset.diaryDelete;
    if (deleteDiaryId) {
      if (!window.confirm('确定删除这篇日记吗？删除后无法恢复。')) return;
      const bucket = activeDiaryTab;
      await appStateRef.update(draft => { draft.data.diary[bucket] = draft.data.diary[bucket].filter(item => item.id !== deleteDiaryId); });
      renderDiaryList(bucket); showToast('日记已删除。'); return;
    }

    const menuId = event.target.closest('[data-moment-menu]')?.dataset.momentMenu;
    if (menuId) { showMomentMenu(menuId); return; }
    const likeId = event.target.closest('[data-moment-like]')?.dataset.momentLike;
    if (likeId) {
      const before = asArray(appStateRef.get('data.moments.posts')).find(item => item.id === likeId);
      const wasLiked = Boolean(before?.likedByMe);
      await appStateRef.update(draft => {
        const post = draft.data.moments.posts.find(item => item.id === likeId);
        if (!post) return;
        post.likedByMe = !wasLiked;
        post.likes = Math.max(0, Number(post.likes || 0) + (wasLiked ? -1 : 1));
      });
      renderMoments();
      const settings = appStateRef.get('settings') || {};
      if (!wasLiked && before?.author === 'me' && !before.likedByPartner && randomChance(settings.partnerMomentLikeBackProbability ?? 50)) {
        const min = Math.max(1, Number(settings.partnerMomentLikeDelayMin) || 1);
        const max = Math.max(min, Number(settings.partnerMomentLikeDelayMax) || 60);
        scheduleSocialTimer(async () => {
          let changed = false;
          await appStateRef.update(draft => { const post = draft.data.moments.posts.find(item => item.id === likeId && item.author === 'me'); if (post && !post.likedByPartner) { post.likedByPartner = true; post.likes = Math.max(0, Number(post.likes || 0) + 1); changed = true; } });
          if (changed) { renderMoments(); await addMomentNotification({ title: `${appStateRef.get('profile.partnerName') || '齐司礼'}回赞了你的动态`, message: '他也给这条动态留下了喜欢。' }); }
        }, min * 1000, max * 1000);
      }
      return;
    }
    const commentsId = event.target.closest('[data-moment-comments]')?.dataset.momentComments;
    if (commentsId) { document.querySelector(`[data-moment-comment-form="${CSS.escape(commentsId)}"] input[name="comment"]`)?.focus({ preventScroll: true }); return; }
    const commentTarget = event.target.closest('[data-moment-comment-target]');
    if (commentTarget) {
      const postId = commentTarget.dataset.momentCommentTarget;
      const commentId = commentTarget.dataset.commentId;
      const post = asArray(appStateRef.get('data.moments.posts')).find(item => item.id === postId);
      const comment = post?.comments?.find(item => item.id === commentId);
      if (comment) {
        const replyAuthorType = commentTarget.dataset.replyAuthorType || commentTarget.dataset.commentAuthorType || comment.authorType || 'me';
        const replyAuthor = commentTarget.dataset.replyAuthor || commentTarget.dataset.commentAuthor || comment.author || (replyAuthorType === 'partner' ? (appStateRef.get('profile.partnerName') || '齐司礼') : '我');
        activeReplyTarget = { postId, commentId, author: replyAuthor, replyAuthorType, targetAuthor: replyAuthor };
        const input = document.querySelector(`[data-moment-comment-form="${CSS.escape(postId)}"] input[name="comment"]`);
        if (input) { input.placeholder = `回复 ${activeReplyTarget.author}…`; input.focus({ preventScroll: true }); }
      }
      return;
    }
    const imageButton = event.target.closest('[data-moment-image]');
    if (imageButton) { showMomentImage(imageButton.dataset.momentImage, Number(imageButton.dataset.imageIndex)); return; }
  });

  document.addEventListener('submit', async event => {
    const commentForm = event.target.closest('[data-moment-comment-form]');
    if (commentForm) {
      event.preventDefault();
      const postId = commentForm.dataset.momentCommentForm;
      const content = commentForm.elements.comment.value.trim();
      if (!content) return;
      const replyTarget = activeReplyTarget?.postId === postId ? activeReplyTarget : null;
      let replyingToPartner = false;
      let commentingOnPartnerPost = false;
      let createdCommentId = '';
      await appStateRef.update(draft => {
        const post = draft.data.moments.posts.find(item => item.id === postId);
        if (!post) return;
        post.comments = asArray(post.comments);
        commentingOnPartnerPost = post.author === 'partner' && !replyTarget;
        if (replyTarget) {
          const comment = post.comments.find(item => item.id === replyTarget.commentId);
          if (!comment) return;
          replyingToPartner = replyTarget.replyAuthorType === 'partner' || comment.authorType === 'partner';
          comment.replies = asArray(comment.replies);
          comment.replies.push({ id: makeId('reply'), author: draft.profile.myName || '我', authorType: 'me', replyToAuthor: replyTarget.targetAuthor || comment.author || (comment.authorType === 'partner' ? (draft.profile.partnerName || '齐司礼') : (draft.profile.myName || '我')), replyToAuthorType: replyTarget.replyAuthorType || comment.authorType || 'me', content, createdAt: Date.now() });
        } else {
          createdCommentId = makeId('comment');
          post.comments.push({ id: createdCommentId, author: draft.profile.myName || '我', authorType: 'me', content, createdAt: Date.now(), replies: [] });
        }
      });
      activeReplyTarget = null;
      renderMoments(); showToast(replyTarget ? '回复已发送。' : '评论已发送。');
      if (replyingToPartner && replyTarget) schedulePartnerMomentFollowup(postId, replyTarget.commentId);
      if (commentingOnPartnerPost && createdCommentId) schedulePartnerPostCommentReply(postId, createdCommentId);
      return;
    }
    const composeForm = event.target.closest('#moment-compose-form');
    if (composeForm) {
      event.preventDefault();
      try { await createMomentFromForm(composeForm); }
      catch (error) { showToast(error.message); }
    }
  });

  $('#moment-image-input')?.addEventListener('change', async event => {
    const files = [...(event.target.files || [])];
    const form = $('#moment-compose-form');
    const existing = asArray(form._images);
    if (existing.length + files.length > 6) { showToast('一条动态最多添加 6 张图片。'); event.target.value = ''; return; }
    try {
      const converted = [];
      for (const file of files) converted.push(await compressImage(file, 1500, .84));
      form._images = [...existing, ...converted];
      $('#moment-image-count').textContent = `已添加 ${form._images.length} / 6 张`;
      $('#moment-image-preview').innerHTML = form._images.map((src, index) => `<div class="moment-preview-item"><img src="${escapeHTML(src)}" alt="待发布图片 ${index + 1}"><button type="button" data-remove-moment-image="${index}" aria-label="移除图片">×</button></div>`).join('');
    } catch (error) { showToast(error.message); }
    finally { event.target.value = ''; }
  });
  $('#moment-image-preview')?.addEventListener('click', event => {
    const index = event.target.closest('[data-remove-moment-image]')?.dataset.removeMomentImage;
    if (index === undefined) return;
    const form = $('#moment-compose-form');
    form._images = asArray(form._images).filter((_, position) => position !== Number(index));
    $('#moment-image-count').textContent = form._images.length ? `已添加 ${form._images.length} / 6 张` : '最多添加 6 张图片';
    $('#moment-image-preview').innerHTML = form._images.map((src, position) => `<div class="moment-preview-item"><img src="${escapeHTML(src)}" alt="待发布图片 ${position + 1}"><button type="button" data-remove-moment-image="${position}" aria-label="移除图片">×</button></div>`).join('');
  });
  $('#moment-cover-input')?.addEventListener('change', async event => {
    try {
      const image = await compressImage(event.target.files[0], 1800, .86);
      await appStateRef.update(draft => { draft.data.moments.profile.cover = image; });
      renderMoments(); showToast('朋友圈封面已更新。');
    } catch (error) { if (event.target.files?.length) showToast(error.message); }
    finally { event.target.value = ''; }
  });
}

function randomChance(probability) { return Math.random() * 100 < Math.max(0, Math.min(100, Number(probability) || 0)); }

function drawPartnerInteractionContent() {
  const settings = appStateRef?.get('settings') || {};
  const items = asArray(appStateRef?.get('libraries.replies')).filter(item => item.enabled !== false && !item.blocked && String(item.text || '').trim());
  if (!items.length) return null;
  const groups = [...new Set(items.map(item => String(item.group || '').trim() || '__ungrouped'))];
  const weights = appStateRef.get('weights.replies') || {};
  const usable = groups.map(group => {
    const raw = weights[group] ?? weights[group === '__ungrouped' ? 'ungrouped' : group];
    const disabled = typeof raw === 'object' && Boolean(raw?.disabled);
    const weight = typeof raw === 'number' ? Math.max(0, raw) : Math.max(0, Number(raw?.weight) || 0);
    return { group, disabled, weight };
  }).filter(item => !item.disabled);
  if (!usable.length) return null;
  if (usable.every(item => item.weight <= 0)) usable.forEach(item => { item.weight = 1; });
  const total = usable.reduce((sum, item) => sum + item.weight, 0);
  let point = Math.random() * total;
  let chosen = usable[usable.length - 1].group;
  for (const item of usable) { point -= item.weight; if (point < 0) { chosen = item.group; break; } }
  const pool = items.filter(item => (String(item.group || '').trim() || '__ungrouped') === chosen);
  const multi = randomChance(settings.partnerMomentCommentMultiCardProbability ?? 80) && pool.length > 1 && Number(settings.partnerMomentCommentMaxCards ?? 5) >= 2;
  const maxCards = Math.max(1, Math.min(10, Number(settings.partnerMomentCommentMaxCards) || 5));
  const count = multi ? 2 + Math.floor(Math.random() * Math.max(1, Math.min(maxCards, pool.length) - 1)) : 1;
  const shuffled = pool.slice().sort(() => Math.random() - .5);
  let content = shuffled.slice(0, count).map(item => String(item.text || '').trim()).join(' ');
  if (settings.partnerMomentEmojiEnabled !== false && randomChance(settings.partnerMomentCommentEmojiProbability ?? 10)) {
    const emoji = asArray(appStateRef.get('libraries.emoji')).filter(item => item.enabled !== false && !item.blocked && String(item.text || '').trim());
    if (emoji.length) content += ` ${emoji[Math.floor(Math.random() * emoji.length)].text}`;
  }
  let image = '';
  if (randomChance(settings.partnerMomentImageProbability ?? 50)) {
    const stickers = asArray(appStateRef.get('libraries.stickers')).filter(item => item.enabled !== false && !item.blocked && String(item.image || '').startsWith('data:image/'));
    if (stickers.length) image = stickers[Math.floor(Math.random() * stickers.length)].image;
  }
  return { content, image };
}

function scheduleSocialTimer(callback, minDelay = 1300, maxDelay = 4800) {
  const timer = window.setTimeout(async () => {
    partnerInteractionTimers.delete(timer);
    try { await callback(); } catch (error) { console.warn('朋友圈互动执行失败：', error); }
  }, minDelay + Math.random() * Math.max(0, maxDelay - minDelay));
  partnerInteractionTimers.add(timer);
}

function schedulePartnerMomentInteractions(postId) {
  const settings = appStateRef.get('settings') || {};
  if (settings.partnerMomentLikeEnabled !== false && randomChance(settings.partnerMomentLikeProbability ?? 60)) {
    scheduleSocialTimer(async () => {
      let changed = false;
      await appStateRef.update(draft => {
        const post = draft.data.moments.posts.find(item => item.id === postId && item.author === 'me');
        if (post && !post.likedByPartner) { post.likedByPartner = true; post.likes = Math.max(0, Number(post.likes || 0) + 1); changed = true; }
      });
      if (changed) { renderMoments(); await addMomentNotification({ title: `${appStateRef.get('profile.partnerName') || '齐司礼'}赞了你的动态`, message: '他刚刚看到了你分享的生活。' }); }
    }, Math.max(1, Number(settings.partnerMomentLikeDelayMin) || 1) * 1000, Math.max(Number(settings.partnerMomentLikeDelayMin) || 1, Number(settings.partnerMomentLikeDelayMax) || 60) * 1000);
  }
  if (settings.partnerMomentCommentEnabled !== false && randomChance(settings.partnerMomentCommentProbability ?? 70)) {
    scheduleSocialTimer(async () => {
      const payload = drawPartnerInteractionContent();
      if (!payload) return;
      const { content, image } = payload;
      let changed = false;
      await appStateRef.update(draft => {
        const post = draft.data.moments.posts.find(item => item.id === postId && item.author === 'me');
        if (!post) return;
        post.comments = asArray(post.comments);
        post.comments.push({ id: makeId('comment'), author: draft.profile.partnerName || '齐司礼', authorType: 'partner', content, image, createdAt: Date.now(), replies: [] });
        changed = true;
      });
      if (changed) { openCommentPosts.add(postId); renderMoments(); await addMomentNotification({ title: `${appStateRef.get('profile.partnerName') || '齐司礼'}评论了你的动态`, message: content }); }
    }, Math.max(1, Number(settings.partnerMomentCommentDelayMin) || 1) * 1000, Math.max(Number(settings.partnerMomentCommentDelayMin) || 1, Number(settings.partnerMomentCommentDelayMax) || 60) * 1000);
  }
}

function schedulePartnerPostCommentReply(postId, commentId) {
  const settings = appStateRef.get('settings') || {};
  if (settings.partnerPostCommentReplyEnabled === false || !randomChance(settings.partnerPostCommentReplyProbability ?? 70)) return;
  const min = Math.max(1, Math.min(3600, Number(settings.partnerPostCommentReplyDelayMin) || 1));
  const max = Math.max(min, Math.min(3600, Number(settings.partnerPostCommentReplyDelayMax) || 60));
  scheduleSocialTimer(async () => {
    const payload = drawPartnerInteractionContent();
    if (!payload) return;
    const { content, image } = payload;
    let changed = false;
    await appStateRef.update(draft => {
      const post = draft.data.moments.posts.find(item => item.id === postId && item.author === 'partner');
      const comment = post?.comments?.find(item => item.id === commentId && item.authorType === 'me');
      if (!comment) return;
      comment.replies = asArray(comment.replies);
      comment.replies.push({ id: makeId('reply'), author: draft.profile.partnerName || '齐司礼', authorType: 'partner', content, image, createdAt: Date.now() });
      changed = true;
    });
    if (changed) { openCommentPosts.add(postId); renderMoments(); await addMomentNotification({ title: `${appStateRef.get('profile.partnerName') || '齐司礼'}回复了你的评论`, message: content }); }
  }, min * 1000, max * 1000);
}

function schedulePartnerMomentFollowup(postId, commentId) {
  const settings = appStateRef.get('settings') || {};
  if (settings.partnerMomentReplyEnabled === false || !randomChance(settings.partnerMomentReplyProbability ?? 60)) return;
  const min = Math.max(1, Math.min(3600, Number(settings.partnerMomentThreadReplyDelayMin) || 1));
  const max = Math.max(min, Math.min(3600, Number(settings.partnerMomentThreadReplyDelayMax) || 60));
  scheduleSocialTimer(async () => {
    const payload = drawPartnerInteractionContent();
    if (!payload) return;
    const { content, image } = payload;
    let changed = false;
    await appStateRef.update(draft => {
      const post = draft.data.moments.posts.find(item => item.id === postId);
      const comment = post?.comments?.find(item => item.id === commentId);
      if (!comment) return;
      comment.replies = asArray(comment.replies);
      comment.replies.push({ id: makeId('reply'), author: draft.profile.partnerName || '齐司礼', authorType: 'partner', content, image, createdAt: Date.now() });
      changed = true;
    });
    if (changed) { openCommentPosts.add(postId); renderMoments(); await addMomentNotification({ title: `${appStateRef.get('profile.partnerName') || '齐司礼'}回复了你的评论`, message: content }); }
  }, min * 1000, max * 1000);
}

export function canWritePartnerDiary(date = new Date()) { return date.getHours() >= 22; }

// 供后续“齐司礼主动内容”模块调用：不预置台词、不在 22:00 前写入日记。
export async function addPartnerDiaryEntry({ title = '无题', content, createdAt = Date.now() } = {}) {
  if (!canWritePartnerDiary(new Date(createdAt))) throw new Error('齐司礼的日记只能在 22:00 后写入。');
  if (!String(content || '').trim()) throw new Error('日记内容不能为空。');
  await appStateRef.update(draft => {
    draft.data.diary.partner.push({ id: makeId('partner-diary'), title, content: String(content).trim(), createdAt, readAt: null });
  });
  renderDiaryList('partner');
}

// 供后续朋友圈自动发动态、点赞或评论模块调用。
export async function publishPartnerMoment({ content = '', images = [], notify = true } = {}) {
  if (!content.trim() && !images.length) throw new Error('动态内容不能为空。');
  const id = makeId('partner-moment');
  await appStateRef.update(draft => {
    draft.data.moments.posts.push({ id, author: 'partner', content, images, image: images[0] || '', createdAt: Date.now(), likes: 0, comments: [] });
    if (notify) draft.data.moments.notifications.unshift({ id: makeId('notification'), title: `${draft.profile.partnerName || '齐司礼'}发布了新动态`, message: content.slice(0, 80) || '分享了一组照片。', createdAt: Date.now(), readAt: null });
  });
  renderMoments();
  if (notify) { updateMomentNotificationBadge(); showMomentNotificationsBanner(`${appStateRef.get('profile.partnerName') || '齐司礼'}发布了新动态`, content.slice(0, 80) || '分享了一组照片。'); }
  return id;
}

// 供后续齐司礼来信流程调用；本批不自动生成信件内容。
export async function receivePartnerLetter({ title = '一封来信', content, createdAt = Date.now() } = {}) {
  if (!String(content || '').trim()) throw new Error('来信内容不能为空。');
  const id = makeId('letter-in');
  await appStateRef.update(draft => {
    draft.data.envelopes.inbox.unshift({ id, title: String(title || '一封来信'), content: String(content).trim(), createdAt, readAt: null, sender: 'partner' });
  });
  renderEnvelopeList(activeEnvelopeTab);
  showToast('收到一封新来信。');
  return id;
}

export async function addMomentNotification({ title = '朋友圈互动', message = '' } = {}) {
  await appStateRef.update(draft => { draft.data.moments.notifications.unshift({ id: makeId('notification'), title, message, createdAt: Date.now(), readAt: null }); });
  updateMomentNotificationBadge();
  showMomentNotificationsBanner(title, message);
}

function showMomentNotificationsBanner(title, message) {
  const banner = $('#moments-notice-banner');
  if (!banner) return;
  $('#moments-notice-title').textContent = title;
  $('#moments-notice-text').textContent = message;
  banner.hidden = false;
  requestAnimationFrame(() => banner.classList.add('is-visible'));
  clearTimeout(notificationTimer);
  notificationTimer = window.setTimeout(() => {
    banner.classList.remove('is-visible');
    window.setTimeout(() => { banner.hidden = true; }, 220);
  }, 3600);
}

export function initSocialPages(appState) {
  appStateRef = appState;
  void appState.update(ensureSocialShape);
  bindEvents();
  renderMoments();
  renderDiaryList('mine');
  renderEnvelopeList('outbox');
  const identityKey = () => { const profile = appStateRef.get('profile') || {}; return JSON.stringify([profile.myName, profile.partnerName, profile.myAvatar, profile.partnerAvatar]); };
  identitySnapshot = identityKey();
  appState.subscribe(() => {
    const nextIdentity = identityKey();
    if (nextIdentity !== identitySnapshot) { identitySnapshot = nextIdentity; renderMoments(); }
  });
}
