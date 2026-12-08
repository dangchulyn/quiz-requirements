/* ==========================================================================
 * app.js — Khởi động website, điều hướng giữa các trang và các trang:
 *   Trang chủ, Tìm kiếm, Kết quả học tập, Quản lý dữ liệu, Hướng dẫn.
 * (Ôn tập / Flashcard / Thi thử / Câu sai nằm trong quiz.js)
 *
 * Điều hướng dùng dấu # trên URL (vd: index.html#/exam) nên chạy tốt trên
 * GitHub Pages và khi mở trực tiếp file, không cần cấu hình máy chủ.
 * ========================================================================== */

/* ======================= TIỆN ÍCH GIAO DIỆN DÙNG CHUNG ======================= */
const UI = {
  /** Chống chèn mã HTML: luôn dùng khi hiển thị nội dung câu hỏi */
  esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  pct(a, b) { return b ? Math.round((a / b) * 100) : 0; },

  fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  },

  fmtDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  },

  /** Bỏ dấu tiếng Việt + chữ thường, để tìm kiếm "phan tich" vẫn ra "Phân tích" */
  fold(s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  },

  /** Tô sáng từ khóa (không phân biệt dấu) */
  highlight(text, query) {
    text = String(text);
    const q = UI.fold(query.trim());
    if (!q) return UI.esc(text);
    let folded = '';
    const map = [];
    for (let i = 0; i < text.length; i++) {
      const f = UI.fold(text[i]);
      for (let j = 0; j < f.length; j++) { folded += f[j]; map.push(i); }
    }
    let out = '';
    let last = 0;
    let pos = folded.indexOf(q);
    while (pos !== -1) {
      const start = map[pos];
      const end = map[pos + q.length - 1] + 1;
      if (start >= last) {
        out += UI.esc(text.slice(last, start)) + '<mark>' + UI.esc(text.slice(start, end)) + '</mark>';
        last = end;
      }
      pos = folded.indexOf(q, pos + q.length);
    }
    return out + UI.esc(text.slice(last));
  },

  toast(message, type = 'info') {
    const root = document.getElementById('toastRoot');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => el.classList.add('show'), 10);
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, 3200);
  },

  /** Hộp thoại xác nhận, trả về Promise<boolean> */
  confirm({ title = 'Xác nhận', message = '', okText = 'Đồng ý', cancelText = 'Hủy', danger = false } = {}) {
    return new Promise((resolve) => {
      const root = document.getElementById('modalRoot');
      root.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
            <h3 id="modalTitle">${UI.esc(title)}</h3>
            <p>${UI.esc(message)}</p>
            <div class="btn-row end">
              <button class="btn" data-m="cancel">${UI.esc(cancelText)}</button>
              <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-m="ok">${UI.esc(okText)}</button>
            </div>
          </div>
        </div>`;
      const close = (v) => { root.innerHTML = ''; document.removeEventListener('keydown', onKey, true); resolve(v); };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(false); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(true); }
        else e.stopPropagation(); // không để phím tắt của trang chạy khi đang mở hộp thoại
      };
      document.addEventListener('keydown', onKey, true);
      root.querySelector('[data-m="ok"]').focus();
      root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
        if (e.target.dataset.m === 'ok') close(true);
        else if (e.target.dataset.m === 'cancel' || e.target.classList.contains('modal-backdrop')) close(false);
      });
    });
  },

  /** Tải xuống một file văn bản (JSON/CSV/TXT) */
  download(filename, content, mime = 'application/json') {
    const blob = new Blob([content], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  /** Mở hộp chọn file, trả về Promise<File|null> */
  pickFile(accept) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.onchange = () => resolve(input.files[0] || null);
      input.click();
    });
  },

  today() { return new Date().toISOString().slice(0, 10); },

  emptyBank() {
    return `<div class="empty card"><div class="empty-icon">📭</div>
      <p>Chưa có câu hỏi nào đang được sử dụng.</p>
      <a class="btn btn-primary" href="#/data">Nhập bộ câu hỏi</a></div>`;
  },

  examHistoryTable(exams) {
    return `<div class="table-wrap"><table class="table">
      <thead><tr><th>Thời gian</th><th>Phạm vi</th><th>Số câu</th><th>Đúng</th><th>Sai</th><th>Bỏ trống</th><th>Điểm</th><th>Làm trong</th></tr></thead>
      <tbody>${exams.map((x) => `<tr>
        <td>${UI.fmtDate(x.date)}</td><td>${UI.esc(x.chapter)}</td><td>${x.total}</td>
        <td class="t-ok">${x.correct}</td><td class="t-bad">${x.wrong}</td><td>${x.blank}</td>
        <td><b>${x.score}</b>/10</td><td>${UI.fmtTime(x.usedSec)}</td></tr>`).join('')}
      </tbody></table></div>`;
  },
};

/* ======================= ỨNG DỤNG ======================= */
const App = (() => {
  let keyHandler = null;

  const routes = {
    '': renderHome,
    practice: (p) => Quiz.renderPracticePage(p),
    flashcard: (p) => Quiz.renderFlashcardPage(p),
    exam: (p) => Quiz.renderExamPage(p),
    wrong: (p) => Quiz.renderWrongPage(p),
    search: renderSearch,
    stats: renderStats,
    data: renderData,
    guide: renderGuide,
  };

  function currentRoute() {
    const r = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
    return routes[r] ? r : '';
  }

  /** Vẽ lại trang hiện tại. Mỗi lần vẽ tạo 1 phần tử .page mới để không bị trùng sự kiện. */
  function render() {
    Quiz.stopTimers();
    keyHandler = null;
    const route = currentRoute();
    const main = document.getElementById('app');
    const page = document.createElement('div');
    page.className = 'page page-' + (route || 'home');
    main.replaceChildren(page);
    document.querySelectorAll('#mainNav a').forEach((a) => a.classList.toggle('active', a.dataset.route === route));
    closeMenu();
    try {
      routes[route](page);
    } catch (e) {
      console.error(e);
      page.innerHTML = `<div class="notice notice-error">Đã xảy ra lỗi khi hiển thị trang: ${UI.esc(e.message)}</div>`;
    }
    updateBadges();
  }

  function setKeyHandler(fn) { keyHandler = fn; }

  function updateBadges() {
    const n = QBank.getActive().filter((q) => Store.getRecord(q.uid).inWrong).length;
    const b = document.getElementById('wrongBadge');
    if (b) { b.textContent = n; b.hidden = n === 0; }
  }

  function closeMenu() {
    document.getElementById('mainNav').classList.remove('open');
    document.getElementById('menuToggle').setAttribute('aria-expanded', 'false');
  }

  /* ---------- Số liệu tổng hợp ---------- */
  function computeStats(list = QBank.getActive()) {
    let attempted = 0; let lastCorrect = 0; let lastWrong = 0; let totalAttempts = 0; let totalCorrect = 0;
    let learned = 0; let remembered = 0; let inWrong = 0; let marked = 0;
    list.forEach((q) => {
      const r = Store.getRecord(q.uid);
      if (r.attempts > 0) attempted++;
      if (r.last === 'correct') lastCorrect++;
      if (r.last === 'wrong') lastWrong++;
      totalAttempts += r.attempts;
      totalCorrect += r.correct;
      if (Store.isLearned(q.uid)) learned++;
      if (r.flash === 'remembered') remembered++;
      if (r.inWrong) inWrong++;
      if (r.marked) marked++;
    });
    return {
      total: list.length, attempted, lastCorrect, lastWrong, totalAttempts, totalCorrect,
      accuracy: totalAttempts ? Math.round((totalCorrect / totalAttempts) * 1000) / 10 : 0,
      learned, unlearned: list.length - learned, remembered, inWrong, marked,
      lastExam: Store.getExams()[0] || null,
    };
  }

  /* ======================= TRANG CHỦ ======================= */
  const ICONS = {
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/><path d="M9 7h6"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M9 2h6"/>',
    x: '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>',
    cards: '<rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    upload: '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><path d="M12 17h.01"/>',
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

  function renderHome(page) {
    const s = computeStats();
    const p = UI.pct(s.learned, s.total);
    const features = [
      ['#/practice', 'book', 'Ôn tập tất cả', 'Làm lần lượt từng câu, biết ngay đúng/sai và xem đáp án.'],
      ['#/practice', 'layers', 'Học theo chương', `${QBank.getChapters().length} chương — ôn riêng từng phần.`],
      ['#/exam', 'timer', 'Thi thử', 'Đề ngẫu nhiên, đồng hồ đếm ngược, chấm điểm thang 10.'],
      ['#/wrong', 'x', 'Luyện câu sai', s.inWrong ? `${s.inWrong} câu đang chờ bạn làm lại.` : 'Tự động lưu các câu trả lời sai.'],
      ['#/flashcard', 'cards', 'Flashcard', 'Lật thẻ để học thuộc đáp án — Đã nhớ / Chưa nhớ.'],
      ['#/search', 'search', 'Tìm kiếm câu hỏi', 'Tìm theo nội dung câu hỏi hoặc đáp án, lọc theo chương.'],
      ['#/stats', 'chart', 'Kết quả học tập', 'Tỷ lệ chính xác, tiến độ, lịch sử thi.'],
      ['#/data', 'upload', 'Nhập / quản lý dữ liệu', 'Nhập file JSON, CSV, Excel, TXT, Word; sao lưu tiến độ.'],
    ];
    page.innerHTML = `
      <section class="hero">
        <div class="hero-text">
          <span class="eyebrow">Requirements Analysis &amp; Management</span>
          <h1>ÔN TẬP PHÂN TÍCH VÀ QUẢN LÝ YÊU CẦU</h1>
          <p>Ôn tập câu hỏi trắc nghiệm, thi thử như thi thật và ghi nhớ đáp án. Tiến độ được lưu tự động trên trình duyệt của bạn.</p>
          <div class="btn-row">
            <a class="btn btn-primary btn-lg" href="#/practice">Bắt đầu ôn tập</a>
            <a class="btn btn-lg" href="#/exam">Thi thử ngay</a>
          </div>
        </div>
        <div class="hero-progress card">
          <div class="ring" style="--p:${p}"><div><b>${p}%</b><span>đã học</span></div></div>
          <div class="muted small">${s.learned}/${s.total} câu hỏi</div>
        </div>
      </section>

      <section class="stat-grid home-stats">
        <div class="stat"><b>${s.total}</b><span>Tổng số câu hỏi</span></div>
        <div class="stat ok"><b>${s.learned}</b><span>Số câu đã học</span></div>
        <div class="stat"><b>${s.unlearned}</b><span>Số câu chưa học</span></div>
        <div class="stat primary"><b>${s.lastExam ? s.lastExam.score + '<small>/10</small>' : '—'}</b><span>Điểm số gần nhất</span></div>
      </section>

      <h2 class="section-title">Chức năng ôn tập</h2>
      <section class="feature-grid">
        ${features.map(([href, ic, title, desc]) => `
          <a class="feature card" href="${href}">
            <span class="feature-icon">${icon(ic)}</span>
            <span><strong>${title}</strong><span class="muted small">${desc}</span></span>
          </a>`).join('')}
      </section>
      <p class="muted small center"><a href="#/guide">${icon('help')} Xem hướng dẫn sử dụng</a></p>`;
  }

  /* ======================= TÌM KIẾM ======================= */
  const searchState = { q: '', chapter: 'all', status: 'all', inQuestion: true, inAnswer: true, limit: 30 };

  function renderSearch(page) {
    const all = QBank.getActive();
    const chapters = QBank.getChapters(all);
    page.innerHTML = `
      <div class="page-head">
        <h1>Tìm kiếm câu hỏi</h1>
        <p class="muted">Gõ có dấu hoặc không dấu đều được (vd: "phan tich" tìm ra "Phân tích").</p>
      </div>
      <div class="card search-panel">
        <input type="search" class="search-input" data-f="q" placeholder="Nhập từ khóa trong câu hỏi hoặc đáp án…" value="${UI.esc(searchState.q)}" autofocus>
        <div class="search-filters">
          <select data-f="chapter" aria-label="Lọc theo chương">
            <option value="all">Tất cả chương</option>
            ${chapters.map((c) => `<option value="${UI.esc(c.name)}" ${searchState.chapter === c.name ? 'selected' : ''}>${UI.esc(c.name)} (${c.count})</option>`).join('')}
          </select>
          <select data-f="status" aria-label="Lọc theo trạng thái">
            ${[['all', 'Mọi trạng thái'], ['learned', 'Đã học'], ['unlearned', 'Chưa học'], ['wrong', 'Đang trong danh sách sai'], ['marked', 'Đã đánh dấu'], ['review', 'Cần kiểm tra đáp án']]
              .map(([v, t]) => `<option value="${v}" ${searchState.status === v ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
          <label class="check"><input type="checkbox" data-f="inQuestion" ${searchState.inQuestion ? 'checked' : ''}> Trong câu hỏi</label>
          <label class="check"><input type="checkbox" data-f="inAnswer" ${searchState.inAnswer ? 'checked' : ''}> Trong đáp án</label>
        </div>
      </div>
      <div class="muted small" data-out="count"></div>
      <div class="list" data-out="results"></div>`;

    const results = page.querySelector('[data-out="results"]');
    const countEl = page.querySelector('[data-out="count"]');

    function filter() {
      const q = UI.fold(searchState.q.trim());
      return all.filter((x) => {
        if (searchState.chapter !== 'all' && x.chapter !== searchState.chapter) return false;
        const r = Store.getRecord(x.uid);
        const st = searchState.status;
        if (st === 'learned' && !Store.isLearned(x.uid)) return false;
        if (st === 'unlearned' && Store.isLearned(x.uid)) return false;
        if (st === 'wrong' && !r.inWrong) return false;
        if (st === 'marked' && !r.marked) return false;
        if (st === 'review' && !x.needsReview) return false;
        if (!q) return true;
        if (searchState.inQuestion && UI.fold(x.question).includes(q)) return true;
        if (searchState.inAnswer && Object.values(x.options).some((o) => UI.fold(o).includes(q))) return true;
        if (searchState.inAnswer && x.explanation && UI.fold(x.explanation).includes(q)) return true;
        return false;
      });
    }

    function draw() {
      const found = filter();
      const q = searchState.q;
      countEl.textContent = `Tìm thấy ${found.length} câu hỏi.`;
      results.innerHTML = found.slice(0, searchState.limit).map((x) => {
        const r = Store.getRecord(x.uid);
        const hlQ = searchState.inQuestion ? UI.highlight(x.question, q) : UI.esc(x.question);
        const opts = Object.entries(x.options).map(([k, v]) => `
          <li class="${x.answer.includes(k) ? 'is-answer' : ''}"><b>${k}.</b> ${searchState.inAnswer ? UI.highlight(v, q) : UI.esc(v)}${x.answer.includes(k) ? ' <span class="t-ok">✓</span>' : ''}</li>`).join('');
        return `
          <div class="list-item card">
            <div class="q-top">
              <span class="q-index">Câu ${x.no}</span><span class="tag">${UI.esc(x.chapter)}</span>
              ${Store.isLearned(x.uid) ? '<span class="pill pill-ok">Đã học</span>' : '<span class="pill">Chưa học</span>'}
              ${r.inWrong ? '<span class="pill pill-error">Đang sai</span>' : ''}
              ${x.needsReview ? '<span class="pill pill-review">Cần kiểm tra</span>' : ''}
            </div>
            <div class="q-text">${hlQ}</div>
            <ul class="pv-opts">${opts}</ul>
            ${x.explanation ? `<div class="fb-exp"><b>Giải thích:</b> ${searchState.inAnswer ? UI.highlight(x.explanation, q) : UI.esc(x.explanation)}</div>` : ''}
            <div class="btn-row">
              <button class="btn btn-sm btn-primary" data-action="practice" data-uid="${x.uid}">Luyện câu này</button>
              <button class="btn btn-sm btn-mark ${r.marked ? 'on' : ''}" data-action="mark" data-uid="${x.uid}">${r.marked ? '★ Đã đánh dấu' : '☆ Đánh dấu'}</button>
            </div>
          </div>`;
      }).join('') + (found.length > searchState.limit
        ? `<button class="btn btn-block" data-action="more">Hiển thị thêm (${found.length - searchState.limit} câu)</button>` : '')
        + (found.length ? '' : '<div class="empty card"><p>Không tìm thấy câu hỏi phù hợp.</p></div>');
    }

    let timer = null;
    page.addEventListener('input', (e) => {
      const f = e.target.dataset.f;
      if (!f) return;
      searchState[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      searchState.limit = 30;
      clearTimeout(timer);
      timer = setTimeout(draw, 120);
    });
    page.addEventListener('click', (e) => {
      const b = e.target.closest('[data-action]');
      if (!b) return;
      if (b.dataset.action === 'practice') Quiz.practiceOne(b.dataset.uid);
      else if (b.dataset.action === 'mark') { Store.toggleMark(b.dataset.uid); draw(); }
      else if (b.dataset.action === 'more') { searchState.limit += 30; draw(); }
    });
    draw();
  }

  /* ======================= KẾT QUẢ HỌC TẬP ======================= */
  function renderStats(page) {
    const all = QBank.getActive();
    const s = computeStats(all);
    const exams = Store.getExams();
    const chapters = QBank.getChapters(all).map((c) => ({ name: c.name, ...computeStats(all.filter((q) => q.chapter === c.name)) }));
    const avg = exams.length ? Math.round((exams.reduce((t, x) => t + x.score, 0) / exams.length) * 100) / 100 : null;
    const best = exams.length ? Math.max(...exams.map((x) => x.score)) : null;

    page.innerHTML = `
      <div class="page-head">
        <h1>Kết quả học tập</h1>
        <p class="muted">Số liệu được lưu trên trình duyệt này. Hãy <a href="#/data">sao lưu tiến độ</a> nếu muốn chuyển sang máy khác.</p>
      </div>
      ${all.length === 0 ? UI.emptyBank() : `
      <div class="card">
        <div class="progress-label"><span>Tiến độ ôn tập</span><b>${UI.pct(s.learned, s.total)}%</b></div>
        <div class="progress big"><div class="progress-bar" style="width:${UI.pct(s.learned, s.total)}%"></div></div>
        <div class="muted small">Đã học ${s.learned}/${s.total} câu · Flashcard đã nhớ ${s.remembered} câu</div>
      </div>
      <div class="stat-grid">
        <div class="stat"><b>${s.total}</b><span>Tổng số câu hỏi</span></div>
        <div class="stat"><b>${s.attempted}</b><span>Số câu đã làm</span></div>
        <div class="stat ok"><b>${s.lastCorrect}</b><span>Số câu trả lời đúng*</span></div>
        <div class="stat bad"><b>${s.lastWrong}</b><span>Số câu trả lời sai*</span></div>
        <div class="stat primary"><b>${s.accuracy}%</b><span>Tỷ lệ chính xác</span></div>
        <div class="stat"><b>${s.lastExam ? s.lastExam.score + '<small>/10</small>' : '—'}</b><span>Điểm thi gần nhất</span></div>
        <div class="stat"><b>${avg !== null ? avg : '—'}</b><span>Điểm thi trung bình</span></div>
        <div class="stat"><b>${best !== null ? best : '—'}</b><span>Điểm thi cao nhất</span></div>
      </div>
      <p class="muted small">* Tính theo kết quả lần trả lời gần nhất của mỗi câu. Tỷ lệ chính xác = tổng lượt trả lời đúng / tổng lượt trả lời (${s.totalCorrect}/${s.totalAttempts}).</p>

      <h2 class="section-title">Theo chương</h2>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Chương</th><th>Số câu</th><th>Đã học</th><th>Đúng*</th><th>Sai*</th><th>Chính xác</th><th style="min-width:140px">Tiến độ</th></tr></thead>
        <tbody>${chapters.map((c) => `<tr>
          <td>${UI.esc(c.name)}</td><td>${c.total}</td><td>${c.learned}</td>
          <td class="t-ok">${c.lastCorrect}</td><td class="t-bad">${c.lastWrong}</td><td>${c.accuracy}%</td>
          <td><div class="progress thin"><div class="progress-bar" style="width:${UI.pct(c.learned, c.total)}%"></div></div></td></tr>`).join('')}
        </tbody></table></div>

      <h2 class="section-title">Lịch sử thi thử (${exams.length})</h2>
      ${exams.length ? UI.examHistoryTable(exams) : '<div class="empty card"><p>Chưa có bài thi nào.</p><a class="btn btn-primary" href="#/exam">Thi thử ngay</a></div>'}`}`;
  }

  /* ======================= QUẢN LÝ DỮ LIỆU ======================= */
  function renderData(page) {
    function draw() {
      const sets = QBank.getSets();
      const settings = Store.getSettings();
      const active = QBank.getActive();
      page.innerHTML = `
        <div class="page-head">
          <h1>Quản lý dữ liệu</h1>
          <p class="muted"><b>Dữ liệu câu hỏi</b> và <b>dữ liệu tiến độ</b> được lưu riêng. Nhập, thay thế hay xóa bộ câu hỏi đều <b>không xóa tiến độ</b> của bạn.</p>
        </div>

        <section class="card">
          <h2 class="h3">1. Các bộ câu hỏi</h2>
          <div class="table-wrap"><table class="table sets-table">
            <thead><tr><th>Dùng</th><th>Tên bộ</th><th>Số câu</th><th>Nguồn</th><th></th></tr></thead>
            <tbody>
              ${sets.map((s) => {
                const review = s.questions.filter((q) => q.needsReview).length;
                return `<tr>
                  <td><input type="checkbox" data-set-toggle="${UI.esc(s.id)}" ${s.enabled ? 'checked' : ''} aria-label="Dùng bộ ${UI.esc(s.name)}"></td>
                  <td><b>${UI.esc(s.name)}</b>${s.builtIn ? ' <span class="pill">Mặc định</span>' : ''}</td>
                  <td>${s.questions.length}${review ? ` <span class="pill pill-review">${review} cần kiểm tra</span>` : ''}</td>
                  <td class="muted small">${UI.esc(s.source || '')}${s.createdAt ? '<br>' + UI.fmtDate(s.createdAt) : ''}</td>
                  <td class="actions">
                    <button class="btn btn-sm" data-action="exportSet" data-id="${UI.esc(s.id)}">Xuất JSON</button>
                    <button class="btn btn-sm btn-danger-ghost" data-action="deleteSet" data-id="${UI.esc(s.id)}">Xóa</button>
                  </td></tr>`;
              }).join('') || '<tr><td colspan="5" class="muted">Chưa có bộ câu hỏi nào.</td></tr>'}
            </tbody>
          </table></div>
          <p class="muted small">Đang sử dụng <b>${active.length}</b> câu hỏi (câu trùng giữa các bộ chỉ tính 1 lần).</p>
          <div class="btn-row">
            <button class="btn" data-action="exportAll" ${active.length ? '' : 'disabled'}>⬇ Xuất tất cả câu đang dùng (JSON)</button>
            ${settings.hideDefault ? '<button class="btn" data-action="restoreDefault">↺ Khôi phục bộ câu hỏi mặc định</button>' : ''}
          </div>
        </section>

        <section class="card">
          <h2 class="h3">2. Nhập câu hỏi từ file</h2>
          <p class="muted small">Sau khi chọn file, website hiển thị <b>bản xem trước</b> để bạn kiểm tra trước khi xác nhận. Xem định dạng file ở trang <a href="#/guide">Hướng dẫn</a>.</p>
          <div data-import-box></div>
        </section>

        <section class="card">
          <h2 class="h3">3. Tiến độ học tập</h2>
          <p class="muted small">Sao lưu gồm: kết quả đúng/sai từng câu, câu đánh dấu, danh sách câu sai, flashcard và lịch sử thi. File sao lưu không chứa câu hỏi.</p>
          <div class="btn-row">
            <button class="btn btn-primary" data-action="backup">⬇ Sao lưu tiến độ</button>
            <button class="btn" data-action="restore">⬆ Khôi phục từ file sao lưu</button>
            <button class="btn btn-danger-ghost" data-action="reset">Xóa toàn bộ tiến độ</button>
          </div>
        </section>`;

      Importer.mountImportUI(page.querySelector('[data-import-box]'), () => { draw(); updateBadges(); });
    }

    page.addEventListener('change', (e) => {
      const id = e.target.dataset.setToggle;
      if (id) { QBank.setEnabled(id, e.target.checked); draw(); updateBadges(); }
    });

    page.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-action]');
      if (!b) return;
      const act = b.dataset.action;
      if (act === 'exportSet') {
        const set = QBank.getSets().find((s) => s.id === b.dataset.id);
        if (set) UI.download(`${safeName(set.name)}.json`, JSON.stringify(QBank.exportStandard(set.questions), null, 2));
      } else if (act === 'exportAll') {
        UI.download(`cau-hoi-${UI.today()}.json`, JSON.stringify(QBank.exportStandard(QBank.getActive()), null, 2));
      } else if (act === 'deleteSet') {
        const set = QBank.getSets().find((s) => s.id === b.dataset.id);
        if (!set) return;
        const ok = await UI.confirm({
          title: 'Xóa bộ câu hỏi?',
          message: `Xóa bộ "${set.name}" (${set.questions.length} câu)? Tiến độ học tập vẫn được giữ lại.`
            + (set.builtIn ? ' Bộ mặc định có thể khôi phục lại bất cứ lúc nào.' : ' Nên "Xuất JSON" trước nếu muốn dùng lại.'),
          okText: 'Xóa', danger: true,
        });
        if (ok) { QBank.deleteSet(set.id); Store.clearExam(); UI.toast('Đã xóa bộ câu hỏi.', 'success'); draw(); updateBadges(); }
      } else if (act === 'restoreDefault') {
        QBank.restoreDefault(); UI.toast('Đã khôi phục bộ câu hỏi mặc định.', 'success'); draw(); updateBadges();
      } else if (act === 'backup') {
        UI.download(`sao-luu-tien-do-${UI.today()}.json`, JSON.stringify(Store.exportProgress(), null, 2));
      } else if (act === 'restore') {
        const file = await UI.pickFile('.json');
        if (!file) return;
        try {
          const obj = JSON.parse(await file.text());
          const ok = await UI.confirm({ title: 'Khôi phục tiến độ?', message: 'Tiến độ hiện tại sẽ được thay bằng dữ liệu trong file sao lưu.', okText: 'Khôi phục' });
          if (!ok) return;
          Store.importProgress(obj);
          UI.toast('Đã khôi phục tiến độ học tập.', 'success');
          draw(); updateBadges();
        } catch (err) {
          UI.toast(err instanceof SyntaxError ? 'File không phải JSON hợp lệ.' : err.message, 'error');
        }
      } else if (act === 'reset') {
        const ok = await UI.confirm({ title: 'Xóa toàn bộ tiến độ?', message: 'Mọi kết quả đúng/sai, đánh dấu, flashcard và lịch sử thi sẽ bị xóa. Câu hỏi KHÔNG bị xóa. Không thể hoàn tác!', okText: 'Xóa tiến độ', danger: true });
        if (ok) { Store.resetProgress(); UI.toast('Đã xóa tiến độ học tập.', 'success'); draw(); updateBadges(); }
      }
    });

    draw();
  }

  function safeName(s) {
    return UI.fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bo-cau-hoi';
  }

  /* ======================= HƯỚNG DẪN ======================= */
  const SAMPLE_JSON = [
    { id: 1, chapter: 'Chương 1', question: 'Phân tích yêu cầu là gì?', options: { A: 'Phương án A', B: 'Phương án B', C: 'Phương án C', D: 'Phương án D' }, answer: 'B', explanation: 'Giải thích đáp án đúng.' },
    { id: 2, chapter: 'Chương 1', question: 'Câu hỏi có nhiều đáp án đúng?', options: { A: 'Phương án A', B: 'Phương án B', C: 'Phương án C', D: 'Phương án D' }, answer: 'A,C', explanation: '' },
  ];
  const SAMPLE_CSV = 'chapter,question,A,B,C,D,answer,explanation\n'
    + 'Chương 1,Phân tích yêu cầu là gì?,Phương án A,Phương án B,Phương án C,Phương án D,B,Giải thích đáp án đúng.\n'
    + 'Chương 1,"Câu có dấu phẩy, đặt trong ngoặc kép",Đúng,Sai,,,A,\n';
  const SAMPLE_TXT = `Chương 1: Tổng quan

Câu 1: Phân tích yêu cầu là gì?
A. Phương án A
B. Phương án B
C. Phương án C
D. Phương án D
Đáp án: B
Giải thích: Giải thích đáp án đúng.

Câu 2: Câu có nhiều đáp án đúng?
*A. Phương án A (dấu * ở đầu = đáp án đúng)
B. Phương án B
C. Phương án C (*)
D. Phương án D

Câu 3: Các phát biểu sau đúng hay sai?
1. Phát biểu thứ nhất.
Đúng
2. Phát biểu thứ hai.
Sai
`;

  function renderGuide(page) {
    page.innerHTML = `
      <div class="page-head">
        <h1>Hướng dẫn sử dụng</h1>
        <p class="muted">Mọi dữ liệu được lưu trên trình duyệt của bạn, không cần đăng nhập.</p>
      </div>

      <section class="card guide">
        <h2 class="h3">Các chế độ học</h2>
        <ul>
          <li><b>Ôn tập:</b> làm lần lượt từng câu. Chọn đáp án để biết ngay đúng (xanh) / sai (đỏ), xem đáp án chính xác và giải thích. Có thể <b>đánh dấu</b> câu cần ôn lại và <b>tiếp tục</b> từ câu đang học dở.</li>
          <li><b>Học theo chương:</b> trong trang Ôn tập, chọn một chương để ôn riêng.</li>
          <li><b>Thi thử:</b> chọn số câu (10–50 hoặc toàn bộ), thời gian; câu hỏi và đáp án được xáo trộn. Dùng bảng số câu để di chuyển, đánh dấu câu chưa chắc chắn, rồi <b>Nộp bài</b> để xem điểm thang 10 và xem lại bài làm. Bài thi đang làm được lưu lại nếu lỡ tải lại trang.</li>
          <li><b>Câu hỏi sai:</b> mọi câu trả lời sai được lưu tự động; khi làm lại và trả lời đúng, câu đó tự xóa khỏi danh sách.</li>
          <li><b>Flashcard:</b> nhấn vào thẻ để lật xem đáp án, chọn <b>Đã nhớ / Chưa nhớ</b>.</li>
          <li><b>Câu nhiều đáp án</b> (vd: "chọn 3 đáp án đúng"): chọn đủ các phương án rồi nhấn <b>Kiểm tra</b>. Chỉ tính đúng khi chọn chính xác tất cả đáp án đúng.</li>
        </ul>
        <h3 class="h4">Phím tắt</h3>
        <p><kbd>A</kbd>–<kbd>D</kbd> hoặc <kbd>1</kbd>–<kbd>4</kbd>: chọn đáp án · <kbd>←</kbd> <kbd>→</kbd>: chuyển câu · <kbd>Enter</kbd>: kiểm tra / câu tiếp · Flashcard: <kbd>Space</kbd> lật thẻ, <kbd>1</kbd> chưa nhớ, <kbd>2</kbd> đã nhớ.</p>
      </section>

      <section class="card guide">
        <h2 class="h3">Về bộ câu hỏi mặc định</h2>
        <p>Bộ mặc định được chuyển từ 2 file Word "Bài 1" và "Bài 2"; đáp án đúng lấy theo chữ <b style="color:var(--bad)">tô đỏ</b> trong file gốc, nội dung câu hỏi giữ nguyên văn (kể cả lỗi chính tả trong bản gốc).</p>
        <ul>
          <li>Câu <b>Đúng/Sai nhiều ý</b> được tách thành từng câu riêng (mỗi ý là 1 câu, 2 phương án Đúng / Sai).</li>
          <li>Câu <b>kéo/thả, điền chỗ trống, ghép cặp</b> được chuyển thành trắc nghiệm: mỗi chỗ trống / mỗi cặp ghép là 1 câu, các phương án chính là các mảnh kéo/thả trong đề gốc.</li>
        </ul>
      </section>

      <section class="card guide">
        <h2 class="h3">Định dạng file câu hỏi</h2>
        <p>Vào trang <a href="#/data">Dữ liệu</a> → <b>Nhập câu hỏi từ file</b>. Website hiển thị bản xem trước: câu <span class="pill pill-ok">Hợp lệ</span>, câu <span class="pill pill-review">Cần kiểm tra</span> (không xác định được đáp án — website <b>không đoán</b>), câu <span class="pill pill-error">Lỗi</span> (thiếu nội dung / phương án, sẽ bị bỏ qua).</p>

        <h3 class="h4">1. JSON (định dạng chuẩn)</h3>
        <pre><code>${UI.esc(JSON.stringify(SAMPLE_JSON, null, 2))}</code></pre>
        <p class="muted small">Đáp án nhiều lựa chọn ghi dạng "A,C". Trường <code>options</code> có thể là mảng <code>["…","…"]</code> (tự gán A, B, C…). Có thể có từ 2 đến 8 phương án.</p>

        <h3 class="h4">2. CSV / Excel (.xlsx)</h3>
        <p>Dòng đầu là tiêu đề cột. Tên cột chấp nhận tiếng Anh hoặc tiếng Việt: <code>question</code>/<code>Câu hỏi</code>, <code>A</code> <code>B</code> <code>C</code> <code>D</code> (hoặc <code>Đáp án A</code>…), <code>answer</code>/<code>Đáp án</code>, <code>chapter</code>/<code>Chương</code>, <code>explanation</code>/<code>Giải thích</code>.</p>
        <pre><code>${UI.esc(SAMPLE_CSV)}</code></pre>
        <p class="muted small">Excel có nhiều sheet và không có cột chương → tên sheet được dùng làm tên chương. Đọc Excel cần kết nối Internet (để tải thư viện SheetJS).</p>

        <h3 class="h4">3. TXT / Word (.docx)</h3>
        <pre><code>${UI.esc(SAMPLE_TXT)}</code></pre>
        <p class="muted small">Với file Word, đáp án đúng có thể được đánh dấu bằng <b>chữ màu</b>, <b>tô nền (highlight)</b>, <b>in đậm</b> hoặc <b>gạch chân</b> (chỉ khi các phương án khác không có định dạng đó). Câu kéo/thả dạng bảng trong Word chưa tự nhận diện được và sẽ được báo lỗi trong bản xem trước.</p>

        <div class="btn-row">
          <button class="btn" data-sample="json">⬇ File mẫu JSON</button>
          <button class="btn" data-sample="csv">⬇ File mẫu CSV</button>
          <button class="btn" data-sample="txt">⬇ File mẫu TXT</button>
        </div>
      </section>

      <section class="card guide">
        <h2 class="h3">Lưu ý về dữ liệu</h2>
        <ul>
          <li>Tiến độ lưu trong <b>LocalStorage</b> của trình duyệt: đổi trình duyệt/máy, dùng chế độ ẩn danh hoặc xóa dữ liệu duyệt web sẽ không còn tiến độ. Hãy dùng <b>Sao lưu tiến độ</b> ở trang Dữ liệu.</li>
          <li>Tiến độ gắn với <b>nội dung</b> câu hỏi, nên khi nhập lại đúng bộ câu hỏi cũ, tiến độ vẫn còn nguyên.</li>
          <li>Bạn bè mở link website sẽ có tiến độ riêng của họ.</li>
        </ul>
      </section>

      <section class="card guide">
        <h2 class="h3">Chia sẻ website bằng GitHub Pages</h2>
        <ol>
          <li>Tạo tài khoản tại <b>github.com</b>, tạo repository tên <code>quiz-requirements</code> (Public).</li>
          <li>Chọn <b>Add file → Upload files</b>, kéo thả toàn bộ nội dung thư mục dự án (index.html, css, js, data, assets…), nhấn <b>Commit changes</b>.</li>
          <li>Vào <b>Settings → Pages</b>, mục Source chọn <b>Deploy from a branch</b>, nhánh <b>main</b>, thư mục <b>/(root)</b>, nhấn <b>Save</b>.</li>
          <li>Sau 1–2 phút, website có địa chỉ: <code>https://ten-tai-khoan.github.io/quiz-requirements/</code></li>
        </ol>
        <p class="muted small">Chi tiết xem file README.md trong thư mục dự án.</p>
      </section>`;

    page.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sample]');
      if (!b) return;
      const t = b.dataset.sample;
      if (t === 'json') UI.download('mau-cau-hoi.json', JSON.stringify(SAMPLE_JSON, null, 2));
      if (t === 'csv') UI.download('mau-cau-hoi.csv', '﻿' + SAMPLE_CSV, 'text/csv'); // BOM để Excel đọc đúng tiếng Việt
      if (t === 'txt') UI.download('mau-cau-hoi.txt', SAMPLE_TXT, 'text/plain');
    });
  }

  /* ======================= KHỞI ĐỘNG ======================= */
  async function init() {
    await QBank.init();

    const toggle = document.getElementById('menuToggle');
    toggle.addEventListener('click', () => {
      const nav = document.getElementById('mainNav');
      const open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });

    // Phím tắt: bỏ qua khi đang gõ trong ô nhập liệu
    document.addEventListener('keydown', (e) => {
      if (!keyHandler || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (t && t.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ') && !t.classList.contains('flashcard')) return;
      keyHandler(e);
    });

    window.addEventListener('hashchange', render);
    render();
  }

  document.addEventListener('DOMContentLoaded', init);

  return { render, setKeyHandler, updateBadges };
})();
