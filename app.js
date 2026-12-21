(() => {
  'use strict';

  const CASES = [
    {
      id: 'safari',
      number: '01',
      kind: 'Debug',
      prompt: 'Checkout does nothing on Safari. Orders are down. Find the bug and fix it — without breaking Chrome.',
      steps: [
        {
          label: 'Read',
          title: 'Found the failure',
          summary: 'Safari chokes on `structuredClone(cart)` in `checkout.ts`. The cart holds a discount function.'
        },
        {
          label: 'Plan',
          title: 'Wrote a small plan',
          summary: 'Reproduce in WebKit → copy only plain cart data → add a Safari regression test → run checkout tests in 3 browsers.'
        },
        {
          label: 'Fix',
          title: 'Patched one file',
          summary: 'Replaced `structuredClone(cart)` with a six-line `copyCart()` helper. Payment code untouched.'
        },
        {
          label: 'Check',
          title: 'Tried to break it',
          summary: '48 tests pass. Checkout works in Safari 17, Chrome and Firefox. New test covers a cart with a discount function.'
        }
      ],
      result: {
        verdict: 'Fixed. 48 tests pass.',
        paragraphs: [
          'Safari failed because the cart carried a discount function, which `structuredClone` cannot copy. I replaced it with a small helper that copies only the plain cart fields.',
          'Checkout now submits in Safari, Chrome and Firefox. The payment flow is unchanged.'
        ],
        caveat: 'I tested the card path, not Apple Pay. Give that one a manual click before you ship.'
      },
      receipts: {
        note: 'Attached to case 01',
        done: [
          '`lib/cart.ts` — added `copyCart()`',
          '`lib/checkout.ts` — uses the helper',
          '`tests/cart.test.ts` — new Safari regression test',
          '14 lines changed'
        ],
        checked: [
          '`npm test` — 48 passed, 0 failed',
          'Playwright — Safari, Chrome, Firefox',
          'No new console errors'
        ],
        open: [
          'Apple Pay not clicked through',
          'No deploy made',
          'Refund path out of scope'
        ]
      }
    },
    {
      id: 'contracts',
      number: '02',
      kind: 'Read closely',
      prompt: 'Read these four supplier contracts. Flag auto-renewals, price hikes and notice periods. Quote the exact clause so I can check it.',
      steps: [
        {
          label: 'Read',
          title: 'Read all four',
          summary: 'Read 68 pages across four PDFs. Pulled out 23 dates and 9 money clauses.'
        },
        {
          label: 'Plan',
          title: 'Picked the lens',
          summary: 'Check renewal, price change, notice, termination and liability in every contract. Same questions, same order.'
        },
        {
          label: 'Flag',
          title: 'Built the clause table',
          summary: 'Found 2 auto-renewal traps, 1 uncapped price rise and 1 missing notice period.'
        },
        {
          label: 'Check',
          title: 'Re-opened the pages',
          summary: 'Matched each quote to its page and clause. Marked 3 gaps as “not stated” instead of filling them in.'
        }
      ],
      result: {
        verdict: 'Two traps worth a conversation.',
        paragraphs: [
          'Northwind Supply auto-renews for 24 months unless you give notice 90 days early (p. 4, §7.2). Your notice date is 14 Feb 2027.',
          'PixelPrint can raise prices twice a year with no cap (p. 2, §3.1). The other two contracts set a 5% yearly cap.'
        ],
        caveat: 'I am not your lawyer. Meridian’s notice period is not in the document set. I marked it “not stated” and did not guess.'
      },
      receipts: {
        note: 'Attached to case 02',
        done: [
          'Clause table — 4 contracts, 12 terms',
          'Flags sorted by money risk',
          'Exact quotes with page and section'
        ],
        checked: [
          '`northwind_msa.pdf` p. 4 §7.2',
          '`pixelprint_terms.pdf` p. 2 §3.1',
          'All 12 quotes re-opened once'
        ],
        open: [
          'Meridian notice period: not stated',
          'No legal review',
          'Signed copies not checked'
        ]
      }
    },
    {
      id: 'launch',
      number: '03',
      kind: 'Get organized',
      prompt: 'We’re launching booking tools on Jan 12. Read this 43-message thread. Build the launch plan with owners and dates — and tell me what blocks the date.',
      steps: [
        {
          label: 'Read',
          title: 'Read the whole thread',
          summary: '43 messages, 4 people, 1 shared doc and 2 spreadsheets. Found 14 tasks and 3 dates that disagree.'
        },
        {
          label: 'Plan',
          title: 'Chose the spine',
          summary: 'Group by launch day: must ship, should ship, can wait. Keep the Jan 12 date fixed and test it.'
        },
        {
          label: 'Draft',
          title: 'Wrote the plan',
          summary: 'Assigned 12 tasks to 4 owners. Pulled 2 blockers out of side comments everyone else missed.'
        },
        {
          label: 'Check',
          title: 'Stress-tested the dates',
          summary: 'Worked backwards from Jan 12. Two tasks land on the same day. Moved one earlier and flagged the missing screenshot.'
        }
      ],
      result: {
        verdict: 'Jan 12 holds — if one decision lands by Dec 29.',
        paragraphs: [
          'The plan has 14 tasks, 4 owners and one critical path. The help-center article needs a screenshot nobody has taken yet. The migration script has no owner.',
          'I moved the pricing-page copy two days earlier so design is not waiting on launch morning. You still need to choose the refund-flow wording by 29 Dec.'
        ],
        caveat: 'Two messages contradict each other on the beta group size. I used the newer number (40) and listed it as a decision, not a fact.'
      },
      receipts: {
        note: 'Attached to case 03',
        done: [
          'Launch plan — 14 tasks, 4 owners',
          'Critical path — 6 tasks to Jan 12',
          'Decision list — 2 items for you'
        ],
        checked: [
          'Msg #7, #19, #31 — launch date',
          'Msg #22 vs #38 — beta size',
          'Dates checked backwards from Jan 12'
        ],
        open: [
          'Refund wording — decide by 29 Dec',
          'Help-center screenshot — no owner',
          'Migration script — needs an owner'
        ]
      }
    }
  ];

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const pad = (value) => String(value).padStart(2, '0');
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
  const fmt = (value) => escapeHtml(value).replace(/`([^`]+)`/g, '<code>$1</code>');
  const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Header and mobile menu ---------- */
  const header = $('.site-header');
  const navToggle = $('.nav-toggle');

  const setMenu = (open) => {
    header.classList.toggle('nav-open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  };

  navToggle.addEventListener('click', () => setMenu(!header.classList.contains('nav-open')));
  $$('.nav-menu a').forEach((link) => link.addEventListener('click', () => setMenu(false)));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && header.classList.contains('nav-open')) {
      setMenu(false);
      navToggle.focus();
    }
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 900) setMenu(false);
  });

  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  /* ---------- Task lab ---------- */
  const lab = {
    current: CASES[0],
    activeStep: CASES[0].steps.length,
    running: false,
    timer: null,
    copyTimer: null
  };

  const els = {
    tabs: $$('.case-tab'),
    folderLabel: $('#folder-label'),
    workbench: $('#workbench'),
    wbId: $('#wb-id'),
    prompt: $('#case-prompt'),
    progress: $('#progress'),
    steps: $('#steps'),
    runStatus: $('#run-status'),
    skipBtn: $('#skip-run'),
    answer: $('#answer-area'),
    receipts: $('#receipts'),
    receiptsNote: $('#receipts-note'),
    replayBtn: $('#replay-run'),
    replayLabel: $('#replay-label'),
    copyBtn: $('#copy-answer'),
    copyLabel: $('#copy-label')
  };

  const stepState = (index) => {
    if (index < lab.activeStep) return 'done';
    if (lab.running && index === lab.activeStep) return 'active';
    return 'todo';
  };

  const stepsMarkup = (current) => current.steps.map((step, index) => {
    const state = stepState(index);
    const marker = state === 'done'
      ? icon('check')
      : state === 'active'
        ? '<span class="active-dot"></span>'
        : pad(index + 1);
    const copy = state === 'todo' ? '' : `<p class="step-copy">${fmt(step.summary)}</p>`;
    return `
      <li class="step ${state}">
        <div class="step-head">
          <span class="step-marker" aria-hidden="true">${marker}</span>
          <span class="step-label">${escapeHtml(step.label)}</span>
        </div>
        <h4 class="step-title">${escapeHtml(step.title)}</h4>
        ${copy}
      </li>`;
  }).join('');

  const answerMarkup = (current) => `
    <div class="answer-card">
      <div class="answer-head">
        <span class="answer-label">Nerdvark’s answer</span>
        <span class="answer-stamp">${icon('check')} Checked</span>
      </div>
      <h3 class="answer-verdict">${fmt(current.result.verdict)}</h3>
      <div class="answer-body">
        ${current.result.paragraphs.map((paragraph) => `<p>${fmt(paragraph)}</p>`).join('')}
      </div>
      <div class="caveat">
        <span class="caveat-label">One thing to know</span>
        <p>${fmt(current.result.caveat)}</p>
      </div>
    </div>`;

  const receiptsMarkup = (current) => {
    const columns = [
      { title: 'What Nerdvark did', className: 'r-done', items: current.receipts.done },
      { title: 'How it checked', className: 'r-checked', items: current.receipts.checked },
      { title: 'Left open for you', className: 'r-open', items: current.receipts.open }
    ];
    return columns.map((column) => `
      <section class="receipt-col ${column.className}" aria-label="${column.title}">
        <h4>${column.title}</h4>
        <ul>${column.items.map((item) => `<li>${fmt(item)}</li>`).join('')}</ul>
      </section>`).join('');
  };

  const renderLab = () => {
    const current = lab.current;
    const total = current.steps.length;

    els.tabs.forEach((tab) => {
      const selected = tab.dataset.case === current.id;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });

    els.folderLabel.textContent = `Case ${current.number} · ${current.kind}`;
    els.workbench.setAttribute('aria-labelledby', `case-tab-${current.id}`);
    els.wbId.textContent = `Case ${current.number} / ${current.kind}`;
    els.prompt.textContent = current.prompt;
    els.receiptsNote.textContent = current.receipts.note;
    els.workbench.classList.toggle('is-running', lab.running);

    els.progress.innerHTML = current.steps.map((_, index) => {
      const classes = ['progress-seg'];
      if (index < lab.activeStep) classes.push('is-done');
      if (lab.running && index === lab.activeStep) classes.push('is-active');
      return `<span class="${classes.join(' ')}"></span>`;
    }).join('');

    els.steps.innerHTML = stepsMarkup(current);

    els.runStatus.textContent = lab.running
      ? `Step ${lab.activeStep + 1} of ${total} · ${current.steps[lab.activeStep].label}`
      : `Run complete · ${total} of ${total} steps`;

    els.replayBtn.disabled = lab.running;
    els.replayLabel.textContent = lab.running ? 'Running…' : 'Replay run';
    els.copyBtn.disabled = lab.running;
    els.skipBtn.hidden = !lab.running;

    if (lab.running) {
      els.answer.innerHTML = `
        <div class="answer-pending">
          <span class="pending-spinner" aria-hidden="true">${icon('star')}</span>
          <strong>Nerdvark is checking its work…</strong>
          <span>The answer appears when the run finishes.</span>
        </div>`;
      els.receipts.innerHTML = '<div class="receipts-pending">Receipts appear when the run finishes.</div>';
    } else {
      els.answer.innerHTML = answerMarkup(current);
      els.receipts.innerHTML = receiptsMarkup(current);
    }
  };

  const stopTimer = () => {
    if (lab.timer) {
      clearTimeout(lab.timer);
      lab.timer = null;
    }
  };

  const finishRun = () => {
    stopTimer();
    lab.running = false;
    lab.activeStep = lab.current.steps.length;
    renderLab();
  };

  const startRun = () => {
    stopTimer();
    lab.running = true;
    lab.activeStep = 0;
    renderLab();

    const tick = () => {
      if (!lab.running) return;
      lab.timer = setTimeout(() => {
        if (lab.activeStep < lab.current.steps.length - 1) {
          lab.activeStep += 1;
          renderLab();
          tick();
        } else {
          lab.timer = null;
          finishRun();
        }
      }, motionQuery.matches ? 360 : 1150);
    };
    tick();
  };

  const selectCase = (id) => {
    const next = CASES.find((item) => item.id === id);
    if (!next) return;
    if (lab.timer) {
      clearTimeout(lab.timer);
      lab.timer = null;
    }
    lab.current = next;
    lab.running = false;
    lab.activeStep = next.steps.length;
    renderLab();
  };

  const fallbackCopy = (text) => {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    const ok = document.execCommand('copy');
    helper.remove();
    if (!ok) throw new Error('Copy failed');
  };

  const copyAnswer = async () => {
    if (lab.running) return;
    const current = lab.current;
    const text = [
      `Nerdvark’s answer — ${current.kind}`,
      current.prompt,
      '',
      current.result.verdict,
      '',
      ...current.result.paragraphs,
      '',
      `One thing to know: ${current.result.caveat}`,
      '',
      'Sample run from the Nerdvark task lab.'
    ].join('\n');

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        fallbackCopy(text);
      }
      els.copyLabel.textContent = 'Copied!';
      els.copyBtn.classList.add('is-copied');
    } catch {
      els.copyLabel.textContent = 'Copy failed';
    }

    clearTimeout(lab.copyTimer);
    lab.copyTimer = setTimeout(() => {
      els.copyLabel.textContent = 'Copy answer';
      els.copyBtn.classList.remove('is-copied');
    }, 1800);
  };

  els.tabs.forEach((tab) => {
    tab.addEventListener('click', () => selectCase(tab.dataset.case));
    tab.addEventListener('keydown', (event) => {
      const index = els.tabs.indexOf(tab);
      let nextIndex = null;
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') nextIndex = (index + 1) % els.tabs.length;
      if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') nextIndex = (index - 1 + els.tabs.length) % els.tabs.length;
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = els.tabs.length - 1;
      if (nextIndex === null) return;
      event.preventDefault();
      const nextTab = els.tabs[nextIndex];
      nextTab.focus();
      selectCase(nextTab.dataset.case);
    });
  });

  els.replayBtn.addEventListener('click', startRun);
  els.skipBtn.addEventListener('click', finishRun);
  els.copyBtn.addEventListener('click', copyAnswer);

  renderLab();

  /* ---------- FAQ: one answer open at a time ---------- */
  const faqItems = $$('.faq-item');
  faqItems.forEach((item) => {
    item.addEventListener('toggle', () => {
      if (!item.open) return;
      faqItems.forEach((other) => {
        if (other !== item) other.open = false;
      });
    });
  });

  /* ---------- Reveal on scroll ---------- */
  const revealItems = $$('[data-reveal]');
  if ('IntersectionObserver' in window && !motionQuery.matches) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -5% 0px' });
    revealItems.forEach((item) => observer.observe(item));
  } else {
    revealItems.forEach((item) => item.classList.add('is-visible'));
  }

  /* ---------- Footer year ---------- */
  const year = $('#year');
  if (year) year.textContent = String(new Date().getFullYear());
})();
