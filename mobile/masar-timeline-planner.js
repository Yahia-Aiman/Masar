/* Masar Horizontal Academic Timeline Planner (shared between Desktop & Mobile PWA) */
(function (global) {
  'use strict';

  const MONTHS_AR = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
  ];
  const DAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  const state = {
    offsetDays: -1, // Starts 1 day before local today
    courseFilter: '',
    manualMoved: false,
    lastTodayKey: '',
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => (
      ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
    ));
  }

  function localDayKey(dt) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function parseDay(key) {
    const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  }

  function addDaysToKey(key, delta) {
    const d = parseDay(key) || new Date();
    d.setDate(d.getDate() + delta);
    return localDayKey(d);
  }

  function diffDays(aKey, bKey) {
    const a = parseDay(aKey);
    const b = parseDay(bKey);
    if (!a || !b) return 0;
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcA - utcB) / 86400000);
  }

  function safeColor(c) {
    const s = String(c || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s : '#bba6ff';
  }

  function colorOfSafe(fn, cObj) {
    return safeColor(fn ? fn(cObj) : (cObj && cObj.color));
  }

  function windowSize() {
    const w = typeof global.innerWidth === 'number' ? global.innerWidth : 1200;
    if (w >= 1010) return 10;
    if (w >= 790) return 8;
    return 7;
  }

  let _lastBp = '';
  let _resizeTimer = null;
  function _bpKey() {
    const w = typeof global.innerWidth === 'number' ? global.innerWidth : 1200;
    return (w >= 1010 ? 'lg' : w >= 790 ? 'md' : w > 690 ? 'sm' : 'xs');
  }
  if (typeof global.addEventListener === 'function') {
    _lastBp = _bpKey();
    global.addEventListener('resize', () => {
      clearTimeout(_resizeTimer);
      _resizeTimer = setTimeout(() => {
        const bp = _bpKey();
        if (bp !== _lastBp) {
          _lastBp = bp;
          if (typeof global.render === 'function' && document.querySelector('.mtp-root')) {
            global.render();
          }
        }
      }, 150);
    });
  }

  function syncTodayBaseline() {
    const tk = localDayKey(new Date());
    if (state.lastTodayKey && state.lastTodayKey !== tk && !state.manualMoved) {
      state.offsetDays = -1;
    }
    state.lastTodayKey = tk;
    return tk;
  }

  function move(dir) {
    state.manualMoved = true;
    state.offsetDays += (dir < 0 ? -1 : 1) * windowSize();
  }

  function goToday() {
    state.manualMoved = false;
    state.offsetDays = -1;
  }

  function setCourseFilter(cid) {
    state.courseFilter = String(cid || '');
  }

  function formatShortRange(aKey, bKey) {
    const a = parseDay(aKey);
    const b = parseDay(bKey);
    if (!a || !b) return '';
    if (aKey === bKey) return a.getDate() + ' ' + MONTHS_AR[a.getMonth()];
    if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
      return a.getDate() + '–' + b.getDate() + ' ' + MONTHS_AR[a.getMonth()];
    }
    return a.getDate() + ' ' + MONTHS_AR[a.getMonth()] + ' – ' + b.getDate() + ' ' + MONTHS_AR[b.getMonth()];
  }

  function taskSpan(t, fallbackParts) {
    const p = fallbackParts ? fallbackParts(t) : null;
    const endKey = (p && p.hasDate && p.day) ? p.day : (String(t.dueAt || t.date || '').slice(0, 10));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endKey)) return null;
    let startKey = endKey;
    if (t.type !== 'exam') {
      const rawStart = String(t.startDate || t.studyStart || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawStart) && rawStart <= endKey) {
        startKey = rawStart;
      } else if (Array.isArray(t.studyBlocks) && t.studyBlocks.length) {
        for (const sb of t.studyBlocks) {
          const sd = String((sb && sb.date) || '').slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(sd) && sd <= endKey && diffDays(endKey, sd) <= 14 && sd < startKey) {
            startKey = sd;
          }
        }
      }
    }
    const timeStr = (p && p.time) ? p.time : (String(t.time || '').slice(0, 5) || '');
    return { startKey, endKey, timeStr };
  }

  function render(opts) {
    const options = opts || {};
    const todayKey = syncTodayBaseline();
    const n = windowSize();
    const winStartKey = addDaysToKey(todayKey, state.offsetDays);
    const winEndKey = addDaysToKey(winStartKey, n - 1);
    const startDt = parseDay(winStartKey);
    const endDt = parseDay(winEndKey);
    const monthTitle = MONTHS_AR[startDt.getMonth()] + ' ' + startDt.getFullYear()
      + (startDt.getMonth() !== endDt.getMonth() || startDt.getFullYear() !== endDt.getFullYear()
        ? (' – ' + MONTHS_AR[endDt.getMonth()] + ' ' + endDt.getFullYear())
        : '');

    const allCourses = Array.isArray(options.courses) ? options.courses : [];
    const allTasks = Array.isArray(options.tasks) ? options.tasks : [];
    const isDoneFn = options.isDone || ((t) => Boolean(t.completed || t.status === 'done'));
    const colorOf = options.colorOf || ((c) => (c && c.color) || '#bba6ff');
    const nameOf = options.nameOf || ((c) => (c && c.name) || 'مادة');
    const partsFn = options.taskLocalParts || null;

    const mapped = [];
    for (const t of allTasks) {
      if (!t || (state.courseFilter && String(t.courseId || '') !== state.courseFilter)) continue;
      const sp = taskSpan(t, partsFn);
      if (!sp) continue;
      mapped.push({
        task: t,
        id: String(t.id || ''),
        courseId: String(t.courseId || ''),
        title: String(t.title || 'مهمة'),
        isExam: t.type === 'exam',
        done: Boolean(isDoneFn(t)),
        a: diffDays(sp.startKey, winStartKey),
        b: diffDays(sp.endKey, winStartKey),
        startKey: sp.startKey,
        endKey: sp.endKey,
        timeStr: sp.timeStr,
        location: String(t.location || ''),
      });
    }

    const dayIndices = [];
    for (let i = 0; i < n; i++) dayIndices.push(i);
    const todayIdx = diffDays(todayKey, winStartKey);

    const courseOpts = '<option value="">كل المواد</option>' + allCourses.map((c) => {
      const cid = String(c.id || '');
      return '<option value="' + esc(cid) + '"' + (cid === state.courseFilter ? ' selected' : '') + '>' + esc(nameOf(c)) + '</option>';
    }).join('');

    let html = '<div class="mtp-root" style="--mtp-n:' + n + ';--mtp-today:' + todayIdx + '">';
    html += '<div class="mtp-bar">' +
      '<div class="mtp-nav">' +
      '<span class="mtp-range">' + esc(monthTitle) + '</span>' +
      '<button type="button" class="ico" data-act="mtpPrev" aria-label="الفترة السابقة" title="الفترة السابقة">&#8250;</button>' +
      '<button type="button" class="ico" data-act="mtpNext" aria-label="الفترة التالية" title="الفترة التالية">&#8249;</button>' +
      (todayIdx < 0 || todayIdx >= n ? '<button type="button" class="filter accent" data-act="mtpToday">اليوم</button>' : '') +
      '<select class="mtp-filter" data-act-change="mtpCourse" aria-label="تصفية المواد">' + courseOpts + '</select>' +
      '</div>' +
      '<div class="mtp-legend">' +
      '<span><i></i>مذاكرة</span>' +
      '<span><i class="mtp-leg-diamond"></i>امتحان</span>' +
      '<span><i class="mtp-leg-today"></i>اليوم</span>' +
      '</div></div>';

    html += '<div class="mtp-grid-wrap"><div class="mtp-axis"><div class="mtp-axis-label">المادة والتقدّم</div><div class="mtp-days">';
    for (const i of dayIndices) {
      const dk = addDaysToKey(winStartKey, i);
      const dt = parseDay(dk);
      const isT = dk === todayKey;
      html += '<button type="button" class="mtp-tick' + (isT ? ' is-today' : '') + '" data-act="mtpDay" data-v="' + esc(dk) + '" aria-label="' + esc(DAYS_AR[dt.getDay()] + ' ' + dt.getDate() + ' ' + MONTHS_AR[dt.getMonth()]) + '">' +
        '<span>' + (isT ? 'اليوم' : DAYS_AR[dt.getDay()]) + '</span>' +
        '<strong>' + dt.getDate() + '</strong></button>';
    }
    html += '</div></div>';

    const laneCourses = allCourses.filter((c) => {
      const cid = String(c.id || '');
      if (state.courseFilter) return cid === state.courseFilter;
      return mapped.some((ev) => ev.courseId === cid && ev.a < n && ev.b >= 0);
    });

    if (!laneCourses.length) {
      if (!allCourses.length) {
        html += '<div class="mtp-empty" style="display:flex;flex-direction:column;align-items:center;gap:10px;padding:24px 16px">' +
          '<span>لا توجد مواد بعد في هذا الحساب — أضف مادة جديدة أو اختر من الكتالوج لتبدأ.</span>' +
          '<div class="row" style="gap:8px;flex-wrap:wrap;justify-content:center">' +
          '<button type="button" class="primary" data-act="courses">+ إضافة مادة</button>' +
          '<button type="button" class="soft" data-act="openCatalogPicker">اختيار من الكتالوج</button>' +
          '</div></div>';
      } else {
        html += '<div class="mtp-empty">لا توجد مواعيد في هذه الفترة — استخدم الأسهم أو «مهمة جديدة».</div>';
      }
    } else {
      for (const c of laneCourses) {
        const cid = String(c.id || '');
        const cColor = colorOfSafe(colorOf, c);
        const cTasks = allTasks.filter((t) => t && String(t.courseId || '') === cid);
        const total = cTasks.length;
        const done = cTasks.filter((t) => isDoneFn(t)).length;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;

        const laneEvs = mapped
          .filter((ev) => ev.courseId === cid && ev.a < n && ev.b >= 0)
          .sort((x, y) => (x.a - y.a) || x.id.localeCompare(y.id));

        const trackEnds = [];
        let blocksHtml = '';
        for (const ev of laneEvs) {
          const l = Math.max(0, ev.a);
          const r = Math.min(n - 1, ev.b);
          const w = Math.max(1, r - l + 1);
          let track = trackEnds.findIndex((endVal) => endVal < l);
          if (track === -1) track = trackEnds.length;
          trackEnds[track] = r;

          const aLabel = ev.title + ' · ' + nameOf(c) + ' · ' + formatShortRange(ev.startKey, ev.endKey)
            + (ev.timeStr ? (' · ' + ev.timeStr) : '')
            + (ev.location ? (' · ' + ev.location) : '');
          const isSingle = !ev.isExam && w === 1;
          const subLabel = ev.done
            ? 'مكتمل'
            : (isSingle ? (ev.timeStr || formatShortRange(ev.startKey, ev.endKey)) : formatShortRange(ev.startKey, ev.endKey));
          const bodyHtml = ev.isExam
            ? ('<span class="mtp-exam-top"><span class="mtp-diamond" aria-hidden="true"></span><bdi>' + esc(ev.timeStr || 'امتحان') + '</bdi></span>' +
              '<small class="mtp-exam-name"><bdi dir="auto">' + esc(ev.title) + '</bdi></small>')
            : ('<span class="mtp-block-body"><strong>' + (ev.done ? '<span class="mtp-check" aria-hidden="true">✓</span>' : '') + '<bdi dir="auto">' + esc(ev.title) + '</bdi></strong><small>' + esc(subLabel) + '</small></span>');

          blocksHtml += '<button type="button" class="mtp-block' + (ev.isExam ? ' is-exam' : '') + (isSingle ? ' is-single' : '') + (ev.done ? ' is-done' : '') + '" ' +
            'style="--mtp-r:' + l + ';--mtp-w:' + w + ';--mtp-track:' + track + '" ' +
            'data-act="detail" data-v="' + esc(ev.id) + '" ' +
            'title="' + esc(aLabel) + '" aria-label="' + esc(aLabel) + '">' + bodyHtml + '</button>';
        }

        const isStacked = (typeof global.innerWidth === 'number' && global.innerWidth <= 690);
        const laneH = (isStacked ? 66 : 74) + Math.max(0, trackEnds.length - 1) * (isStacked ? 56 : 60);

        html += '<div class="mtp-lane" style="--c:' + esc(cColor) + '">' +
          '<button type="button" class="mtp-lane-info" data-act="course" data-v="' + esc(cid) + '">' +
          '<span class="mtp-lane-title"><span class="mtp-dot"></span><bdi dir="auto">' + esc(nameOf(c)) + '</bdi></span>' +
          '<span class="mtp-prog-row"><span class="mtp-prog-track"><i style="width:' + pct + '%"></i></span><small><bdi>' + done + '/' + total + '</bdi></small></span>' +
          '</button>' +
          '<div class="mtp-cells" style="height:' + laneH + 'px">' +
          dayIndices.map((i) => '<div class="mtp-slot' + (i === todayIdx ? ' is-today' : '') + '"></div>').join('') +
          (todayIdx >= 0 && todayIdx < n ? '<i class="mtp-today-line" aria-hidden="true"></i>' : '') +
          blocksHtml + '</div></div>';
      }
    }
    html += '</div>';

    // Upcoming 4 uncompleted exams
    const upcomingExams = mapped
      .filter((ev) => ev.isExam && !ev.done && ev.endKey >= todayKey)
      .sort((x, y) => x.endKey.localeCompare(y.endKey) || x.timeStr.localeCompare(y.timeStr))
      .slice(0, 4);
    html += '<div class="mtp-upcoming-head"><h3>الامتحانات القادمة</h3>' +
      '<button type="button" class="filter accent" data-act="mtpAllExams">عرض الكل &#8249;</button></div>';
    if (!upcomingExams.length) {
      html += '<div class="mtp-empty" style="padding:16px">لا توجد امتحانات قادمة حالياً.</div>';
    } else {
      html += '<div class="mtp-exams-grid">';
      for (const ex of upcomingExams) {
        const dt = parseDay(ex.endKey);
        const cObj = allCourses.find((c) => String(c.id || '') === ex.courseId);
        const cColor = colorOfSafe(colorOf, cObj);
        html += '<button type="button" class="mtp-exam-card" style="--c:' + esc(cColor) + '" data-act="detail" data-v="' + esc(ex.id) + '">' +
          '<span class="mtp-date-tile"><b>' + dt.getDate() + '</b>' + esc(MONTHS_AR[dt.getMonth()]) + '</span>' +
          '<span class="mtp-exam-meta"><strong><bdi>' + esc(ex.title) + '</bdi></strong>' +
          '<small><bdi>' + esc(nameOf(cObj)) + '</bdi>' + (ex.timeStr ? (' · ' + esc(ex.timeStr)) : '') + (ex.location ? (' · ' + esc(ex.location)) : '') + '</small>' +
          '</span></button>';
      }
      html += '</div>';
    }

    html += '</div>';
    return html;
  }

  global.MasarTimelinePlanner = {
    state,
    render,
    move,
    goToday,
    setCourseFilter,
    windowSize,
  };
})(typeof window !== 'undefined' ? window : this);
