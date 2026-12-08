/* ==========================================================================
 * quiz.js — Các chế độ làm bài
 *   1. Ôn tập (tất cả / theo chương / câu đánh dấu / câu chưa học)
 *   2. Luyện câu sai
 *   3. Flashcard học thuộc đáp án
 *   4. Thi thử có đồng hồ đếm ngược, chấm điểm thang 10
 * Mỗi trang được vẽ bằng innerHTML; các nút có thuộc tính data-action
 * và được xử lý tập trung bằng 1 hàm click (event delegation).
 * ========================================================================== */
const Quiz = (() => {
  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const esc = (s) => UI.esc(s);
  let timerId = null;

  /* ======================= TIỆN ÍCH ======================= */
  function stopTimers() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }

  // Xáo trộn mảng (thuật toán Fisher–Yates), trả về mảng mới
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function sameSet(a, b) { return a.length === b.length && a.every((x) => b.includes(x)); }
  function isMulti(q) { return q.answer.length > 1; }
  function isTrueFalse(q) {
    const v = Object.values(q.options).map((s) => s.trim().toLowerCase());
    return v.length === 2 && v.includes('đúng') && v.includes('sai');
  }

  /** Bind 1 lần cho mỗi trang: click vào phần tử có data-action -> gọi handlers[action] */
  function bindActions(page, handlers) {
    page.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (!el || !page.contains(el) || el.disabled) return;
      const fn = handlers[el.dataset.action];
      if (fn) { e.preventDefault(); fn(el, e); }
    });
  }

  /* ======================= HIỂN THỊ DÙNG CHUNG ======================= */
  /**
   * Vẽ các nút phương án.
   *  order   : thứ tự hiển thị các khóa gốc, vd ['C','A','D','B'] (thi thử có xáo trộn)
   *  selected: các khóa gốc người dùng đã chọn
   *  reveal  : true -> tô màu đúng / sai
   */
  function optionsHTML(q, order, selected, reveal) {
    const multi = isMulti(q);
    return order.map((key, i) => {
      const cls = ['option'];
      const sel = selected.includes(key);
      let icon = '';
      if (sel) cls.push('selected');
      if (reveal && !q.needsReview) {
        if (q.answer.includes(key)) { cls.push('correct'); icon = '<span class="opt-icon">✓</span>'; }
        else if (sel) { cls.push('wrong'); icon = '<span class="opt-icon">✗</span>'; }
        else cls.push('dim');
      }
      if (multi) cls.push('multi');
      return `<button type="button" class="${cls.join(' ')}" data-action="opt" data-key="${key}"
                role="${multi ? 'checkbox' : 'radio'}" aria-checked="${sel}" ${reveal ? 'aria-disabled="true"' : ''}>
          <span class="opt-letter">${LETTERS[i]}</span>
          <span class="opt-text">${esc(q.options[key])}</span>${icon}
        </button>`;
    }).join('');
  }

  /** "B. Nội dung" theo chữ cái hiển thị */
  function correctText(q, order) {
    return q.answer.map((k) => `<div><b>${LETTERS[order.indexOf(k)]}.</b> ${esc(q.options[k])}</div>`).join('');
  }

  function feedbackHTML(q, order, selected) {
    if (q.needsReview) {
      return `<div class="feedback warn"><strong>⚠ Chưa thể chấm câu này.</strong>
        <div>${esc(q.reviewNote || 'Dữ liệu chưa có đáp án đúng — cần kiểm tra lại.')}</div></div>`;
    }
    const ok = sameSet(selected, q.answer);
    return `<div class="feedback ${ok ? 'ok' : 'bad'}">
        <strong>${ok ? '✓ Chính xác!' : '✗ Chưa đúng.'}</strong>
        <div class="fb-answer"><span>Đáp án đúng:</span>${correctText(q, order)}</div>
        ${q.explanation ? `<div class="fb-exp"><b>Giải thích:</b> ${esc(q.explanation)}</div>` : ''}
      </div>`;
  }

  function metaHTML(q) {
    return `<span class="tag">${esc(q.chapter)}</span>${q.source ? `<span class="muted small">${esc(q.source)}</span>` : ''}`;
  }

  function markBtn(q) {
    const on = Store.getRecord(q.uid).marked;
    return `<button class="btn-mark ${on ? 'on' : ''}" data-action="mark" title="Đánh dấu câu cần ôn lại">${on ? '★ Đã đánh dấu' : '☆ Đánh dấu ôn lại'}</button>`;
  }

  /** Phím tắt chọn phương án: A–H hoặc 1–8 */
  function keyToIndex(e) {
    const k = e.key.toLowerCase();
    if (/^[a-h]$/.test(k)) return k.charCodeAt(0) - 97;
    if (/^[1-8]$/.test(k)) return Number(k) - 1;
    return -1;
  }

  /* ==========================================================================
   * PHIÊN ÔN TẬP (dùng cho: Ôn tập, Luyện câu sai, Luyện 1 câu từ Tìm kiếm)
   * ========================================================================== */
  const sessions = { practice: null, wrong: null };

  /** cfg: { title, list, key (để nhớ vị trí), mode: 'practice' | 'wrong', startIndex } */
  function newSession(cfg) {
    return {
      title: cfg.title,
      list: cfg.list,
      key: cfg.key || null,
      mode: cfg.mode || 'practice',
      index: Math.min(Math.max(cfg.startIndex || 0, 0), Math.max(cfg.list.length - 1, 0)),
      states: {},   // uid -> { selected: [], revealed, correct }
      done: false,
      showGrid: false,
    };
  }

  function startSession(slot, cfg) {
    if (!cfg.list.length) { UI.toast('Không có câu hỏi nào trong mục này.', 'error'); return; }
    sessions[slot] = newSession(cfg);
    const target = slot === 'wrong' ? '#/wrong' : '#/practice';
    if (location.hash === target) App.render(); else location.hash = target;
  }

  function mountSession(page, slot) {
    const s = sessions[slot];
    const state = (q) => s.states[q.uid] || (s.states[q.uid] = { selected: [], revealed: false, correct: false });

    const reveal = (q, st) => {
      st.revealed = true;
      if (q.needsReview) return;            // không chấm câu chưa có đáp án
      st.correct = sameSet(st.selected, q.answer);
      Store.recordAnswer(q.uid, st.correct); // sai -> vào danh sách câu sai; đúng -> xóa khỏi danh sách
      App.updateBadges();
    };

    const go = (i) => {
      s.index = Math.max(0, Math.min(s.list.length - 1, i));
      if (s.key) Store.setPosition(s.key, s.index);
      draw();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const pick = (key) => {
      const q = s.list[s.index];
      const st = state(q);
      if (st.revealed || q.options[key] === undefined) return;
      if (isMulti(q)) {
        st.selected = st.selected.includes(key) ? st.selected.filter((k) => k !== key) : [...st.selected, key];
      } else {
        st.selected = [key];
        reveal(q, st);
      }
      draw();
    };

    const next = () => {
      if (s.index >= s.list.length - 1) {
        s.done = true;
        if (s.key) Store.setPosition(s.key, 0);
        draw();
        window.scrollTo({ top: 0 });
      } else go(s.index + 1);
    };

    const exit = () => { sessions[slot] = null; App.render(); };

    bindActions(page, {
      opt: (el) => pick(el.dataset.key),
      check: () => { const q = s.list[s.index]; const st = state(q); if (st.selected.length) { reveal(q, st); draw(); } },
      prev: () => go(s.index - 1),
      next,
      jump: (el) => go(Number(el.dataset.index)),
      mark: () => { Store.toggleMark(s.list[s.index].uid); draw(); },
      exit,
      restart: () => { s.states = {}; s.done = false; go(0); },
      retryWrong: () => {
        const wrongs = s.list.filter((q) => s.states[q.uid] && s.states[q.uid].revealed && !s.states[q.uid].correct && !q.needsReview);
        sessions[slot] = newSession({ title: 'Làm lại câu sai trong phiên', list: wrongs, mode: s.mode });
        App.render();
      },
    });
    page.addEventListener('toggle', (e) => { if (e.target.matches('details.jump')) s.showGrid = e.target.open; }, true);

    App.setKeyHandler((e) => {
      if (s.done) return;
      const q = s.list[s.index];
      const st = state(q);
      if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(s.index - 1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (!st.revealed && isMulti(q) && st.selected.length) { reveal(q, st); draw(); } else if (st.revealed) next();
      } else {
        const i = keyToIndex(e);
        const keys = Object.keys(q.options);
        if (i >= 0 && i < keys.length) { e.preventDefault(); pick(keys[i]); }
      }
    });

    function draw() {
      if (s.done) { drawSummary(); return; }
      const q = s.list[s.index];
      const st = state(q);
      const order = Object.keys(q.options);
      const states = Object.values(s.states).filter((x) => x.revealed);
      const nCorrect = states.filter((x) => x.correct).length;
      const percent = Math.round((states.length / s.list.length) * 100);
      const grid = s.list.map((qq, i) => {
        const x = s.states[qq.uid];
        let c = '';
        if (x && x.revealed) c = qq.needsReview ? 'answered' : (x.correct ? 'correct' : 'wrong');
        if (i === s.index) c += ' current';
        return `<button class="num ${c}" data-action="jump" data-index="${i}">${i + 1}</button>`;
      }).join('');

      page.innerHTML = `
        <section class="session">
          <div class="session-head">
            <button class="btn btn-ghost" data-action="exit">← Thoát</button>
            <div class="session-title">
              <h1 class="h2">${esc(s.title)}</h1>
              <span class="muted small">Đã trả lời ${states.length}/${s.list.length} · Đúng ${nCorrect}</span>
            </div>
          </div>
          <div class="progress" role="progressbar" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-bar" style="width:${percent}%"></div>
          </div>

          <article class="q-card">
            <div class="q-top">
              <span class="q-index">Câu ${s.index + 1}/${s.list.length}</span>
              ${metaHTML(q)}
              ${markBtn(q)}
            </div>
            ${q.needsReview ? `<div class="notice notice-warn">⚠ Câu hỏi cần kiểm tra: ${esc(q.reviewNote)}</div>` : ''}
            <div class="q-text">${esc(q.question)}</div>
            ${isMulti(q) ? `<div class="q-hint">Câu nhiều đáp án: chọn ${q.answer.length} phương án rồi nhấn <b>Kiểm tra</b>.</div>` : ''}
            <div class="options">${optionsHTML(q, order, st.selected, st.revealed)}</div>
            ${isMulti(q) && !st.revealed ? `<button class="btn btn-primary" data-action="check" ${st.selected.length ? '' : 'disabled'}>Kiểm tra</button>` : ''}
            ${st.revealed ? feedbackHTML(q, order, st.selected) : ''}
          </article>

          <div class="q-nav">
            <button class="btn" data-action="prev" ${s.index === 0 ? 'disabled' : ''}>← Câu trước</button>
            <button class="btn btn-primary" data-action="next">${s.index === s.list.length - 1 ? 'Hoàn thành ✓' : 'Câu tiếp theo →'}</button>
          </div>

          <details class="jump card-soft" ${s.showGrid ? 'open' : ''}>
            <summary>Danh sách câu hỏi (${s.list.length})</summary>
            <div class="num-grid">${grid}</div>
          </details>
          <p class="muted small kbd-hint">Phím tắt: <kbd>A</kbd>–<kbd>D</kbd> hoặc <kbd>1</kbd>–<kbd>4</kbd> chọn đáp án · <kbd>←</kbd> <kbd>→</kbd> chuyển câu · <kbd>Enter</kbd> kiểm tra / câu tiếp</p>
        </section>`;
    }

    function drawSummary() {
      const done = s.list.filter((q) => s.states[q.uid] && s.states[q.uid].revealed && !q.needsReview);
      const correct = done.filter((q) => s.states[q.uid].correct).length;
      const wrong = done.length - correct;
      const remainingWrong = QBank.getActive().filter((q) => Store.getRecord(q.uid).inWrong).length;
      page.innerHTML = `
        <section class="summary card">
          <div class="summary-icon">${wrong === 0 && done.length ? '🎉' : '📘'}</div>
          <h1 class="h2">Hoàn thành: ${esc(s.title)}</h1>
          <div class="stat-grid small-stats">
            <div class="stat"><b>${s.list.length}</b><span>Số câu</span></div>
            <div class="stat"><b>${done.length}</b><span>Đã trả lời</span></div>
            <div class="stat ok"><b>${correct}</b><span>Đúng</span></div>
            <div class="stat bad"><b>${wrong}</b><span>Sai</span></div>
          </div>
          ${s.mode === 'wrong' ? `<p>Đã sửa đúng <b>${correct}</b> câu (đã xóa khỏi danh sách câu sai). Danh sách câu sai còn <b>${remainingWrong}</b> câu.</p>` : ''}
          <div class="btn-row center">
            ${wrong ? '<button class="btn btn-primary" data-action="retryWrong">Làm lại các câu sai</button>' : ''}
            <button class="btn" data-action="restart">Làm lại từ đầu</button>
            <button class="btn" data-action="exit">Quay lại</button>
          </div>
        </section>`;
    }

    draw();
  }

  /* ==========================================================================
   * TRANG ÔN TẬP (#/practice)
   * ========================================================================== */
  function renderPracticePage(page) {
    if (sessions.practice) { mountSession(page, 'practice'); return; }

    const all = QBank.getActive();
    const learned = (list) => list.filter((q) => Store.isLearned(q.uid)).length;
    const unlearned = all.filter((q) => !Store.isLearned(q.uid));
    const marked = all.filter((q) => Store.getRecord(q.uid).marked);
    const chapters = QBank.getChapters(all);
    const posAll = Store.getPosition('all');

    const chapterCards = chapters.map((c) => {
      const list = all.filter((q) => q.chapter === c.name);
      const l = learned(list);
      const done = list.filter((q) => Store.getRecord(q.uid).attempts > 0);
      const ok = done.filter((q) => Store.getRecord(q.uid).last === 'correct').length;
      const pos = Store.getPosition('ch:' + c.name);
      return `
        <div class="chapter-card card">
          <div class="chapter-head"><h3>${esc(c.name)}</h3><span class="pill">${c.count} câu</span></div>
          <div class="progress thin"><div class="progress-bar" style="width:${UI.pct(l, c.count)}%"></div></div>
          <div class="muted small">Đã học ${l}/${c.count} · Đúng ${ok}/${done.length || 0} câu đã làm</div>
          <div class="btn-row">
            <button class="btn btn-primary btn-sm" data-action="chapter" data-chapter="${esc(c.name)}">${pos > 0 ? `Tiếp tục (câu ${pos + 1})` : 'Ôn chương này'}</button>
            <button class="btn btn-sm" data-action="chapterRandom" data-chapter="${esc(c.name)}">Ngẫu nhiên</button>
          </div>
        </div>`;
    }).join('');

    page.innerHTML = `
      <div class="page-head">
        <h1>Ôn tập</h1>
        <p class="muted">Chọn đáp án để biết ngay đúng/sai, xem đáp án chính xác và giải thích (nếu có).</p>
      </div>
      ${all.length === 0 ? UI.emptyBank() : `
      <div class="mode-grid">
        <div class="card mode-card highlight">
          <h3>📚 Ôn tập tất cả câu hỏi</h3>
          <p class="muted">${all.length} câu · Đã học ${learned(all)} (${UI.pct(learned(all), all.length)}%)</p>
          <div class="progress thin"><div class="progress-bar" style="width:${UI.pct(learned(all), all.length)}%"></div></div>
          <div class="btn-row">
            ${posAll > 0 ? `<button class="btn btn-primary" data-action="all" data-resume="1">Tiếp tục từ câu ${posAll + 1}</button>` : ''}
            <button class="btn ${posAll > 0 ? '' : 'btn-primary'}" data-action="all">Bắt đầu từ câu 1</button>
            <button class="btn" data-action="allRandom">Thứ tự ngẫu nhiên</button>
          </div>
        </div>
        <div class="card mode-card">
          <h3>🆕 Câu chưa học</h3>
          <p class="muted">${unlearned.length} câu chưa từng trả lời</p>
          <button class="btn" data-action="unlearned" ${unlearned.length ? '' : 'disabled'}>Ôn câu chưa học</button>
        </div>
        <div class="card mode-card">
          <h3>★ Câu đã đánh dấu</h3>
          <p class="muted">${marked.length} câu cần ôn lại</p>
          <button class="btn" data-action="marked" ${marked.length ? '' : 'disabled'}>Ôn câu đánh dấu</button>
        </div>
      </div>

      <h2 class="section-title">Học theo chương</h2>
      <div class="chapter-grid">${chapterCards}</div>`}`;

    const byChapter = (name) => all.filter((q) => q.chapter === name);
    bindActions(page, {
      all: (el) => startSession('practice', { title: 'Ôn tập tất cả câu hỏi', list: all, key: 'all', startIndex: el.dataset.resume ? posAll : 0 }),
      allRandom: () => startSession('practice', { title: 'Ôn tập ngẫu nhiên', list: shuffle(all) }),
      unlearned: () => startSession('practice', { title: 'Câu chưa học', list: unlearned }),
      marked: () => startSession('practice', { title: 'Câu đã đánh dấu', list: marked }),
      chapter: (el) => {
        const name = el.dataset.chapter;
        startSession('practice', { title: name, list: byChapter(name), key: 'ch:' + name, startIndex: Store.getPosition('ch:' + name) });
      },
      chapterRandom: (el) => startSession('practice', { title: el.dataset.chapter + ' (ngẫu nhiên)', list: shuffle(byChapter(el.dataset.chapter)) }),
    });
  }

  /** Dùng từ trang Tìm kiếm: luyện đúng 1 câu */
  function practiceOne(uid) {
    const q = QBank.getByUid(uid);
    if (q) startSession('practice', { title: 'Luyện câu ' + q.no, list: [q] });
  }

  /* ==========================================================================
   * TRANG CÂU HỎI SAI (#/wrong)
   * ========================================================================== */
  let wrongTab = 'wrong';

  function renderWrongPage(page) {
    if (sessions.wrong) { mountSession(page, 'wrong'); return; }

    function draw() {
      const all = QBank.getActive();
      const wrong = all.filter((q) => Store.getRecord(q.uid).inWrong)
        .sort((a, b) => Store.getRecord(b.uid).wrongAt - Store.getRecord(a.uid).wrongAt);
      const marked = all.filter((q) => Store.getRecord(q.uid).marked);
      const list = wrongTab === 'wrong' ? wrong : marked;

      const items = list.map((q) => {
        const r = Store.getRecord(q.uid);
        const order = Object.keys(q.options);
        return `
          <div class="list-item card">
            <div class="q-top">
              <span class="q-index">Câu ${q.no}</span>${metaHTML(q)}
              ${wrongTab === 'wrong' ? `<span class="pill pill-error">Sai ${r.wrong} lần</span>` : ''}
            </div>
            <div class="q-text clamp">${esc(q.question)}</div>
            ${q.needsReview ? '<div class="muted small">Chưa có đáp án.</div>' : `<div class="answer-line"><span>Đáp án đúng:</span>${correctText(q, order)}</div>`}
            <div class="btn-row">
              <button class="btn btn-sm btn-primary" data-action="one" data-uid="${q.uid}">Làm lại</button>
              ${wrongTab === 'wrong'
                ? `<button class="btn btn-sm" data-action="removeWrong" data-uid="${q.uid}">Xóa khỏi danh sách</button>`
                : `<button class="btn btn-sm" data-action="unmark" data-uid="${q.uid}">Bỏ đánh dấu</button>`}
            </div>
          </div>`;
      }).join('');

      page.innerHTML = `
        <div class="page-head">
          <h1>Câu hỏi sai</h1>
          <p class="muted">Câu trả lời sai được tự động lưu lại. Khi làm lại và trả lời đúng, câu đó sẽ được xóa khỏi danh sách.</p>
        </div>
        <div class="chips">
          <button class="chip ${wrongTab === 'wrong' ? 'active' : ''}" data-action="tab" data-tab="wrong">Câu trả lời sai (${wrong.length})</button>
          <button class="chip ${wrongTab === 'marked' ? 'active' : ''}" data-action="tab" data-tab="marked">Câu đã đánh dấu (${marked.length})</button>
        </div>
        ${list.length ? `
          <div class="btn-row">
            ${wrongTab === 'wrong'
              ? `<button class="btn btn-primary" data-action="practiceAll">🔁 Luyện tập lại toàn bộ câu sai (${wrong.length})</button>
                 <button class="btn btn-danger-ghost" data-action="clearAll">Xóa toàn bộ danh sách</button>`
              : `<button class="btn btn-primary" data-action="practiceAll">Ôn tập các câu đánh dấu (${marked.length})</button>
                 <button class="btn btn-danger-ghost" data-action="clearAll">Bỏ đánh dấu tất cả</button>`}
          </div>
          <div class="list">${items}</div>`
        : `<div class="empty card"><div class="empty-icon">${wrongTab === 'wrong' ? '🎉' : '☆'}</div>
             <p>${wrongTab === 'wrong' ? 'Chưa có câu trả lời sai nào. Hãy tiếp tục ôn tập hoặc thi thử!' : 'Chưa đánh dấu câu nào. Nhấn "☆ Đánh dấu ôn lại" khi làm bài để lưu câu cần ôn.'}</p>
             <a class="btn btn-primary" href="#/practice">Đi đến Ôn tập</a></div>`}`;
    }

    bindActions(page, {
      tab: (el) => { wrongTab = el.dataset.tab; draw(); },
      one: (el) => {
        const q = QBank.getByUid(el.dataset.uid);
        if (q) startSession('wrong', { title: 'Làm lại câu ' + q.no, list: [q], mode: wrongTab === 'wrong' ? 'wrong' : 'practice' });
      },
      removeWrong: (el) => { Store.removeFromWrong(el.dataset.uid); App.updateBadges(); draw(); },
      unmark: (el) => { Store.toggleMark(el.dataset.uid); draw(); },
      practiceAll: () => {
        const all = QBank.getActive();
        if (wrongTab === 'wrong') {
          startSession('wrong', { title: 'Luyện lại câu sai', list: all.filter((q) => Store.getRecord(q.uid).inWrong), mode: 'wrong' });
        } else {
          startSession('wrong', { title: 'Ôn tập câu đánh dấu', list: all.filter((q) => Store.getRecord(q.uid).marked) });
        }
      },
      clearAll: async () => {
        const all = QBank.getActive();
        const isWrong = wrongTab === 'wrong';
        const ok = await UI.confirm({
          title: isWrong ? 'Xóa danh sách câu sai?' : 'Bỏ đánh dấu tất cả?',
          message: isWrong ? 'Các câu sẽ bị xóa khỏi danh sách câu sai (thống kê đúng/sai vẫn được giữ).' : 'Tất cả câu đã đánh dấu sẽ được bỏ đánh dấu.',
          okText: 'Đồng ý', danger: true,
        });
        if (!ok) return;
        if (isWrong) Store.clearWrong(all.map((q) => q.uid)); else Store.clearMarks(all.map((q) => q.uid));
        App.updateBadges();
        draw();
      },
    });
    draw();
  }

  /* ==========================================================================
   * FLASHCARD (#/flashcard)
   * ========================================================================== */
  let fc = null; // phiên flashcard: { list, index, flipped, tally }
  const fcSetup = { scope: 'all', shuffle: false };

  function renderFlashcardPage(page) {
    const all = QBank.getActive();

    const scopeList = () => {
      if (fcSetup.scope === 'all') return all;
      if (fcSetup.scope === 'forgot') return all.filter((q) => Store.getRecord(q.uid).flash !== 'remembered');
      if (fcSetup.scope === 'marked') return all.filter((q) => Store.getRecord(q.uid).marked);
      return all.filter((q) => q.chapter === fcSetup.scope.slice(3));
    };

    function drawSetup() {
      const remembered = all.filter((q) => Store.getRecord(q.uid).flash === 'remembered').length;
      const chapters = QBank.getChapters(all);
      const opt = (v, label) => `<option value="${esc(v)}" ${fcSetup.scope === v ? 'selected' : ''}>${esc(label)}</option>`;
      page.innerHTML = `
        <div class="page-head">
          <h1>Flashcard học thuộc đáp án</h1>
          <p class="muted">Mặt trước là câu hỏi, nhấn vào thẻ để xem đáp án. Chọn <b>Đã nhớ</b> hoặc <b>Chưa nhớ</b> để theo dõi tiến độ.</p>
        </div>
        ${all.length === 0 ? UI.emptyBank() : `
        <div class="card setup-card">
          <div class="stat-grid small-stats">
            <div class="stat"><b>${all.length}</b><span>Tổng số thẻ</span></div>
            <div class="stat ok"><b>${remembered}</b><span>Đã nhớ</span></div>
            <div class="stat"><b>${all.length - remembered}</b><span>Chưa nhớ</span></div>
          </div>
          <label class="field">Học các thẻ
            <select data-field="scope">
              ${opt('all', `Tất cả câu hỏi (${all.length})`)}
              ${opt('forgot', `Chỉ thẻ chưa nhớ (${all.length - remembered})`)}
              ${opt('marked', `Câu đã đánh dấu (${all.filter((q) => Store.getRecord(q.uid).marked).length})`)}
              ${chapters.map((c) => opt('ch:' + c.name, `${c.name} (${c.count})`)).join('')}
            </select>
          </label>
          <label class="check"><input type="checkbox" data-field="shuffle" ${fcSetup.shuffle ? 'checked' : ''}> Xáo trộn thứ tự thẻ</label>
          <button class="btn btn-primary btn-lg" data-action="start">Bắt đầu học</button>
        </div>`}`;
    }

    function drawCard() {
      if (fc.index >= fc.list.length) { drawEnd(); return; }
      const q = fc.list[fc.index];
      const order = Object.keys(q.options);
      const r = Store.getRecord(q.uid);
      const status = r.flash === 'remembered' ? '<span class="pill pill-ok">Đã nhớ</span>' : r.flash === 'forgot' ? '<span class="pill pill-error">Chưa nhớ</span>' : '';
      page.innerHTML = `
        <section class="session">
          <div class="session-head">
            <button class="btn btn-ghost" data-action="exit">← Thoát</button>
            <div class="session-title">
              <h1 class="h2">Flashcard</h1>
              <span class="muted small">Thẻ ${fc.index + 1}/${fc.list.length} · Đã nhớ ${fc.tally.remembered} · Chưa nhớ ${fc.tally.forgot}</span>
            </div>
          </div>
          <div class="progress"><div class="progress-bar" style="width:${UI.pct(fc.index, fc.list.length)}%"></div></div>

          <div class="flashcard ${fc.flipped ? 'flipped' : ''}" data-action="flip" role="button" tabindex="0" aria-label="Lật thẻ">
            <div class="fc-inner">
              <div class="fc-face fc-front">
                <div class="fc-label">CÂU HỎI · ${esc(q.chapter)} ${status}</div>
                <div class="q-text">${esc(q.question)}</div>
                <ol class="fc-opts">${order.map((k, i) => `<li><b>${LETTERS[i]}.</b> ${esc(q.options[k])}</li>`).join('')}</ol>
                <div class="fc-tip">👆 Nhấn vào thẻ (hoặc phím Space) để xem đáp án</div>
              </div>
              <div class="fc-face fc-back">
                <div class="fc-label">ĐÁP ÁN${isMulti(q) ? ` (${q.answer.length} đáp án đúng)` : ''}</div>
                <div class="fc-q-mini">${esc(q.question)}</div>
                ${q.needsReview ? `<div class="notice notice-warn">⚠ ${esc(q.reviewNote)}</div>` : `<div class="fc-answer">${correctText(q, order)}</div>`}
                ${q.explanation ? `<div class="fb-exp"><b>Giải thích:</b> ${esc(q.explanation)}</div>` : ''}
                <div class="fc-tip">Nhấn để lật lại</div>
              </div>
            </div>
          </div>

          <div class="fc-controls">
            <button class="btn" data-action="prev" ${fc.index === 0 ? 'disabled' : ''} aria-label="Thẻ trước">←</button>
            <button class="btn btn-bad" data-action="forgot">✗ Chưa nhớ</button>
            <button class="btn btn-good" data-action="remembered">✓ Đã nhớ</button>
            <button class="btn" data-action="skip" aria-label="Thẻ sau">→</button>
          </div>
          <p class="muted small kbd-hint">Phím tắt: <kbd>Space</kbd> lật thẻ · <kbd>1</kbd> Chưa nhớ · <kbd>2</kbd> Đã nhớ · <kbd>←</kbd> <kbd>→</kbd> chuyển thẻ</p>
        </section>`;
    }

    function drawEnd() {
      page.innerHTML = `
        <section class="summary card">
          <div class="summary-icon">🃏</div>
          <h1 class="h2">Hoàn thành lượt học flashcard</h1>
          <div class="stat-grid small-stats">
            <div class="stat"><b>${fc.list.length}</b><span>Số thẻ</span></div>
            <div class="stat ok"><b>${fc.tally.remembered}</b><span>Đã nhớ</span></div>
            <div class="stat bad"><b>${fc.tally.forgot}</b><span>Chưa nhớ</span></div>
          </div>
          <div class="btn-row center">
            ${fc.forgotList.length ? '<button class="btn btn-primary" data-action="againForgot">Học lại thẻ chưa nhớ</button>' : ''}
            <button class="btn" data-action="restart">Học lại từ đầu</button>
            <button class="btn" data-action="exit">Quay lại</button>
          </div>
        </section>`;
    }

    const draw = () => (fc ? drawCard() : drawSetup());
    const startWith = (list) => {
      if (!list.length) { UI.toast('Không có thẻ nào trong mục này.', 'error'); return; }
      fc = { list, index: 0, flipped: false, tally: { remembered: 0, forgot: 0 }, forgotList: [] };
      draw();
    };
    const move = (d) => { fc.index = Math.max(0, Math.min(fc.list.length, fc.index + d)); fc.flipped = false; draw(); };
    const rate = (remembered) => {
      const q = fc.list[fc.index];
      Store.setFlash(q.uid, remembered);
      if (remembered) fc.tally.remembered++; else { fc.tally.forgot++; fc.forgotList.push(q); }
      move(1);
    };

    bindActions(page, {
      start: () => startWith(fcSetup.shuffle ? shuffle(scopeList()) : scopeList()),
      flip: () => { fc.flipped = !fc.flipped; page.querySelector('.flashcard').classList.toggle('flipped', fc.flipped); },
      prev: () => move(-1),
      skip: () => move(1),
      remembered: () => rate(true),
      forgot: () => rate(false),
      exit: () => { fc = null; draw(); },
      restart: () => startWith(fc.list),
      againForgot: () => startWith(fc.forgotList),
    });
    page.addEventListener('change', (e) => {
      const f = e.target.dataset.field;
      if (f === 'scope') fcSetup.scope = e.target.value;
      if (f === 'shuffle') fcSetup.shuffle = e.target.checked;
    });
    App.setKeyHandler((e) => {
      if (!fc || fc.index >= fc.list.length) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); fc.flipped = !fc.flipped; page.querySelector('.flashcard').classList.toggle('flipped', fc.flipped); }
      else if (e.key === 'ArrowRight') move(1);
      else if (e.key === 'ArrowLeft') move(-1);
      else if (e.key === '1') rate(false);
      else if (e.key === '2') rate(true);
    });
    draw();
  }

  /* ==========================================================================
   * THI THỬ (#/exam)
   * --------------------------------------------------------------------------
   * Trạng thái bài thi (lưu LocalStorage để tải lại trang không mất bài):
   * { id, chapter, startedAt, endAt, durationSec, shuffleOptions,
   *   items: [{ uid, order: ['C','A','D','B'] }],   // order = thứ tự phương án đã xáo trộn
   *   answers: { "0": ['A'] }, flagged: { "3": true }, current, submitted, result }
   * Đáp án luôn được so sánh bằng KHÓA GỐC (A/B/C/D trong dữ liệu),
   * nên xáo trộn phương án không làm sai đáp án đúng.
   * ========================================================================== */
  const examSetup = { chapter: 'all', count: 20, minutes: 20, minutesEdited: false, shuffleOptions: true };
  let examView = 'setup';
  let resultFilter = 'all';

  function loadExamState() {
    const E = Store.loadExam();
    if (!E || !Array.isArray(E.items)) return null;
    // Bỏ câu không còn trong ngân hàng (vd: đã xóa bộ câu hỏi)
    const valid = E.items.every((it) => QBank.getByUid(it.uid));
    if (!valid) { Store.clearExam(); return null; }
    return E;
  }

  function renderExamPage(page) {
    let E = loadExamState();
    // Mở trang: đang thi dở -> làm tiếp; ngược lại -> màn hình chọn đề
    examView = E && !E.submitted ? 'running' : 'setup';

    const save = () => Store.saveExam(E);

    /* ---------- Màn hình chọn đề ---------- */
    function drawSetup() {
      const all = QBank.getActive().filter((q) => !q.needsReview);
      const pool = examSetup.chapter === 'all' ? all : all.filter((q) => q.chapter === examSetup.chapter);
      const reviewCount = QBank.getActive().length - all.length;
      const chapters = QBank.getChapters(all);
      if (examSetup.count !== 'all' && examSetup.count > pool.length) examSetup.count = pool.length >= 10 ? 10 : 'all';
      const nQ = examSetup.count === 'all' ? pool.length : examSetup.count;
      if (!examSetup.minutesEdited) examSetup.minutes = Math.max(1, nQ);
      const history = Store.getExams().slice(0, 5);

      page.innerHTML = `
        <div class="page-head">
          <h1>Thi thử</h1>
          <p class="muted">Đề thi được xáo trộn thứ tự câu hỏi và đáp án, có đồng hồ đếm ngược và chấm điểm theo thang 10.</p>
        </div>
        ${E && E.submitted ? `<div class="notice">Bạn vừa nộp một bài thi (${E.result.score}/10). <button class="btn btn-sm" data-action="viewResult">Xem lại bài làm</button></div>` : ''}
        ${all.length === 0 ? UI.emptyBank() : `
        <div class="card setup-card">
          <label class="field">Phạm vi câu hỏi
            <select data-field="chapter">
              <option value="all" ${examSetup.chapter === 'all' ? 'selected' : ''}>Tất cả chương (${all.length} câu)</option>
              ${chapters.map((c) => `<option value="${esc(c.name)}" ${examSetup.chapter === c.name ? 'selected' : ''}>${esc(c.name)} (${c.count} câu)</option>`).join('')}
            </select>
          </label>
          <div class="field">Số lượng câu hỏi
            <div class="chips">
              ${[10, 20, 30, 40, 50].map((n) => `<button class="chip ${examSetup.count === n ? 'active' : ''}" data-action="count" data-n="${n}" ${n > pool.length ? 'disabled' : ''}>${n}</button>`).join('')}
              <button class="chip ${examSetup.count === 'all' ? 'active' : ''}" data-action="count" data-n="all">Toàn bộ (${pool.length})</button>
            </div>
          </div>
          <label class="field">Thời gian làm bài (phút)
            <input type="number" min="1" max="600" value="${examSetup.minutes}" data-field="minutes">
            <span class="muted small">Mặc định 1 phút/câu. Hết giờ bài thi tự động nộp.</span>
          </label>
          <label class="check"><input type="checkbox" data-field="shuffleOptions" ${examSetup.shuffleOptions ? 'checked' : ''}> Xáo trộn thứ tự đáp án (giữ nguyên đáp án đúng)</label>
          ${reviewCount ? `<p class="muted small">⚠ ${reviewCount} câu "cần kiểm tra" (chưa có đáp án) không được đưa vào đề thi.</p>` : ''}
          <button class="btn btn-primary btn-lg" data-action="start" ${pool.length ? '' : 'disabled'}>Bắt đầu thi (${nQ} câu · ${examSetup.minutes} phút)</button>
        </div>
        ${history.length ? `
          <h2 class="section-title">Lịch sử thi gần đây</h2>
          ${UI.examHistoryTable(history)}
          <p><a href="#/stats">Xem toàn bộ kết quả học tập →</a></p>` : ''}`}`;
    }

    function startExam() {
      const all = QBank.getActive().filter((q) => !q.needsReview);
      const pool = examSetup.chapter === 'all' ? all : all.filter((q) => q.chapter === examSetup.chapter);
      const n = examSetup.count === 'all' ? pool.length : Math.min(examSetup.count, pool.length);
      const minutes = Math.max(1, Math.min(600, Number(examSetup.minutes) || n));
      const picked = shuffle(pool).slice(0, n);
      const now = Date.now();
      E = {
        id: now,
        chapter: examSetup.chapter,
        startedAt: now,
        durationSec: minutes * 60,
        endAt: now + minutes * 60 * 1000,
        shuffleOptions: examSetup.shuffleOptions,
        items: picked.map((q) => {
          const keys = Object.keys(q.options);
          // Không xáo câu Đúng/Sai để giữ thứ tự tự nhiên "Đúng – Sai"
          return { uid: q.uid, order: examSetup.shuffleOptions && !isTrueFalse(q) ? shuffle(keys) : keys };
        }),
        answers: {},
        flagged: {},
        current: 0,
        submitted: false,
      };
      save();
      examView = 'running';
      draw();
      window.scrollTo({ top: 0 });
    }

    /* ---------- Màn hình làm bài ---------- */
    function remainingSec() { return Math.max(0, Math.round((E.endAt - Date.now()) / 1000)); }

    function drawRunning() {
      if (remainingSec() <= 0) { submitExam(true); return; }
      const i = E.current;
      const it = E.items[i];
      const q = QBank.getByUid(it.uid);
      const sel = E.answers[i] || [];
      const answered = Object.values(E.answers).filter((a) => a && a.length).length;
      const grid = E.items.map((_, k) => {
        let c = '';
        if (E.answers[k] && E.answers[k].length) c += ' answered';
        if (E.flagged[k]) c += ' flagged';
        if (k === i) c += ' current';
        return `<button class="num${c}" data-action="jump" data-index="${k}">${k + 1}</button>`;
      }).join('');

      page.innerHTML = `
        <section class="exam">
          <div class="exam-bar">
            <div class="timer" id="examTimer">⏱ <span>${UI.fmtTime(remainingSec())}</span></div>
            <div class="exam-count">Đã làm <b>${answered}</b>/${E.items.length}</div>
            <button class="btn btn-primary" data-action="submit">Nộp bài</button>
          </div>
          <div class="exam-layout">
            <div class="exam-main">
              <article class="q-card">
                <div class="q-top">
                  <span class="q-index">Câu ${i + 1}/${E.items.length}</span>
                  <span class="tag">${esc(q.chapter)}</span>
                  <button class="btn-mark ${E.flagged[i] ? 'on flag' : ''}" data-action="flag">${E.flagged[i] ? '⚑ Chưa chắc chắn' : '⚐ Đánh dấu chưa chắc'}</button>
                </div>
                <div class="q-text">${esc(q.question)}</div>
                ${isMulti(q) ? `<div class="q-hint">Câu nhiều đáp án: chọn ${q.answer.length} phương án.</div>` : ''}
                <div class="options">${optionsHTML(q, it.order, sel, false)}</div>
                ${sel.length ? '<button class="btn btn-ghost btn-sm" data-action="clear">Bỏ chọn</button>' : ''}
              </article>
              <div class="q-nav">
                <button class="btn" data-action="prev" ${i === 0 ? 'disabled' : ''}>← Câu trước</button>
                ${i === E.items.length - 1
                  ? '<button class="btn btn-primary" data-action="submit">Nộp bài</button>'
                  : '<button class="btn btn-primary" data-action="next">Câu tiếp theo →</button>'}
              </div>
            </div>
            <aside class="exam-side card">
              <h3 class="h4">Bảng câu hỏi</h3>
              <div class="num-grid">${grid}</div>
              <div class="legend">
                <span><i class="lg answered"></i>Đã làm</span>
                <span><i class="lg"></i>Chưa làm</span>
                <span><i class="lg flagged"></i>Chưa chắc</span>
              </div>
            </aside>
          </div>
        </section>`;
      startTimer();
    }

    function startTimer() {
      stopTimers();
      timerId = setInterval(() => {
        const left = remainingSec();
        const el = document.getElementById('examTimer');
        if (el) {
          el.querySelector('span').textContent = UI.fmtTime(left);
          el.classList.toggle('low', left <= 60);
        }
        if (left <= 0) { stopTimers(); submitExam(true); }
      }, 1000);
    }

    const go = (k) => { E.current = Math.max(0, Math.min(E.items.length - 1, k)); save(); draw(); };

    function pick(key) {
      const i = E.current;
      const q = QBank.getByUid(E.items[i].uid);
      if (q.options[key] === undefined) return;
      const sel = E.answers[i] || [];
      if (isMulti(q)) E.answers[i] = sel.includes(key) ? sel.filter((k) => k !== key) : [...sel, key];
      else E.answers[i] = [key];
      save();
      draw();
    }

    async function askSubmit() {
      const answered = Object.values(E.answers).filter((a) => a && a.length).length;
      const blank = E.items.length - answered;
      const flagged = Object.values(E.flagged).filter(Boolean).length;
      let msg = `Bạn đã trả lời ${answered}/${E.items.length} câu.`;
      if (blank) msg += ` Còn ${blank} câu chưa trả lời.`;
      if (flagged) msg += ` Có ${flagged} câu đánh dấu chưa chắc chắn.`;
      msg += ' Bạn chắc chắn muốn nộp bài?';
      const ok = await UI.confirm({ title: 'Nộp bài thi?', message: msg, okText: 'Nộp bài', cancelText: 'Làm tiếp' });
      if (ok) submitExam(false);
    }

    /* ---------- Chấm điểm ---------- */
    function submitExam(timeout) {
      if (!E || E.submitted) return;
      stopTimers();
      let correct = 0;
      let wrong = 0;
      let blank = 0;
      E.items.forEach((it, i) => {
        const q = QBank.getByUid(it.uid);
        const sel = E.answers[i] || [];
        if (!sel.length) { blank++; return; }
        const ok = sameSet(sel, q.answer);
        if (ok) correct++; else wrong++;
        Store.recordAnswer(q.uid, ok); // lưu tiến độ + danh sách câu sai
      });
      const total = E.items.length;
      const usedSec = Math.min(E.durationSec, Math.round((Date.now() - E.startedAt) / 1000));
      E.submitted = true;
      E.result = {
        id: E.id,
        date: Date.now(),
        chapter: E.chapter === 'all' ? 'Tất cả chương' : E.chapter,
        total, correct, wrong, blank,
        score: Math.round((correct / total) * 1000) / 100,         // thang 10, 2 chữ số thập phân
        percent: Math.round((correct / total) * 1000) / 10,        // %
        usedSec,
        limitSec: E.durationSec,
        timeout: !!timeout,
      };
      Store.addExam(E.result);
      save();
      App.updateBadges();
      examView = 'result';
      resultFilter = 'all';
      draw();
      window.scrollTo({ top: 0 });
      if (timeout) UI.toast('Hết giờ! Bài thi đã được tự động nộp.', 'info');
    }

    /* ---------- Màn hình kết quả ---------- */
    function drawResult() {
      const R = E.result;
      const verdict = R.score >= 8 ? 'Xuất sắc! 🎉' : R.score >= 6.5 ? 'Khá tốt! 👍' : R.score >= 5 ? 'Đạt — cố gắng thêm nhé!' : 'Chưa đạt — hãy ôn lại các câu sai.';
      const rows = E.items.map((it, i) => {
        const q = QBank.getByUid(it.uid);
        const sel = E.answers[i] || [];
        const status = !sel.length ? 'blank' : sameSet(sel, q.answer) ? 'correct' : 'wrong';
        return { it, i, q, sel, status, flagged: !!E.flagged[i] };
      });
      const shown = rows.filter((r) => resultFilter === 'all' || (resultFilter === 'flagged' ? r.flagged : r.status === resultFilter));
      const label = { correct: ['Đúng', 'pill-ok'], wrong: ['Sai', 'pill-error'], blank: ['Chưa trả lời', 'pill-review'] };
      const count = (st) => rows.filter((r) => r.status === st).length;
      const chip = (k, t, n) => `<button class="chip ${resultFilter === k ? 'active' : ''}" data-action="filter" data-f="${k}">${t} (${n})</button>`;

      const review = shown.map((r) => `
        <div class="review-item card st-${r.status}">
          <div class="q-top">
            <span class="q-index">Câu ${r.i + 1}</span>
            <span class="pill ${label[r.status][1]}">${label[r.status][0]}</span>
            ${r.flagged ? '<span class="pill pill-dup">⚑ Chưa chắc</span>' : ''}
            <span class="tag">${esc(r.q.chapter)}</span>
          </div>
          <div class="q-text">${esc(r.q.question)}</div>
          <div class="options readonly">${optionsHTML(r.q, r.it.order, r.sel, true)}</div>
          ${r.status === 'blank' ? `<div class="answer-line"><span>Đáp án đúng:</span>${correctText(r.q, r.it.order)}</div>` : ''}
          ${r.q.explanation ? `<div class="fb-exp"><b>Giải thích:</b> ${esc(r.q.explanation)}</div>` : ''}
        </div>`).join('');

      page.innerHTML = `
        <section class="result">
          <div class="result-hero card">
            <div class="score-ring" style="--p:${R.percent}">
              <div><b>${R.score}</b><span>/10</span></div>
            </div>
            <div>
              <h1 class="h2">Kết quả bài thi</h1>
              <p class="verdict">${verdict}</p>
              <p class="muted small">${esc(R.chapter)} · ${UI.fmtDate(R.date)}${R.timeout ? ' · Tự động nộp khi hết giờ' : ''}</p>
            </div>
          </div>
          <div class="stat-grid">
            <div class="stat"><b>${R.total}</b><span>Tổng số câu</span></div>
            <div class="stat ok"><b>${R.correct}</b><span>Số câu đúng</span></div>
            <div class="stat bad"><b>${R.wrong}</b><span>Số câu sai</span></div>
            <div class="stat warn"><b>${R.blank}</b><span>Chưa trả lời</span></div>
            <div class="stat primary"><b>${R.score}</b><span>Điểm (thang 10)</span></div>
            <div class="stat"><b>${R.percent}%</b><span>Tỷ lệ chính xác</span></div>
            <div class="stat"><b>${UI.fmtTime(R.usedSec)}</b><span>Thời gian hoàn thành</span></div>
          </div>
          <div class="btn-row">
            <button class="btn btn-primary" data-action="newExam">Làm bài thi mới</button>
            ${R.wrong + R.blank ? '<button class="btn" data-action="practiceWrong">Luyện lại câu sai / chưa làm</button>' : ''}
            <a class="btn" href="#/">Về trang chủ</a>
          </div>
          <h2 class="section-title">Xem lại bài làm</h2>
          <div class="chips">
            ${chip('all', 'Tất cả', rows.length)}${chip('wrong', 'Sai', count('wrong'))}${chip('blank', 'Chưa trả lời', count('blank'))}${chip('correct', 'Đúng', count('correct'))}${chip('flagged', 'Chưa chắc', rows.filter((r) => r.flagged).length)}
          </div>
          <div class="list">${review || '<p class="muted">Không có câu nào.</p>'}</div>
        </section>`;
    }

    function draw() {
      if (examView === 'running' && E && !E.submitted) drawRunning();
      else if (examView === 'result' && E && E.submitted) drawResult();
      else { examView = 'setup'; drawSetup(); }
    }

    bindActions(page, {
      count: (el) => { examSetup.count = el.dataset.n === 'all' ? 'all' : Number(el.dataset.n); draw(); },
      start: startExam,
      viewResult: () => { examView = 'result'; draw(); },
      opt: (el) => pick(el.dataset.key),
      clear: () => { delete E.answers[E.current]; save(); draw(); },
      flag: () => { E.flagged[E.current] = !E.flagged[E.current]; save(); draw(); },
      prev: () => go(E.current - 1),
      next: () => go(E.current + 1),
      jump: (el) => go(Number(el.dataset.index)),
      submit: askSubmit,
      filter: (el) => { resultFilter = el.dataset.f; draw(); },
      newExam: () => { Store.clearExam(); E = null; examView = 'setup'; draw(); },
      practiceWrong: () => {
        const list = E.items.filter((it, i) => {
          const sel = E.answers[i] || [];
          return !sel.length || !sameSet(sel, QBank.getByUid(it.uid).answer);
        }).map((it) => QBank.getByUid(it.uid));
        startSession('practice', { title: 'Luyện lại câu sai của bài thi', list });
      },
    });
    page.addEventListener('change', (e) => {
      const f = e.target.dataset.field;
      if (f === 'chapter') { examSetup.chapter = e.target.value; draw(); }
      else if (f === 'minutes') { examSetup.minutes = Math.max(1, Math.min(600, Number(e.target.value) || 1)); examSetup.minutesEdited = true; draw(); }
      else if (f === 'shuffleOptions') examSetup.shuffleOptions = e.target.checked;
    });
    App.setKeyHandler((e) => {
      if (examView !== 'running' || !E || E.submitted) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(E.current + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(E.current - 1); }
      else {
        const k = keyToIndex(e);
        const order = E.items[E.current].order;
        if (k >= 0 && k < order.length) { e.preventDefault(); pick(order[k]); }
      }
    });
    draw();
  }

  return {
    stopTimers, shuffle, sameSet, isTrueFalse,
    renderPracticePage, renderWrongPage, renderFlashcardPage, renderExamPage,
    practiceOne, startSession,
  };
})();
