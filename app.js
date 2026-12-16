(function (root, factory) {
  var dataLib = typeof module === 'object' && module.exports ? require('./demo_data.js') : root.AriesDemoData;
  var apiLib = typeof module === 'object' && module.exports ? require('./demo_api.js') : root.AriesDemoApi;
  var mod = factory(dataLib, apiLib, root);
  if (typeof module === 'object' && module.exports) {
    module.exports = mod;
  }
  root.AriesJourneyPortfolioApp = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DemoData, DemoApi, root) {
  'use strict';

  var escapeHtml = DemoApi.escapeHtml;
  var csvCell = DemoApi.csvCell;

  function ratingClass(rating) {
    var val = String(rating || '').trim();
    if (val === 'Extreme' || val === 'High') return 'High';
    if (val === 'Moderate' || val === 'Medium') return 'Medium';
    if (val === 'Low') return 'Low';
    return 'Pending';
  }

  function contextualStatusMeta(review) {
    if (!review) {
      return { cls: 'stale', label: 'No readiness check run yet' };
    }
    if (review.is_current === false) {
      return { cls: 'stale', label: 'Register edited — Refresh Readiness Check' };
    }
    return { cls: 'current', label: 'Current against register (Simulated rules)' };
  }

  function exportScorecardCsvText(project, risks, refs) {
    var cols = (refs && refs.columns) || [];
    var rows = [];
    rows.push([
      '# SIMULATED AI / DEMO ONLY — FICTIONAL DATA & ILLUSTRATIVE SCORING',
      'Project: ' + ((project && project.name) || 'Demo Project'),
      'Not Approved Institutional Methodologies',
    ].map(csvCell).join(','));
    rows.push(cols.map(function (c) { return csvCell(c.label); }).join(','));
    (risks || []).filter(function (r) { return !r.is_archived; }).forEach(function (r) {
      rows.push(cols.map(function (c) { return csvCell(r[c.key]); }).join(','));
    });
    return rows.join('\r\n') + '\r\n';
  }

  function workflowStageMeta(assessment) {
    var wf = (assessment && assessment.workflow_state)
      || (assessment && assessment.status === 'Not Assessed' ? 'not_assessed' : (assessment && assessment.status === 'Submitted' ? 'reviewed' : 'completed'));
    if (wf === 'not_assessed') {
      return { code: 'not_assessed', label: 'Stage: Not Assessed', cls: 'unassessed', note: 'Overview starts blank until you run the simulation.' };
    }
    if (wf === 'assessing') {
      return { code: 'assessing', label: 'Stage: Assessing...', cls: 'pending', note: 'Deterministic simulation steps executing.' };
    }
    if (wf === 'reviewed') {
      return { code: 'reviewed', label: 'Stage: Reviewed', cls: 'draft', note: 'Human review recorded on register/gaps.' };
    }
    return { code: 'completed', label: 'Stage: Completed · Pending Review', cls: 'pending', note: 'Initial results populated; review gaps or register rows.' };
  }

  function formatShortTime(isoStr) {
    if (!isoStr) return '—';
    return String(isoStr).replace('T', ' ').replace(/Z$/, ' UTC');
  }

  function createController(customRouter) {
    var router = customRouter || DemoApi.createRouter();
    var st = {
      view: 'dashboard',
      tab: 'overview',
      mode: 'compact',
      freeze: 'none',
      focusMode: false,
      tourVisible: true,
      tourActive: false,
      tourStep: 0,
      welcomeOpen: false,
      welcomeDismissed: false,
      guidedProjectId: null,
      selectedPreset: 'custom',
      assessingProjectId: null,
      assessStepIdx: 0,
      assessMode: 'full',
      assessToken: 0,
      dashboardSearch: '',
      search: '',
      filterCategory: '',
      filterRating: '',
      filterImplemented: '',
      showArchived: false,
      projectId: 1,
      bundle: null,
      projects: [],
      businesses: [],
      refs: null,
      capabilities: null,
      history: [],
      submissions: [],
      modalOpener: null,
      modalOpenerId: '',
    };

    try {
      if (root.localStorage) {
        st.freeze = root.localStorage.getItem(DemoData.FREEZE_STORAGE_KEY) || 'none';
        var tourPref = root.localStorage.getItem(DemoData.TOUR_STORAGE_KEY);
        if (tourPref === 'hidden') st.tourVisible = false;
        st.welcomeDismissed = root.localStorage.getItem(DemoData.WELCOME_STORAGE_KEY) === 'hidden';
      }
    } catch (_e) {
      st.freeze = 'none';
    }

    function api(path, opts) {
      var o = opts || {};
      var method = (o.method || 'GET').toUpperCase();
      var parsedBody = o.body;
      if (typeof parsedBody === 'string') {
        try { parsedBody = JSON.parse(parsedBody); } catch (_e) { parsedBody = {}; }
      }
      var res = router.handle(method, path, parsedBody);
      if (res.status >= 400) {
        var err = new Error((res.data && res.data.error) || ('Request failed with HTTP ' + res.status));
        err.status = res.status;
        err.issues = res.data && res.data.issues;
        err.data = res.data;
        throw err;
      }
      return res.data;
    }

    function showToast(msg) {
      if (typeof document === 'undefined') return;
      var el = document.getElementById('toast');
      if (!el) return;
      el.textContent = msg;
      el.classList.remove('hidden');
      clearTimeout(el._timer);
      el._timer = setTimeout(function () { el.classList.add('hidden'); }, 3200);
    }

    function hideToast() {
      if (typeof document === 'undefined') return;
      var el = document.getElementById('toast');
      if (el) el.classList.add('hidden');
    }

    function downloadBlob(filename, content, mimeType) {
      if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
      var blob = new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    function downloadAIReport(format) {
      if (!st.projectId) return;
      var fmt = format === 'md' ? 'md' : 'html';
      var out = api('/projects/' + st.projectId + '/contextual-review/export?format=' + encodeURIComponent(fmt));
      downloadBlob(out.filename, out.content, out.mime);
      showToast('Exported ' + out.filename + ' (Simulated AI / Demo Only)');
    }

    function downloadScorecardCsv() {
      if (!st.bundle) return;
      var csvText = exportScorecardCsvText(st.bundle.project, st.bundle.risks, st.refs);
      downloadBlob('aries_journey_risk_register_' + st.projectId + '.csv', csvText, 'text/csv;charset=utf-8');
      showToast('Exported CSV with formula-injection protection.');
    }

    function openModal(title, subtitle, bodyHtml, openerEl, opts) {
      if (typeof document === 'undefined') return;
      hideToast();
      if (st.tourActive) {
        stopGuidedTour(false);
      }
      var layer = document.getElementById('modal-layer');
      var dialogEl = layer ? layer.querySelector('.modal') : null;
      var titleEl = document.getElementById('modal-title');
      var subEl = document.getElementById('modal-subtitle');
      var bodyEl = document.getElementById('modal-content');
      var closeBtn = document.getElementById('modal-close');
      if (!layer || !bodyEl) return;
      st.modalOpener = openerEl || document.activeElement || null;
      st.modalOpenerId = (st.modalOpener && st.modalOpener.id) ? st.modalOpener.id : '';
      if (dialogEl) dialogEl.classList.toggle('is-compact', Boolean(opts && opts.compact));
      if (titleEl) titleEl.textContent = title || 'Dialog';
      if (subEl) subEl.textContent = subtitle || '';
      bodyEl.innerHTML = bodyHtml;
      layer.classList.remove('hidden');
      var firstFocus = bodyEl.querySelector('.welcome-option-card.is-primary, button, input, select, textarea') || closeBtn;
      if (firstFocus && typeof firstFocus.focus === 'function') firstFocus.focus();
    }

    function persistWelcomePreferenceFromModal() {
      var cb = typeof document !== 'undefined' ? document.getElementById('welcome-dont-show') : null;
      if (cb && cb.checked) {
        st.welcomeDismissed = true;
        try {
          if (root.localStorage) root.localStorage.setItem(DemoData.WELCOME_STORAGE_KEY, 'hidden');
        } catch (_e) {}
      }
    }

    function closeModal(skipFocusRestore) {
      if (typeof document === 'undefined') return;
      var layer = document.getElementById('modal-layer');
      if (!layer || layer.classList.contains('hidden')) return;
      if (st.welcomeOpen) {
        persistWelcomePreferenceFromModal();
        st.welcomeOpen = false;
      }
      layer.classList.add('hidden');
      var dialogEl = layer.querySelector('.modal');
      if (dialogEl) dialogEl.classList.remove('is-compact');
      var bodyEl = document.getElementById('modal-content');
      if (bodyEl) bodyEl.innerHTML = '';
      if (!skipFocusRestore) {
        var focusTarget = (st.modalOpener && document.contains(st.modalOpener))
          ? st.modalOpener
          : (st.modalOpenerId ? document.getElementById(st.modalOpenerId) : null);
        if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus();
      }
      st.modalOpener = null;
      st.modalOpenerId = '';
    }

    function openWelcomeModal(openerEl) {
      if (typeof document === 'undefined') return;
      if (st.welcomeOpen) {
        closeModal(false);
        return;
      }
      st.welcomeOpen = true;
      var bodyHtml =
        '<p class="welcome-lead"><strong>What is ARIES?</strong> A corporate launch-readiness workspace that helps teams spot operational, fulfillment, and compliance risks before go-live, assign owners, and export review-ready reports.</p>' +
        '<div class="welcome-notice"><strong>PUBLIC DEMO · SIMULATED AI ONLY:</strong> Runs 100% locally in your browser with zero login, install, backend, or live LLM calls. Session changes stay in your browser storage only — please do not enter real confidential or personal data.</div>' +
        '<div class="welcome-options">' +
        '<button type="button" class="welcome-option-card is-primary" id="welcome-guided-btn" data-welcome-mode="guided">' +
        '<div><strong>(A) Start Guided Demo (Recommended)</strong><span>Step-by-step interactive tooltips highlighting a fictional launch idea, Business Profile, simulated risks, actions, and report export.</span></div>' +
        '<span class="button small primary" aria-hidden="true">Start Guide</span></button>' +
        '<button type="button" class="welcome-option-card" id="welcome-explore-btn" data-welcome-mode="explore">' +
        '<div><strong>(B) Explore Freely</strong><span>Jump straight to the Dashboard: one card per business with clean <strong>Start New Assessment</strong> runs and optional <strong>Assessment History</strong>.</span></div>' +
        '<span class="button small" aria-hidden="true">Explore</span></button>' +
        '<button type="button" class="welcome-option-card" id="welcome-register-btn" data-welcome-mode="register">' +
        '<div><strong>(C) Register Business Idea</strong><span>Enter your own business launch concept or choose a curated sample scenario to generate a new Business Profile.</span></div>' +
        '<span class="button small" aria-hidden="true">Register Idea</span></button>' +
        '</div>' +
        '<div class="welcome-footer">' +
        '<label class="welcome-check"><input type="checkbox" id="welcome-dont-show"' + (st.welcomeDismissed ? ' checked' : '') + '> Don\'t show again on startup</label>' +
        '<span>Reopen anytime from header <strong>Guide / Start Tour</strong></span>' +
        '</div>';
      openModal(
        'Welcome to ARIES Risk Assessment Demo',
        'Choose how you would like to begin (< 1 minute walkthrough)',
        bodyHtml,
        openerEl || document.getElementById('tour-toggle-btn')
      );
    }

    function refreshData() {
      st.refs = api('/references');
      st.capabilities = api('/intelligence/capabilities');
      var listRes = api('/projects');
      st.projects = listRes.projects;
      st.businesses = listRes.businesses || [];
      if ((st.view === 'profile' || st.view === 'project') && st.projectId) {
        try {
          st.bundle = api('/projects/' + st.projectId);
          st.history = api('/projects/' + st.projectId + '/history').history;
          st.submissions = api('/projects/' + st.projectId + '/submissions').submissions;
        } catch (_e) {
          st.view = 'dashboard';
          st.bundle = null;
        }
      }
    }

    function openDashboard() {
      st.assessingProjectId = null;
      st.assessToken += 1;
      st.view = 'dashboard';
      refreshData();
      render();
    }

    function openRegisterIdea(presetKey) {
      st.assessingProjectId = null;
      st.assessToken += 1;
      st.selectedPreset = presetKey || 'custom';
      st.view = 'register';
      render();
    }

    function openProfile(pid) {
      st.assessingProjectId = null;
      st.assessToken += 1;
      st.projectId = Number(pid);
      st.view = 'profile';
      refreshData();
      render();
    }

    function openProject(pid, tabName) {
      st.assessingProjectId = null;
      st.assessToken += 1;
      st.projectId = Number(pid);
      st.view = 'project';
      if (tabName) st.tab = tabName;
      refreshData();
      render();
    }

    var GUIDED_TOUR_STEPS = [
      {
        view: 'dashboard',
        target: '#hero-register-btn',
        title: '1. Start Here: One Card Per Business',
        text: 'Each business has one unified card. Click "Start New Assessment" to launch a blank run without creating duplicate cards, or register your own idea above.',
      },
      {
        view: 'register',
        target: '#register-idea-form button[type="submit"]',
        title: '2. Capture Business Context',
        text: 'Owner, target launch date, geography, and your summary are saved cleanly to the profile without running precomputed risks yet.',
      },
      {
        view: 'profile',
        target: '#profile-open-workspace-btn, [data-open-project]',
        title: '3. Persistent Profile & Workspace',
        text: 'Review preserved launch inputs here, then open the workspace Overview (intentionally blank until you trigger the simulation).',
      },
      {
        view: 'project',
        tab: 'overview',
        target: '#overview-discovery-panel .disc-summary-bar, #run-risk-simulation-btn, #run-sim-ai-btn',
        title: '4. Before -> Run -> After Simulated Review',
        text: 'Overview starts blank (dash KPIs, zero findings). Click "Run Risk Simulation" to see plain-English risk cards showing what could happen, why it matters, suggested actions, and missing-risk alerts.',
      },
      {
        view: 'project',
        tab: 'actions',
        target: '.erm-action-table, #run-risk-simulation-btn, [data-tab-id="actions"]',
        title: '5. Plain Actions & Risk Register',
        text: 'Assign owners, update safety steps, or switch to Risk Register to filter by level, inspect the 5x4 scoring guide, and confirm changes inline.',
      },
      {
        view: 'project',
        tab: 'reports',
        target: '#export-ai-html-btn, #export-csv-btn, #run-risk-simulation-btn',
        title: '6. Clear Reports & Safe Exports',
        text: 'Download escaped HTML, Markdown, or formula-safe CSV reports that keep all plain-English explanations and Demo-Only notices intact. Click Finish to explore freely.',
      },
    ];

    function clearTourSpotlights() {
      if (typeof document === 'undefined') return;
      var highlighted = document.querySelectorAll('.tour-spotlight-target');
      highlighted.forEach(function (el) { el.classList.remove('tour-spotlight-target'); });
    }

    function isRegisterFormDirty() {
      if (typeof document === 'undefined' || st.view !== 'register') return false;
      var nameEl = document.getElementById('ri-name');
      var sumEl = document.getElementById('ri-summary');
      var preset = DemoData.SAMPLE_PRESETS.find(function (pr) { return pr.key === st.selectedPreset; }) || null;
      var defName = preset ? preset.name : '';
      var defSum = preset ? preset.summary : '';
      return Boolean((nameEl && nameEl.value !== defName) || (sumEl && sumEl.value !== defSum));
    }

    function ensureGuidedProfile() {
      var preset = DemoData.SAMPLE_PRESETS[0];
      var existing = (st.projects || []).find(function (p) { return p.id === st.guidedProjectId || p.scenario_key === preset.key; });
      if (existing) {
        st.guidedProjectId = existing.id;
        return existing.id;
      }
      var created = api('/projects', {
        method: 'POST',
        body: {
          scenario_key: preset.key,
          name: preset.name,
          kind: preset.kind,
          geography: preset.geography,
          business_unit: preset.business_unit,
          owner: preset.owner,
          target_launch: preset.target_launch,
          summary: preset.summary,
          brief_excerpt: preset.brief_excerpt,
        },
      });
      st.guidedProjectId = created.project.id;
      return created.project.id;
    }

    function positionTourPopover(targetEl) {
      if (typeof document === 'undefined') return;
      var pop = document.getElementById('tour-popover');
      if (!pop) return;
      clearTourSpotlights();
      if (targetEl) {
        targetEl.classList.add('tour-spotlight-target');
        if (typeof targetEl.scrollIntoView === 'function') {
          targetEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }
      if (typeof window !== 'undefined' && window.innerWidth <= 560) {
        pop.style.left = '';
        pop.style.top = '';
        return;
      }
      if (!targetEl || typeof window === 'undefined') {
        pop.style.left = '24px';
        pop.style.top = '88px';
        return;
      }
      var rect = targetEl.getBoundingClientRect();
      var popW = pop.offsetWidth || 350;
      var popH = pop.offsetHeight || 190;
      var left = Math.max(12, Math.min(rect.left, window.innerWidth - popW - 12));
      var top = rect.bottom + 12;
      if (top + popH > window.innerHeight - 12) {
        top = Math.max(12, rect.top - popH - 12);
      }
      if (rect.height > window.innerHeight * 0.45) {
        left = Math.max(12, window.innerWidth - popW - 20);
        top = Math.max(12, window.innerHeight - popH - 20);
      }
      pop.style.left = Math.round(left) + 'px';
      pop.style.top = Math.round(top) + 'px';
    }

    function renderTourPopover() {
      if (typeof document === 'undefined') return;
      var pop = document.getElementById('tour-popover');
      if (!pop) return;
      if (!st.tourActive) {
        pop.classList.add('hidden');
        clearTourSpotlights();
        return;
      }
      var step = GUIDED_TOUR_STEPS[st.tourStep] || GUIDED_TOUR_STEPS[0];
      var badge = document.getElementById('tour-popover-step');
      var titleEl = document.getElementById('tour-popover-title');
      var textEl = document.getElementById('tour-popover-text');
      var backBtn = document.getElementById('tour-popover-back');
      var nextBtn = document.getElementById('tour-popover-next');

      if (badge) badge.textContent = 'Guided Tour · Step ' + (st.tourStep + 1) + ' of ' + GUIDED_TOUR_STEPS.length;
      if (titleEl) titleEl.textContent = step.title;
      if (textEl) textEl.textContent = step.text;
      if (backBtn) backBtn.disabled = st.tourStep === 0;
      if (nextBtn) nextBtn.textContent = st.tourStep === GUIDED_TOUR_STEPS.length - 1 ? 'Finish' : 'Next';

      pop.classList.remove('hidden');
      var targetEl = null;
      if (step.target) {
        var selectors = step.target.split(',');
        for (var si = 0; si < selectors.length; si += 1) {
          targetEl = document.querySelector(selectors[si].trim());
          if (targetEl) break;
        }
      }
      positionTourPopover(targetEl);
    }

    function applyTourStepView(stepIdx) {
      var step = GUIDED_TOUR_STEPS[stepIdx];
      if (!step) return;
      if (step.view === 'dashboard') {
        openDashboard();
      } else if (step.view === 'register') {
        if (st.view !== 'register' || !isRegisterFormDirty()) {
          openRegisterIdea(DemoData.SAMPLE_PRESETS[0].key);
        }
      } else if (step.view === 'profile') {
        var pid = st.projectId;
        if (st.view === 'register') pid = ensureGuidedProfile();
        openProfile(pid || 1);
      } else if (step.view === 'project') {
        var projId = st.projectId || st.guidedProjectId || 1;
        openProject(projId, step.tab || 'overview');
      }
    }

    function startGuidedTour(stepIdx) {
      hideToast();
      closeModal(true);
      st.tourStep = Math.max(0, Math.min(GUIDED_TOUR_STEPS.length - 1, stepIdx || 0));
      st.tourActive = true;
      st.tourVisible = true;
      try {
        if (root.localStorage) root.localStorage.setItem(DemoData.TOUR_STORAGE_KEY, 'shown');
      } catch (_e) {}
      applyTourStepView(st.tourStep);
      renderTourPopover();
      var nextBtn = typeof document !== 'undefined' ? document.getElementById('tour-popover-next') : null;
      if (nextBtn && typeof nextBtn.focus === 'function') nextBtn.focus();
    }

    function stepGuidedTour(delta) {
      if (!st.tourActive) return;
      if (delta > 0 && st.view === 'register' && isRegisterFormDirty()) {
        showToast('Custom form inputs preserved. Submit your form or click Skip to stay here.');
        var submitEl = typeof document !== 'undefined' ? document.querySelector('#register-idea-form button[type="submit"]') : null;
        if (submitEl && typeof submitEl.focus === 'function') submitEl.focus();
        return;
      }
      var nextIdx = st.tourStep + delta;
      if (nextIdx >= GUIDED_TOUR_STEPS.length) {
        stopGuidedTour(true);
        showToast('Guided walkthrough finished. Explore any profile or register a new idea anytime.');
        return;
      }
      if (nextIdx < 0) nextIdx = 0;
      st.tourStep = nextIdx;
      applyTourStepView(st.tourStep);
      renderTourPopover();
      var focusBtn = typeof document !== 'undefined' ? document.getElementById(delta < 0 && st.tourStep > 0 ? 'tour-popover-back' : 'tour-popover-next') : null;
      if (focusBtn && typeof focusBtn.focus === 'function') focusBtn.focus();
    }

    function stopGuidedTour(restoreFocus) {
      st.tourActive = false;
      clearTourSpotlights();
      if (typeof document !== 'undefined') {
        var pop = document.getElementById('tour-popover');
        if (pop) pop.classList.add('hidden');
      }
      updateTourBanner();
      if (restoreFocus && typeof document !== 'undefined') {
        var toggleBtn = document.getElementById('tour-toggle-btn');
        if (toggleBtn && typeof toggleBtn.focus === 'function') toggleBtn.focus();
      }
    }

    function updateTourBanner() {
      if (typeof document === 'undefined') return;
      var banner = document.getElementById('tour-banner');
      var toggleBtn = document.getElementById('tour-toggle-btn');
      if (toggleBtn) {
        toggleBtn.textContent = st.tourActive ? 'Close Tour' : 'Guide / Start Tour';
        toggleBtn.setAttribute('aria-expanded', st.tourActive ? 'true' : 'false');
        toggleBtn.classList.remove('hidden');
      }
      if (banner) {
        banner.classList.add('hidden');
      }
    }

    function renderBreadcrumb() {
      var crumb = document.getElementById('crumb');
      if (!crumb) return;
      if (st.view === 'dashboard') {
        crumb.innerHTML = '<span>Dashboard</span>';
        return;
      }
      if (st.view === 'register') {
        crumb.innerHTML = '<button type="button" data-nav="dashboard">Dashboard</button><span>/</span><span>Register Business Idea</span>';
        return;
      }
      var projName = (st.bundle && st.bundle.project && st.bundle.project.name) || 'Business Profile';
      if (st.view === 'profile') {
        crumb.innerHTML = '<button type="button" data-nav="dashboard">Dashboard</button><span>/</span><span>' + escapeHtml(projName) + ' (Profile)</span>';
        return;
      }
      crumb.innerHTML =
        '<button type="button" data-nav="dashboard">Dashboard</button>' +
        '<span>/</span>' +
        '<button type="button" data-nav="profile">' + escapeHtml(projName) + '</button>' +
        '<span>/</span>' +
        '<span>Risk Assessment</span>';
    }

    function renderAssessmentHistoryList(biz, activeProjectId) {
      var entries = (biz && biz.assessment_history) || [];
      if (!entries.length) return '<div class="empty">No assessment runs recorded yet.</div>';
      return '<div class="history-version-list">' + entries.map(function (h) {
        var isCurrent = activeProjectId && Number(h.project_id) === Number(activeProjectId);
        var wfMeta = workflowStageMeta({ status: h.status, workflow_state: h.workflow_state });
        var countText = h.workflow_state === 'not_assessed'
          ? 'Not yet assessed'
          : (escapeHtml(h.risk_count || 0) + ' risk(s)');
        var dateLabel = formatShortTime(h.submitted_at || h.assessed_at || h.updated_at || h.created_at);
        var openLabel = isCurrent
          ? 'Current View'
          : (h.is_historical_example ? 'View Historical Example' : 'Open Run');
        return '<div class="history-version-row' + (h.is_historical_example ? ' is-historical' : '') + (isCurrent ? ' is-current' : '') + '">' +
          '<div class="history-version-info">' +
          '<div class="history-version-title"><strong>' + escapeHtml(h.label) + '</strong> ' +
          '<span class="chip ' + (h.status === 'Submitted' ? 'pending' : (h.is_historical_example ? 'unassessed' : wfMeta.cls)) + '">' +
          escapeHtml(h.is_historical_example ? (h.status === 'Submitted' ? ('Submitted · v' + (h.version_no || 1)) : 'Historical Seeded') : (h.workflow_state === 'not_assessed' ? 'Blank Draft' : (h.status + ' · ' + (h.workflow_state === 'reviewed' ? 'Reviewed' : 'Completed')))) +
          '</span></div>' +
          '<small class="subtle">' + countText + ' · ' + escapeHtml(dateLabel) + '</small>' +
          '</div>' +
          '<button type="button" class="button small" data-open-project="' + h.project_id + '" data-tab="overview"' +
          (isCurrent ? ' disabled' : '') + '>' + escapeHtml(openLabel) + '</button>' +
          '</div>';
      }).join('') + '</div>';
    }

    function renderDashboardView() {
      var presetsHtml = DemoData.SAMPLE_PRESETS.map(function (pr) {
        return '<button type="button" class="preset-pill" data-start-preset="' + escapeHtml(pr.key) + '">+ Sample: ' + escapeHtml(pr.label) + '</button>';
      }).join('');

      var allBusinesses = st.businesses && st.businesses.length ? st.businesses : [];
      var q = String(st.dashboardSearch || '').trim().toLowerCase();
      var visibleBusinesses = q
        ? allBusinesses.filter(function (b) {
            var hay = [b.name, b.kind, b.business_unit, b.owner, b.geography, b.summary].join(' ').toLowerCase();
            return hay.indexOf(q) !== -1;
          })
        : allBusinesses;

      var cardsHtml = visibleBusinesses.map(function (biz) {
        var latest = biz.latest_assessment;
        var hasVisitor = Boolean(biz.has_visitor_assessments && latest);
        var wf = latest ? latest.workflow_state : 'not_assessed';
        var isUnassessed = !hasVisitor || wf === 'not_assessed';

        var chipCls = !hasVisitor ? 'unassessed' : (isUnassessed ? 'unassessed' : (latest.status === 'Submitted' ? 'pending' : 'draft'));
        var chipLabel = !hasVisitor
          ? 'Ready for New Assessment'
          : (isUnassessed
              ? 'Not Assessed (Blank Overview)'
              : ((latest.label || 'Latest Run') + ' · ' + (wf === 'reviewed' ? 'Reviewed' : 'Completed')));

        var statusLine = !hasVisitor
          ? 'No simulation run yet'
          : (isUnassessed
              ? 'Blank run started — ready to simulate'
              : (escapeHtml(latest.risk_count || 0) + ' risk(s) in latest run'));

        var actionButtons = hasVisitor
          ? '<button type="button" class="button small primary" data-open-project="' + latest.project_id + '" data-tab="overview">Continue Assessment</button>' +
            '<button type="button" class="button small" data-clone-draft="' + biz.root_project_id + '">Start New Assessment</button>' +
            '<button type="button" class="button small" data-open-profile="' + biz.canonical_project_id + '">Business Profile</button>'
          : '<button type="button" class="button small primary" data-clone-draft="' + biz.root_project_id + '">Start New Assessment</button>' +
            '<button type="button" class="button small" data-open-profile="' + biz.canonical_project_id + '">Business Profile</button>';

        var histSummaryLabel = 'Assessment History (' + biz.total_versions + ' version' + (biz.total_versions === 1 ? '' : 's') + ')';
        var historyDrawer = '<details class="biz-history-details">' +
          '<summary>' + escapeHtml(histSummaryLabel) + '</summary>' +
          renderAssessmentHistoryList(biz, null) +
          '</details>';

        return '<article class="project-card" data-business-id="' + escapeHtml(biz.business_id) + '">' +
          '<div class="card-meta">' +
          '<span class="chip ' + chipCls + '">' + escapeHtml(chipLabel) + '</span>' +
          '<span class="chip">' + escapeHtml(biz.kind) + '</span>' +
          '<span class="chip">' + escapeHtml(biz.geography || 'Domestic') + '</span>' +
          '</div>' +
          '<div class="card-title">' + escapeHtml(biz.name) + '</div>' +
          '<p>' + escapeHtml(biz.summary) + '</p>' +
          '<div class="project-card-actions">' +
          '<small class="subtle">Owner: ' + escapeHtml(biz.owner) + ' · ' + statusLine + '</small>' +
          '<div class="buttons">' + actionButtons + '</div>' +
          '</div>' +
          historyDrawer +
          '</article>';
      }).join('') || '<div class="empty panel">No matching businesses found for "' + escapeHtml(st.dashboardSearch) + '".</div>';

      return '<section class="journey-hero">' +
        '<div>' +
        '<div class="eyebrow">Business Risk Onboarding &amp; ERM Workspace</div>' +
        '<h1>Start With a Business Idea or Review Existing Profiles</h1>' +
        '<p class="subtle">One card per business. Click <strong>Start New Assessment</strong> to launch a clean, blank run without creating duplicate business cards — past runs and reference snapshots stay organized under <strong>Assessment History</strong>.</p>' +
        '<div class="preset-pills">' + presetsHtml + '</div>' +
        '</div>' +
        '<div class="buttons">' +
        '<button type="button" class="button primary" id="hero-register-btn">+ Register Business Idea</button>' +
        '</div>' +
        '</section>' +
        '<div class="erm-toolbar">' +
        '<div><h2>Registered Business Profiles (' + visibleBusinesses.length + ')</h2>' +
        '<p class="subtle"><strong>Start New Assessment</strong> creates a blank draft under the same business profile; <strong>Assessment History</strong> preserves all runs and historical examples separately.</p></div>' +
        '<div class="toolbar" style="margin:0"><label for="dashboard-search" class="subtle" style="font-weight:700">Filter Businesses ' +
        '<input type="search" id="dashboard-search" value="' + escapeHtml(st.dashboardSearch) + '" placeholder="Search business name or owner..."></label></div>' +
        '</div>' +
        '<section class="project-list">' + cardsHtml + '</section>';
    }

    function renderRegisterIdeaView() {
      var preset = DemoData.SAMPLE_PRESETS.find(function (pr) { return pr.key === st.selectedPreset; }) || null;
      var pillHtml = '<button type="button" class="preset-pill' + (!preset ? ' active' : '') + '" data-pick-preset="custom">Custom Business Idea (Fallback Checklist)</button>' +
        DemoData.SAMPLE_PRESETS.map(function (pr) {
          return '<button type="button" class="preset-pill' + (st.selectedPreset === pr.key ? ' active' : '') + '" data-pick-preset="' + escapeHtml(pr.key) + '">' + escapeHtml(pr.label) + '</button>';
        }).join('');

      var vName = preset ? preset.name : '';
      var vKind = preset ? preset.kind : 'Product Launch';
      var vBu = preset ? preset.business_unit : 'Consumer Ops (Demo)';
      var vOwner = preset ? preset.owner : 'Alex Rivera (Demo)';
      var vLaunch = preset ? preset.target_launch : '2026-08-15';
      var vGeo = preset ? preset.geography : 'Domestic';
      var vSummary = preset ? preset.summary : '';
      var vBrief = preset ? preset.brief_excerpt : '';

      return '<section class="panel">' +
        '<div class="erm-toolbar">' +
        '<div><div class="eyebrow">Step 1 · Capture Business Context</div>' +
        '<h1>Register Business Idea</h1>' +
        '<p class="subtle">Choose a supported sample preset for a domain-matched simulation fixture, or enter an illustrative custom idea (saved in browser-local storage only — avoid real confidential or personal data; uses starter checklist fallback).</p></div>' +
        '<button type="button" class="button back-nav" id="back-dashboard-btn">Back to Dashboard</button>' +
        '</div>' +
        '<div class="preset-pills">' + pillHtml + '</div>' +
        '<form id="register-idea-form" class="form-grid">' +
        '<input type="hidden" id="ri-scenario-key" value="' + escapeHtml(preset ? preset.key : 'custom') + '">' +
        '<div class="wide"><label for="ri-name">Business Idea / Initiative Name</label>' +
        '<input id="ri-name" required value="' + escapeHtml(vName) + '" placeholder="e.g., Campus EV Scooter Pass Pilot"></div>' +
        '<div><label for="ri-kind">Initiative Type</label>' +
        '<select id="ri-kind">' +
        ['Product Launch', 'Digital Service', 'Cross-Border Commerce', 'Vendor Pilot'].map(function (k) {
          return '<option value="' + escapeHtml(k) + '"' + (vKind === k ? ' selected' : '') + '>' + escapeHtml(k) + '</option>';
        }).join('') +
        '</select></div>' +
        '<div><label for="ri-geo">Geography / Fulfillment Scope</label>' +
        '<select id="ri-geo">' +
        ['Domestic', 'Cross-Border'].map(function (g) {
          return '<option value="' + escapeHtml(g) + '"' + (vGeo === g ? ' selected' : '') + '>' + escapeHtml(g) + '</option>';
        }).join('') +
        '</select></div>' +
        '<div><label for="ri-bu">Business Unit</label><input id="ri-bu" value="' + escapeHtml(vBu) + '"></div>' +
        '<div><label for="ri-owner">Accountable Lead</label><input id="ri-owner" value="' + escapeHtml(vOwner) + '"></div>' +
        '<div><label for="ri-launch">Target Launch Date</label><input id="ri-launch" type="date" value="' + escapeHtml(vLaunch) + '"></div>' +
        '<div class="wide"><label for="ri-summary">What are you launching? (Preserved on Business Profile)</label>' +
        '<textarea id="ri-summary" rows="3" required placeholder="Describe customers, fulfillment, payments, or partner dependencies...">' + escapeHtml(vSummary) + '</textarea></div>' +
        '<div class="wide"><label for="ri-brief">Optional Launch Brief / Key Commitments</label>' +
        '<textarea id="ri-brief" rows="2" placeholder="Optional operational notes or SLA commitments...">' + escapeHtml(vBrief) + '</textarea></div>' +
        '<div class="wide buttons">' +
        '<button type="submit" class="button primary">Create Business Profile</button>' +
        '<button type="button" class="button" id="cancel-register-btn">Cancel</button>' +
        '</div>' +
        '</form>' +
        '</section>';
    }

    function renderProfileView() {
      var b = st.bundle;
      if (!b) return renderDashboardView();
      var p = b.project;
      var assess = b.assessment || { status: 'Not Assessed', version_no: 1 };
      var isUnassessed = assess.status === 'Not Assessed';
      var chipCls = assess.status === 'Submitted' ? 'pending' : (assess.status === 'Draft' ? 'draft' : 'unassessed');
      var docs = b.documents || [];
      var basisLabels = {
        'northstar-gold': 'Flagship Fictional Demo',
        'harborline-wallet': 'Secondary Fictional Demo',
        'merch-drop': 'Tailored Sample Scenario',
        'cross-border-box': 'Tailored Sample Scenario',
        custom: 'Starter Checklist (Custom Input)',
      };
      var basisLabel = basisLabels[p.scenario_key] || 'Starter Checklist (Custom Input)';
      var counts = b.counts || {};

      var bizGroup = b.business_group;
      var cloneSourceId = (bizGroup && bizGroup.root_project_id) || p.cloned_from_project_id || p.id;
      var profileActions = isUnassessed
        ? '<button type="button" class="button primary" id="profile-open-workspace-btn" data-open-project="' + p.id + '" data-tab="overview">Open Blank Assessment Overview</button>' +
          '<button type="button" class="button" id="profile-run-sim-btn">Run Simulated Risk Assessment</button>'
        : (p.is_historical_example || p.id === 1 || p.id === 2
            ? '<button type="button" class="button primary" data-clone-draft="' + cloneSourceId + '">Start New Assessment</button>' +
              '<button type="button" class="button" id="profile-open-workspace-btn" data-open-project="' + p.id + '" data-tab="overview">View Historical Example</button>'
            : '<button type="button" class="button primary" id="profile-open-workspace-btn" data-open-project="' + p.id + '" data-tab="overview">Continue Assessment</button>' +
              '<button type="button" class="button" data-clone-draft="' + cloneSourceId + '">Start New Assessment</button>' +
              '<button type="button" class="button" id="profile-discover-btn">Run Simulated AI Risk Review</button>');

      return '<div class="header-row">' +
        '<div>' +
        '<div class="eyebrow">Step 2 · Persistent Business Profile</div>' +
        '<h1>' + escapeHtml(p.name) + '</h1>' +
        '<p class="subtle">' + escapeHtml(p.summary) + '</p>' +
        '</div>' +
        '<div class="buttons">' +
        '<span class="chip ' + chipCls + '">' + escapeHtml(p.assessment_label || assess.status) + '</span>' +
        '<button type="button" class="button small back-nav" id="back-dashboard-btn">All Profiles</button>' +
        '</div></div>' +
        '<section class="panel">' +
        '<h2>Captured Business Context &amp; Inputs</h2>' +
        '<div class="profile-meta-grid">' +
        '<div class="profile-kv"><small>Initiative Type</small><strong>' + escapeHtml(p.kind) + '</strong></div>' +
        '<div class="profile-kv"><small>Business Unit</small><strong>' + escapeHtml(p.business_unit) + '</strong></div>' +
        '<div class="profile-kv"><small>Accountable Lead</small><strong>' + escapeHtml(p.owner) + '</strong></div>' +
        '<div class="profile-kv"><small>Target Launch</small><strong>' + escapeHtml(p.target_launch || 'Not set') + '</strong></div>' +
        '<div class="profile-kv"><small>Geography</small><strong>' + escapeHtml(p.geography || 'Domestic') + '</strong></div>' +
        '<div class="profile-kv"><small>Assessment Basis</small><strong>' + escapeHtml(basisLabel) + '</strong></div>' +
        '</div>' +
        (docs.length ? '<div class="evidence-quote"><strong>Attached Context Brief:</strong> ' + escapeHtml(docs[0].excerpt) + '</div>' : '') +
        '</section>' +
        '<section class="panel">' +
        '<div class="erm-toolbar">' +
        '<div><h2>Simulated Risk Assessment Status</h2>' +
        '<p class="subtle">' + (isUnassessed
          ? 'No risk assessment generated yet. Run deterministic rules (SIMULATED AI / DEMO ONLY) to populate initial register & priority actions.'
          : ('Selected Run (' + escapeHtml(p.assessment_label || assess.status) + '): ' + (counts.active || 0) + ' risk(s) (' + ((counts.Extreme || 0) + (counts.High || 0)) + ' High/Critical). Open workspace to inspect findings, edit rows, or start a new blank assessment run.')) +
        '</p></div>' +
        '<div class="buttons">' + profileActions + '</div></div>' +
        '</section>' +
        (bizGroup ? '<section class="panel"><h2>Assessment History (' + bizGroup.total_versions + ' version' + (bizGroup.total_versions === 1 ? '' : 's') + ')</h2><p class="subtle" style="margin-bottom:10px">All assessment runs and preserved historical examples grouped cleanly under this business profile.</p>' + renderAssessmentHistoryList(bizGroup, null) + '</section>' : '');
    }

    function renderAssessingProgressCard(bundle) {
      var steps = st.assessMode === 'discover'
        ? [
            'Comparing registered controls against scenario context',
            'Evaluating brief & operational commitments',
            'Surfacing potential missing-risk gaps inline (no live AI)',
          ]
        : [
            'Reading captured Business Profile, geography & brief metadata',
            'Generating scenario baseline risks & 5×4 Likelihood/Impact ratings',
            'Checking control placeholders, ownership & brief coverage',
            'Scanning context for potential missing-risk gaps inline',
          ];
      var listHtml = steps.map(function (label, idx) {
        var stateCls = idx < st.assessStepIdx ? 'is-done' : (idx === st.assessStepIdx ? 'is-active' : '');
        var mark = idx < st.assessStepIdx ? 'Done' : (idx === st.assessStepIdx ? 'Running...' : 'Queued');
        return '<li class="assess-step ' + stateCls + '"><span>' + escapeHtml((idx + 1) + '. ' + label) + '</span><strong>' + escapeHtml(mark) + '</strong></li>';
      }).join('');
      return '<section class="panel empty-assessment-panel" id="assessment-progress-card" role="status" aria-live="polite">' +
        '<span class="disc-disclosure-pill">SIMULATED DETERMINISTIC RULES · NO LIVE AI</span>' +
        '<h2>Executing Simulated Risk Assessment for ' + escapeHtml(bundle.project.name) + '</h2>' +
        '<p class="subtle">Applying deterministic fictional rules locally in your browser (zero external network or LLM calls).</p>' +
        '<ol class="assess-step-list">' + listHtml + '</ol>' +
        '</section>';
    }

    function renderNotAssessedPlaceholder(bundle, areaName) {
      var basis = (bundle.assessment && bundle.assessment.assessment_basis) || DemoData.assessmentBasisForScenario(bundle.project.scenario_key);
      return '<section class="panel empty-assessment-panel" id="empty-assessment-hero">' +
        '<span class="disc-disclosure-pill">SIMULATED DETERMINISTIC ENGINE · NO LIVE AI</span>' +
        '<h2>' + escapeHtml(areaName === 'Overview' ? 'Ready to Run Simulated Risk Assessment' : ('No ' + areaName + ' Data Yet (Not Assessed)')) + '</h2>' +
        '<p class="subtle">This workspace is intentionally blank until you trigger the simulation. No precomputed risks, findings, or scores are displayed.</p>' +
        '<div class="empty-basis-meta">' +
        '<span><strong>Scenario Basis:</strong> ' + escapeHtml(basis) + '</span>' +
        '<span><strong>Scope:</strong> ' + escapeHtml(bundle.project.kind) + ' · ' + escapeHtml(bundle.project.geography || 'Domestic') + '</span>' +
        '<span><strong>Runs Executed:</strong> ' + escapeHtml((bundle.assessment && bundle.assessment.run_count) || 0) + '</span>' +
        '</div>' +
        '<div class="buttons empty-cta-row">' +
        '<button type="button" class="button primary button-lg" id="run-risk-simulation-btn">Run Risk Simulation</button>' +
        '<button type="button" class="button" id="view-profile-btn">Inspect Profile Inputs</button>' +
        '</div>' +
        '<p class="subtle" style="font-size:12px;margin-top:8px">Populates initial Risk Register rows, priority gaps, remediation actions, and inline missing-risk discovery for human review.</p>' +
        '</section>';
    }

    function renderScoringMatrixGuide(summaryLabel, clsName) {
      var refs = st.refs;
      if (!refs || !refs.impacts || !refs.likelihoods || !refs.matrix) return '';
      var tableHtml =
        '<div class="reference-table-scroll"><table class="matrix method-matrix"><thead><tr><th>Likelihood \\ Impact</th>' +
        refs.impacts.map(function (im) { return '<th>' + escapeHtml(im.label) + '</th>'; }).join('') +
        '</tr></thead><tbody>' +
        refs.likelihoods.map(function (l) {
          return '<tr><th>' + escapeHtml(l.label) + ' <small>(' + escapeHtml(l.band) + ')</small></th>' +
            refs.impacts.map(function (im) {
              var rating = (refs.matrix[l.level] && refs.matrix[l.level][im.level]) || '';
              return '<td class="' + ratingClass(rating) + '">' + escapeHtml(rating) + '</td>';
            }).join('') + '</tr>';
        }).join('') +
        '</tbody></table></div>';
      var legendHtml =
        '<p class="scoring-guide-legend"><strong>Plain guide:</strong> Each risk combines <em>how likely</em> a problem is with <em>how big the fallout</em> would be. ' +
        '<strong>High</strong> risks need immediate ownership and a clear safeguard; <strong>Medium</strong> risks need active monitoring; <strong>Low</strong> risks need routine checks. ' +
        'Illustrative demo scale only &mdash; no live AI or verified regulatory compliance check.</p>';
      return '<details class="' + escapeHtml(clsName || 'scoring-guide-details') + '">' +
        '<summary>' + escapeHtml(summaryLabel || 'How Risk Levels Are Scored (5 × 4 Guide)') + '</summary>' +
        '<div class="scoring-guide-body">' + legendHtml + tableHtml + '</div>' +
        '</details>';
    }

    function renderOverviewTab(bundle) {
      var assessment = bundle.assessment || {};
      var wfCode = st.assessingProjectId === bundle.project.id
        ? 'assessing'
        : (assessment.workflow_state || (assessment.status === 'Not Assessed' ? 'not_assessed' : 'completed'));
      if (wfCode === 'assessing') {
        return renderAssessingProgressCard(bundle);
      }
      if (wfCode === 'not_assessed') {
        return renderNotAssessedPlaceholder(bundle, 'Overview');
      }

      var cr = bundle.contextual_review;
      var disc = bundle.ai_discovery;
      var statusMeta = contextualStatusMeta(cr);
      var wfMeta = workflowStageMeta(assessment);
      var findings = (cr && cr.findings) || [];
      var proposals = (cr && cr.proposals) || [];
      var activeRisks = (bundle.risks || []).filter(function (r) { return !r.is_archived; });
      var isSubmitted = assessment.status === 'Submitted';
      var propById = {};
      proposals.forEach(function (p) { propById[String(p.id)] = p; });

      var isHistoricalView = isSubmitted || Boolean(bundle.project && (bundle.project.is_historical_example || bundle.project.id === 1 || bundle.project.id === 2));
      var historicalCtaHtml = isHistoricalView
        ? '<div class="historical-snapshot-cta" id="historical-snapshot-cta">' +
          '<div><strong>' + (isSubmitted
            ? 'Historical Submitted Snapshot (v' + escapeHtml(assessment.version_no || 1) + ' · Locked ' + escapeHtml(formatShortTime(assessment.submitted_at)) + ')'
            : 'Pre-Seeded Historical Example (Not a Fresh Assessment Run)') + ':</strong> ' +
          'Preserves ' + activeRisks.length + ' saved historical risk(s) untouched. Click <strong>Start New Assessment</strong> to start from a clean blank Overview (dash KPIs, zero findings) under this same business profile.' +
          '</div>' +
          '<div class="buttons">' +
          '<button type="button" class="button primary small" id="start-fresh-draft-btn" data-clone-draft="' + bundle.project.id + '">Start New Assessment</button>' +
          '</div></div>'
        : '';

      var fallbackHtml = cr && cr.fallback_mode
        ? '<div class="fallback-banner"><strong>' + escapeHtml(cr.fallback_notice || 'Custom Input Fallback (Simulated Demo Mode)') + '</strong> ' +
          '<button type="button" class="button small" style="margin-left:8px" data-open-project="1" data-tab="overview">Inspect Full Flagship Sample (Northstar Retail)</button></div>'
        : '';

      var grouped = DemoApi.groupFindingsByRisk(findings);
      var riskCardsHtml = grouped.riskGroups.map(function (grp) {
        var isGap = grp.risk_no == null;
        var levelCls = grp.risk_rating === 'High' || grp.risk_rating === 'Extreme' ? 'level-high' : (isGap ? 'level-gap' : '');
        var metaLine = isGap
          ? '<span>Not yet tracked in risk register</span>'
          : ('<span>Owner: ' + (grp.owner ? escapeHtml(grp.owner) : '<span class="missing-val">Unassigned</span>') + '</span>' +
             '<span>Due: ' + (grp.due_date ? escapeHtml(grp.due_date) : '<span class="missing-val">Not set</span>') + '</span>' +
             '<span>Control: ' + escapeHtml(grp.control_status || 'Unknown') + '</span>');

        var summaryContextHtml = (grp.what_happens || grp.why_matters)
          ? '<div class="plain-card-context">' +
            (grp.what_happens ? '<p class="plain-field"><strong>What could happen?</strong> ' + escapeHtml(grp.what_happens) + '</p>' : '') +
            (grp.why_matters ? '<p class="plain-field"><strong>Why it matters:</strong> ' + escapeHtml(grp.why_matters) + '</p>' : '') +
            '</div>'
          : '';

        var issuesHtml = grp.issues.map(function (f) {
          var urg = f.urgency || (f.severity === 'High' ? 'Urgent' : 'Follow-up');
          var urgCls = urg === 'Urgent' ? 'urgent' : 'follow-up';
          var linkedProp = f.proposal_id ? propById[String(f.proposal_id)] : null;
          var actionBtn = '';
          if (linkedProp && linkedProp.status === 'Proposed') {
            actionBtn = '<button type="button" class="button small primary" data-prop-action="accept" data-prop-id="' +
              escapeHtml(linkedProp.id) + '">' + (isGap ? 'Add to Register' : 'Apply Draft Update') + '</button>';
          } else if (f.risk_id && (f.kind === 'clarification' || f.title === 'No owner or target deadline assigned' || f.title === 'No owner or due date')) {
            actionBtn = '<button type="button" class="button small primary" data-assign-owner="' + escapeHtml(f.risk_id) + '">Assign Owner &amp; Due Date</button>';
          } else if (f.risk_id) {
            actionBtn = '<button type="button" class="button small" data-update-control="' + escapeHtml(f.risk_id) + '">Update Control Status</button>';
          }
          return '<div class="erm-issue-row">' +
            '<div class="erm-issue-main">' +
            '<div class="erm-issue-title">' +
            '<span>' + escapeHtml(f.title) + '</span>' +
            '<span class="erm-urgency ' + urgCls + '">Urgency: ' + escapeHtml(urg) + '</span>' +
            '</div>' +
            (actionBtn ? '<div class="erm-issue-action">' + actionBtn + '</div>' : '') +
            '</div>' +
            (f.next_step ? '<p class="plain-next-step"><strong>Suggested action:</strong> ' + escapeHtml(f.next_step) + '</p>' : '') +
            '<details class="erm-why"><summary>Why flagged? &middot; Evidence &amp; simulation note</summary>' +
            '<p>' + escapeHtml(f.detail) + '</p>' +
            '<p class="subtle" style="margin-top:4px;font-size:11px">Simulated review based on your uploaded brief and fixture rules (not live AI or verified legal advice).</p>' +
            '</details>' +
            '</div>';
        }).join('');

        return '<article class="erm-risk-card' + (isGap ? ' is-gap' : '') + '">' +
          '<div class="erm-risk-head">' +
          '<div>' +
          '<div class="erm-risk-title">' + escapeHtml(grp.risk_title) + '</div>' +
          '<div class="erm-meta-line">' + metaLine + '</div>' +
          '</div>' +
          '<span class="erm-risk-level ' + levelCls + '">' + (isGap ? 'Missing from Register' : ('Risk level: ' + escapeHtml(grp.risk_rating))) + '</span>' +
          '</div>' +
          summaryContextHtml +
          '<div class="erm-issue-stack">' + issuesHtml + '</div>' +
          '</article>';
      }).join('');

      var emptyFlagHtml = (!riskCardsHtml && !disc)
        ? '<div class="discovery-banner">' +
          '<div><strong>' + (isSubmitted ? 'Submitted Snapshot Baseline (' + activeRisks.length + ' active risk(s), 0 schema blockers)' : '0 readiness blockers detected across ' + activeRisks.length + ' registered risk(s)') + ':</strong> ' +
          'Clean schema checks do not guarantee all launch risks are covered. Click <strong>Run Simulated AI Risk Review</strong> to scan business context for unrecorded risks inline without altering this snapshot.' +
          '</div>' +
          '<button type="button" class="button small outline" data-run-ai-discovery="true">Discover Potential Risks</button>' +
          '</div>'
        : '';

      var registeredSummaryHtml = activeRisks.length
        ? '<div class="overview-subhead">All Tracked Risks (' + activeRisks.length + ')</div>' +
          '<div class="reg-summary-grid">' +
          activeRisks.map(function (r) {
            var code = 'R-' + (r.no < 10 ? '0' + r.no : r.no);
            var scoreMeta = (r.likelihood && r.impact)
              ? escapeHtml(r.likelihood) + ' likelihood &times; ' + escapeHtml(r.impact) + ' impact &rarr; ' + escapeHtml(r.inherent_rating || 'Unrated')
              : escapeHtml(r.inherent_rating || 'Unrated');
            var suggestedAct = r.action_plan || r.corrective_mitigation || '';
            return '<article class="reg-summary-card">' +
              '<div class="reg-summary-head">' +
              '<div><span class="risk-id">' + escapeHtml(code) + ' · ' + escapeHtml(r.risk_category) + '</span>' +
              '<div class="erm-risk-title" style="font-size:14px">' + escapeHtml(r.risk_title) + '</div></div>' +
              '<span class="rating ' + ratingClass(r.inherent_rating) + '">' + escapeHtml(r.inherent_rating || 'Unrated') + '</span>' +
              '</div>' +
              (r.risk_description ? '<p class="plain-field"><strong>What could happen?</strong> ' + escapeHtml(r.risk_description) + '</p>' : '') +
              (r.impact_scenario ? '<p class="plain-field"><strong>Why it matters:</strong> ' + escapeHtml(r.impact_scenario) + '</p>' : '') +
              '<div class="erm-meta-line"><span>Owner: ' + escapeHtml(r.risk_owner || 'Unassigned') + '</span><span>Control: ' + escapeHtml(r.implemented || 'Not started') + '</span></div>' +
              '<details class="disc-details" style="margin-top:6px"><summary>Safeguards &amp; scoring details</summary>' +
              '<p><strong>Current safeguard:</strong> ' + escapeHtml(r.preventive_how || 'No preventive safeguard recorded yet') + '</p>' +
              (suggestedAct ? '<p><strong>Suggested action:</strong> ' + escapeHtml(suggestedAct) + '</p>' : '') +
              '<p class="subtle"><strong>Score basis:</strong> ' + scoreMeta + (r.residual_rating ? (' (Target after controls: ' + escapeHtml(r.residual_rating) + ')') : '') + '</p>' +
              '<p class="subtle" style="font-size:11px;margin-top:4px">Simulated risk register entry for demo review (not live AI or verified regulatory compliance check).</p>' +
              '</details>' +
              '</article>';
          }).join('') +
          '</div>'
        : '';

      var discSummaryHtml = renderInlineDiscoveryPanel(bundle, disc, isSubmitted, activeRisks.length);

      var alignHtml = grouped.alignments.length
        ? '<details class="erm-alignments"><summary>Documented Alignments (' + grouped.alignments.length + ') — Controls traced cleanly to brief</summary>' +
          '<div class="erm-alignments-body">' +
          grouped.alignments.map(function (a) {
            return '<div class="erm-alignment-item"><strong>' + escapeHtml(a.title) + '</strong>' +
              '<details class="erm-why"><summary>Details</summary><p>' + escapeHtml(a.detail) + '</p></details></div>';
          }).join('') +
          '</div></details>'
        : '';

      var advTraceIds = findings.map(function (f) { return f.id + ' (' + f.risk_code + ')'; }).join(', ') || 'None';
      var advHtml = '<details class="erm-advanced"><summary>Advanced · Simulation &amp; Rule Provenance</summary>' +
        '<div class="erm-advanced-grid">' +
        '<div><strong>Workflow Stage:</strong> ' + escapeHtml(wfMeta.label) + '</div>' +
        '<div><strong>Assessment Basis:</strong> ' + escapeHtml(assessment.assessment_basis || DemoData.assessmentBasisForScenario(bundle.project.scenario_key)) + '</div>' +
        '<div><strong>Runs Executed:</strong> ' + escapeHtml(assessment.run_count || 1) + ' · <strong>Assessed:</strong> ' + escapeHtml(formatShortTime(assessment.assessed_at)) + '</div>' +
        '<div><strong>Check Status:</strong> <span class="brain-meta ' + statusMeta.cls + '">' + escapeHtml(statusMeta.label) + '</span></div>' +
        '<div><strong>Engine Mode:</strong> ' + escapeHtml((cr && cr.engine) || DemoData.DEMO_PROVENANCE) + '</div>' +
        '<div><strong>Underlying Check IDs:</strong> ' + escapeHtml(advTraceIds) + '</div>' +
        '</div></details>';

      var scoringGuideHtml = renderScoringMatrixGuide('How Risk Levels Are Scored (5 × 4 Guide)', 'scoring-guide-details');

      return '<section class="panel">' +
        historicalCtaHtml +
        fallbackHtml +
        '<div class="erm-toolbar">' +
        '<div><h2>Simulated Risk Review &amp; Business Impact Overview</h2>' +
        '<p class="subtle">' + escapeHtml((cr && cr.summary) || 'Compare your plan against the risk list in plain language (SIMULATED RULE-BASED DEMO · NO LIVE AI).') + '</p></div>' +
        '<div class="buttons">' +
        (!isSubmitted && wfMeta.code === 'completed'
          ? '<button type="button" class="button" id="mark-reviewed-btn">Mark Reviewed</button>'
          : '') +
        '<button type="button" class="button primary" id="run-sim-ai-btn">Run Simulated AI Risk Review</button>' +
        '<button type="button" class="button" id="export-ai-html-btn">Export Report (HTML)</button>' +
        '<button type="button" class="button" id="export-csv-btn">Export CSV</button>' +
        '</div>' +
        '</div>' +
        emptyFlagHtml +
        (riskCardsHtml ? '<div class="overview-subhead">Top Risks &amp; Missing Safeguards</div><div class="erm-risk-list">' + riskCardsHtml + '</div>' : '') +
        scoringGuideHtml +
        discSummaryHtml +
        registeredSummaryHtml +
        alignHtml +
        advHtml +
        '</section>';
    }

    function renderRegisterTab(bundle) {
      var assessment = bundle.assessment;
      var wfCode = assessment && assessment.workflow_state ? assessment.workflow_state : (assessment && assessment.status === 'Not Assessed' ? 'not_assessed' : 'completed');
      if (wfCode === 'not_assessed' || st.assessingProjectId === bundle.project.id) {
        return renderNotAssessedPlaceholder(bundle, 'Risk Register');
      }
      var readOnly = assessment && assessment.status === 'Submitted';
      var cats = bundle.categories || [];
      var cols = (st.refs && st.refs.columns) || [];
      var compactKeys = ['no', 'risk_category', 'risk_title', 'preventive_how', 'implemented', 'inherent_rating', 'treatment_option', 'action_plan', 'risk_owner', 'residual_rating'];
      var visibleCols = st.mode === 'compact'
        ? cols.filter(function (c) { return compactKeys.indexOf(c.key) !== -1; })
        : cols;

      var allRisks = bundle.risks || [];
      var filtered = allRisks.filter(function (r) {
        if (!st.showArchived && r.is_archived) return false;
        if (st.filterCategory && r.risk_category !== st.filterCategory) return false;
        if (st.filterRating && r.inherent_rating !== st.filterRating) return false;
        if (st.filterImplemented && r.implemented !== st.filterImplemented) return false;
        if (st.search) {
          var q = st.search.toLowerCase();
          var hay = [r.risk_title, r.risk_description, r.preventive_how, r.action_plan, r.risk_owner, r.risk_category].join(' ').toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });

      var groupIdxMap = { Core: 0, Controls: 1, Inherent: 2, Treatment: 3, Residual: 4, Governance: 5 };
      var headRow = '<tr>' + visibleCols.map(function (c, i) {
        var gIdx = groupIdxMap[c.group] || 0;
        var frozen = st.freeze === 'core' && i < 3 ? ' frozen-cell' + (i === 2 ? ' frozen-edge' : '') : '';
        return '<th class="header-standalone header-group-' + gIdx + frozen + '" style="--freeze-left:' + (i * 150) + 'px">' + escapeHtml(c.label) + '</th>';
      }).join('') + '<th class="header-standalone header-group-5">Actions</th></tr>';

      var bodyRows = filtered.map(function (r) {
        var needsAttn = (r.inherent_rating === 'High' || r.inherent_rating === 'Extreme') && (!r.action_plan || !r.risk_owner || !r.target_date);
        var cells = visibleCols.map(function (c, i) {
          var key = c.key;
          var val = r[key] == null ? '' : String(r[key]);
          var frozen = st.freeze === 'core' && i < 3 ? ' frozen-cell' + (i === 2 ? ' frozen-edge' : '') : '';
          var attnCls = needsAttn && (key === 'action_plan' || key === 'risk_owner' || key === 'target_date') ? ' needs-attention' : '';

          if (key === 'no') {
            return '<td class="sticky-no' + frozen + '"><span class="risk-id">R-' + (r.no < 10 ? '0' + r.no : r.no) + '</span>' +
              '<span class="risk-row-position">rev ' + escapeHtml(r.revision) + (r.is_archived ? ' (Archived)' : '') + '</span>' +
              '<div class="frozen-risk-name">' + escapeHtml(r.risk_title) + '</div></td>';
          }
          if (key === 'inherent_rating' || key === 'residual_rating') {
            return '<td class="' + frozen + '"><span class="rating ' + ratingClass(val) + '">' + escapeHtml(val || 'Pending') + '</span></td>';
          }
          if (readOnly) {
            return '<td class="' + frozen + attnCls + '"><div class="risk-cell"><div class="readonly">' + escapeHtml(val || '—') + '</div></div></td>';
          }
          if (key === 'likelihood' || key === 'target_likelihood') {
            var lOpts = ((st.refs && st.refs.likelihoods) || []).map(function (l) {
              return '<option value="' + escapeHtml(l.level) + '"' + (val === l.level ? ' selected' : '') + '>' + escapeHtml(l.label) + '</option>';
            }).join('');
            return '<td class="' + frozen + '"><div class="risk-cell"><select data-edit-risk="' + r.id + '" data-rev="' + r.revision + '" data-field="' + key + '">' + lOpts + '</select></div></td>';
          }
          if (key === 'impact' || key === 'target_impact') {
            var iOpts = ((st.refs && st.refs.impacts) || []).map(function (im) {
              return '<option value="' + escapeHtml(im.level) + '"' + (val === im.level ? ' selected' : '') + '>' + escapeHtml(im.label) + '</option>';
            }).join('');
            return '<td class="' + frozen + '"><div class="risk-cell"><select data-edit-risk="' + r.id + '" data-rev="' + r.revision + '" data-field="' + key + '">' + iOpts + '</select></div></td>';
          }
          if (key === 'implemented') {
            var impOpts = ((st.refs && st.refs.implemented) || []).map(function (im) {
              return '<option value="' + escapeHtml(im) + '"' + (val === im ? ' selected' : '') + '>' + escapeHtml(im) + '</option>';
            }).join('');
            return '<td class="' + frozen + '"><div class="risk-cell"><select data-edit-risk="' + r.id + '" data-rev="' + r.revision + '" data-field="' + key + '">' + impOpts + '</select></div></td>';
          }
          if (key === 'treatment_option') {
            var trOpts = ((st.refs && st.refs.treatments) || []).map(function (tr) {
              return '<option value="' + escapeHtml(tr) + '"' + (val === tr ? ' selected' : '') + '>' + escapeHtml(tr) + '</option>';
            }).join('');
            return '<td class="' + frozen + '"><div class="risk-cell"><select data-edit-risk="' + r.id + '" data-rev="' + r.revision + '" data-field="' + key + '">' + trOpts + '</select></div></td>';
          }
          if (key === 'risk_owner' || key === 'target_date' || key === 'risk_category' || key === 'risk_title') {
            return '<td class="' + frozen + attnCls + '"><div class="risk-cell"><input type="' + (key === 'target_date' ? 'date' : 'text') + '" value="' + escapeHtml(val) + '" data-edit-risk="' + r.id + '" data-rev="' + r.revision + '" data-field="' + key + '"></div></td>';
          }
          return '<td class="' + frozen + attnCls + '"><div class="risk-cell"><textarea data-edit-risk="' + r.id + '" data-rev="' + r.revision + '" data-field="' + key + '">' + escapeHtml(val) + '</textarea></div></td>';
        }).join('');

        var actionCell = '<td><div class="inline-actions">' +
          '<button type="button" class="text-link" data-open-comments="' + r.id + '">Remarks</button>' +
          (readOnly ? '' :
            (r.is_archived
              ? '<button type="button" class="text-link" data-risk-action="restore" data-risk-id="' + r.id + '">Restore</button>'
              : '<button type="button" class="text-link" data-risk-action="move-up" data-risk-id="' + r.id + '">Move Up</button>' +
                '<button type="button" class="text-link" data-risk-action="move-down" data-risk-id="' + r.id + '">Move Down</button>' +
                '<button type="button" class="text-link" data-risk-action="archive" data-risk-id="' + r.id + '">Archive</button>') +
            '<button type="button" class="text-link danger" data-risk-action="delete" data-risk-id="' + r.id + '">Delete</button>') +
          '</div></td>';

        return '<tr>' + cells + actionCell + '</tr>';
      }).join('');

      var catOptions = '<option value="">All Categories</option>' + cats.map(function (c) {
        return '<option value="' + escapeHtml(c.name) + '"' + (st.filterCategory === c.name ? ' selected' : '') + '>' + escapeHtml(c.name) + '</option>';
      }).join('');

      return '<section class="scorecard-workspace' + (st.focusMode ? ' focus-mode' : '') + '">' +
        '<div class="focus-heading"><strong>' + escapeHtml(bundle.project.name) + ' — Risk Register</strong>' +
        '<button type="button" class="button small" id="exit-focus-btn">Exit Full-Screen</button></div>' +
        (readOnly ? '<div class="read-only-banner">Submitted snapshot is locked. Withdraw to Draft on the Reports tab to edit entries.</div>' : '') +
        '<div class="toolbar">' +
        '<div class="buttons">' +
        '<button type="button" class="button small' + (st.mode === 'compact' ? ' primary' : '') + '" id="mode-compact-btn">Compact (10 cols)</button>' +
        '<button type="button" class="button small' + (st.mode === 'full' ? ' primary' : '') + '" id="mode-full-btn">Full Register (19 cols)</button>' +
        '<button type="button" class="button small expand-control" id="toggle-focus-btn">' + (st.focusMode ? 'Exit Full-Screen' : 'Full-Screen Grid') + '</button>' +
        '<button type="button" class="button small" id="export-csv-btn">Export CSV (Safe)</button>' +
        '</div>' +
        '<label>Search <input type="search" id="scorecard-search" value="' + escapeHtml(st.search) + '" placeholder="Filter risk title, owner, control..."></label>' +
        '</div>' +
        '<div class="structured-filters">' +
        '<div class="filter-row">' +
        '<label class="filter-field"><span>Category</span><select id="filter-category">' + catOptions + '</select></label>' +
        '<label class="filter-field"><span>Inherent Risk Level</span><select id="filter-rating">' +
        '<option value="">All Levels</option>' +
        ['Extreme', 'High', 'Moderate', 'Low'].map(function (lv) {
          return '<option value="' + lv + '"' + (st.filterRating === lv ? ' selected' : '') + '>' + lv + '</option>';
        }).join('') +
        '</select></label>' +
        '<label class="filter-field"><span>Control Implemented?</span><select id="filter-implemented">' +
        '<option value="">All Statuses</option>' +
        ((st.refs && st.refs.implemented) || []).map(function (im) {
          return '<option value="' + escapeHtml(im) + '"' + (st.filterImplemented === im ? ' selected' : '') + '>' + escapeHtml(im) + '</option>';
        }).join('') +
        '</select></label>' +
        '<label class="filter-field"><span>Freeze Columns</span><select id="freeze-select">' +
        '<option value="none"' + (st.freeze === 'none' ? ' selected' : '') + '>No Freeze</option>' +
        '<option value="core"' + (st.freeze === 'core' ? ' selected' : '') + '>Freeze First 3 Cols</option>' +
        '</select></label>' +
        '</div>' +
        '<div class="filter-utility">' +
        '<label><input type="checkbox" id="toggle-archived"' + (st.showArchived ? ' checked' : '') + '> Show Archived Rows</label>' +
        '<button type="button" class="button small" id="clear-filters-btn">Clear Filters</button>' +
        '<span class="filter-results">Showing ' + filtered.length + ' of ' + allRisks.length + ' rows</span>' +
        '</div></div>' +
        renderScoringMatrixGuide('How Risk Levels Are Scored (5 × 4 Guide)', 'scoring-guide-details') +
        '<div class="scorecard-wrap"><table class="scorecard"><thead>' + headRow + '</thead><tbody>' +
        (bodyRows || '<tr><td colspan="' + (visibleCols.length + 1) + '" class="empty">No matching risk rows found.</td></tr>') +
        '</tbody></table></div>' +
        (readOnly ? '' : '<button type="button" class="add-row" id="add-risk-row-btn">+ Add Risk Row</button>') +
        '</section>';
    }

    function renderActionsTab(bundle) {
      var assessment = bundle.assessment;
      var wfCode = assessment && assessment.workflow_state ? assessment.workflow_state : (assessment && assessment.status === 'Not Assessed' ? 'not_assessed' : 'completed');
      if (wfCode === 'not_assessed' || st.assessingProjectId === bundle.project.id) {
        return renderNotAssessedPlaceholder(bundle, 'Actions');
      }
      var cr = bundle.contextual_review;
      var proposals = (cr && cr.proposals) || [];
      var followUps = (bundle.risk_brain && bundle.risk_brain.questions) || [];

      var fuRows = followUps.map(function (q) {
        var urgCls = q.urgency === 'Urgent' ? 'urgent' : 'follow-up';
        return '<tr>' +
          '<td><strong>' + escapeHtml(q.title || q.question) + '</strong>' +
          '<div class="subtle">' + escapeHtml(q.risk_title || ('Row #' + q.risk_no)) + '</div></td>' +
          '<td><span class="erm-urgency ' + urgCls + '">' + escapeHtml(q.urgency || q.severity) + '</span></td>' +
          '<td><span class="chip ' + (q.status === 'Resolved' ? 'draft' : 'pending') + '">' + escapeHtml(q.status) + '</span>' +
          (q.response_text ? '<div class="subtle" style="margin-top:4px">' + escapeHtml(q.response_text) + '</div>' : '') + '</td>' +
          '<td><button type="button" class="button small primary" data-record-followup="' + escapeHtml(q.id) + '">' +
          (q.status === 'Resolved' ? 'Edit Note' : 'Record Update') + '</button></td>' +
          '</tr>';
      }).join('') || '<tr><td colspan="4" class="empty">No open control follow-ups.</td></tr>';

      var propRows = proposals.map(function (p) {
        var isProposed = p.status === 'Proposed';
        return '<tr>' +
          '<td><strong>' + escapeHtml(p.action) + '</strong><div class="subtle">' + escapeHtml(p.rationale) + '</div></td>' +
          '<td><span class="chip ' + (p.status === 'Accepted' ? 'draft' : p.status === 'Deferred' ? 'pending' : '') + '">' + escapeHtml(p.status) + '</span></td>' +
          '<td><div class="buttons">' +
          (isProposed
            ? '<button type="button" class="button small primary" data-prop-action="accept" data-prop-id="' + escapeHtml(p.id) + '">Apply</button>' +
              '<button type="button" class="button small" data-prop-edit="' + escapeHtml(p.id) + '">Edit &amp; Apply</button>' +
              '<button type="button" class="button small" data-prop-action="defer" data-prop-id="' + escapeHtml(p.id) + '">Defer</button>' +
              '<button type="button" class="button small danger" data-prop-action="dismiss" data-prop-id="' + escapeHtml(p.id) + '">Dismiss</button>'
            : '<button type="button" class="button small" data-prop-action="reconsider" data-prop-id="' + escapeHtml(p.id) + '">Reopen</button>') +
          '</div></td>' +
          '</tr>';
      }).join('') || '<tr><td colspan="3" class="empty">No pending register updates.</td></tr>';

      return '<section class="panel">' +
        '<div class="erm-toolbar">' +
        '<div><h2>Open Control &amp; Governance Actions</h2><p class="subtle">Assign owners, record control evidence, or apply drafted register updates cleanly.</p></div>' +
        '<div class="buttons"><button type="button" class="button" id="refresh-actions-btn">Refresh Action List</button>' +
        '<button type="button" class="button" id="check-brief-btn">Check Brief Coverage</button></div>' +
        '</div>' +
        '<table class="erm-action-table"><thead><tr><th>Action Needed</th><th>Urgency</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
        fuRows +
        '</tbody></table>' +
        '</section>' +
        '<section class="panel">' +
        '<h2>Recommended Register Updates</h2>' +
        '<table class="erm-action-table"><thead><tr><th>Proposed Update</th><th>Status</th><th>Decision</th></tr></thead><tbody>' +
        propRows +
        '</tbody></table>' +
        '</section>';
    }

    function renderReportsTab(bundle) {
      var assessment = bundle.assessment;
      var wfCode = assessment && assessment.workflow_state ? assessment.workflow_state : (assessment && assessment.status === 'Not Assessed' ? 'not_assessed' : 'completed');
      if (wfCode === 'not_assessed' || st.assessingProjectId === bundle.project.id) {
        return renderNotAssessedPlaceholder(bundle, 'Reports & Governance Readiness');
      }
      var isSubmitted = assessment && assessment.status === 'Submitted';
      var issues = (bundle.validation && bundle.validation.issues) || [];
      var docs = bundle.documents || [];
      var refs = st.refs;

      var valHtml = issues.length
        ? '<div class="validation-summary"><strong>Submission Readiness Blockers / Warnings (' + issues.length + '):</strong>' +
          '<ul>' + issues.map(function (i) { return '<li>[' + escapeHtml(i.severity) + '] ' + escapeHtml(i.message) + '</li>'; }).join('') + '</ul></div>'
        : '<div class="brain-clear">All required governance fields populated — ready to submit snapshot.</div>';

      var docCards = docs.map(function (d) {
        return '<article class="document-card">' +
          '<div class="document-label">' + escapeHtml(d.doc_type) + ' · ' + escapeHtml(d.filename) + '</div>' +
          '<h3>' + escapeHtml(d.title) + '</h3>' +
          '<div class="evidence-quote">' + escapeHtml(d.excerpt) + '</div>' +
          '<div class="row"><small class="subtle">' + escapeHtml(d.chars) + ' chars</small>' +
          '<button type="button" class="button small danger" data-del-doc="' + d.id + '">Remove</button></div>' +
          '</article>';
      }).join('') || '<div class="empty">No supporting briefs attached.</div>';

      var histHtml = (st.history || []).slice(0, 8).map(function (h) {
        return '<div class="timeline-item"><strong>' + escapeHtml(h.action) + '</strong>' +
          '<small>' + escapeHtml(h.at) + ' · ' + escapeHtml(h.actor) + '</small><p>' + escapeHtml(h.detail) + '</p></div>';
      }).join('') || '<div class="empty">No local activity yet.</div>';

      return '<section class="panel">' +
        '<div class="erm-toolbar">' +
        '<div><h2>Governance Readiness &amp; Exports</h2><p class="subtle">Status: <strong>' + escapeHtml(assessment ? assessment.status : 'Draft') + '</strong> (v' + escapeHtml((assessment && assessment.version_no) || 1) + ')</p></div>' +
        '<div class="buttons">' +
        '<button type="button" class="button" id="export-ai-html-btn">Download HTML Report</button>' +
        '<button type="button" class="button" id="export-ai-md-btn">Download Markdown</button>' +
        '<button type="button" class="button" id="export-csv-btn">Download CSV Register</button>' +
        '<button type="button" class="button" id="print-view-btn">Print</button>' +
        (isSubmitted
          ? '<button type="button" class="button" id="withdraw-btn">Withdraw to Draft</button>' +
            '<button type="button" class="button primary" id="new-revision-btn">New Revision</button>'
          : '<button type="button" class="button primary" id="submit-demo-btn">Submit Snapshot</button>') +
        '</div></div>' +
        valHtml +
        '</section>' +
        '<section class="panel">' +
        '<h2>Supporting Fictional Briefs</h2>' +
        '<div class="document-grid">' + docCards + '</div>' +
        '<details><summary style="cursor:pointer;font-weight:700;color:#225c94">Attach Another Fictional Brief</summary>' +
        '<form id="add-doc-form" class="form-grid" style="margin-top:10px">' +
        '<div><label for="doc-title-input">Document Title</label><input id="doc-title-input" required placeholder="e.g., Courier Customs Addendum (Fictional)"></div>' +
        '<div><label for="doc-type-input">Document Type</label><input id="doc-type-input" value="Policy Addendum"></div>' +
        '<div class="wide"><label for="doc-body-input">Fictional Excerpt</label><textarea id="doc-body-input" rows="3" required placeholder="Include terms such as customs duty or 3% reserve..."></textarea></div>' +
        '<div><button type="submit" class="button primary">Add Fictional Document</button></div>' +
        '</form></details>' +
        '</section>' +
        '<section class="panel">' +
        renderScoringMatrixGuide('How Risk Levels Are Scored (5 × 4 Guide)', 'scoring-guide-details') +
        '<details style="margin-top:10px"><summary style="cursor:pointer;font-weight:700;color:#173762">Audit Trail (' + (st.history || []).length + ' entries)</summary>' +
        '<div style="margin-top:10px">' + histHtml + '</div></details>' +
        '</section>';
    }

    function renderProjectView() {
      var b = st.bundle;
      if (!b) return renderDashboardView();
      var assess = b.assessment || { status: 'Draft', version_no: 1 };
      var isAssessing = st.assessingProjectId === b.project.id;
      var wfCode = isAssessing
        ? 'assessing'
        : (assess.workflow_state || (assess.status === 'Not Assessed' ? 'not_assessed' : 'completed'));
      var isBlank = wfCode === 'not_assessed' || isAssessing;
      var wfMeta = workflowStageMeta(Object.assign({}, assess, { workflow_state: wfCode }));
      var counts = b.counts || {};
      var issues = (b.validation && b.validation.issues) || [];
      var openBlockers = issues.filter(function (i) { return i.severity === 'Error'; }).length;
      var openFollowUps = ((b.risk_brain && b.risk_brain.questions) || []).filter(function (q) { return q.status !== 'Resolved'; }).length;

      var openRisksDisplay = isBlank ? '—' : escapeHtml(counts.active || 0);
      var exposureDisplay = isBlank ? '—' : escapeHtml((counts.Extreme || 0) + (counts.High || 0));
      var actionsDisplay = isBlank ? '—' : escapeHtml(openFollowUps);
      var blockersDisplay = isBlank ? '—' : escapeHtml(openBlockers);
      var statSub = isAssessing ? 'Calculating...' : 'Not yet assessed';

      var header = '<div class="header-row">' +
        '<div>' +
        '<div class="eyebrow">' + escapeHtml(b.project.kind) + ' · ' + escapeHtml(b.project.business_unit) + '</div>' +
        '<h1>' + escapeHtml(b.project.name) + '</h1>' +
        '<p class="subtle">' + escapeHtml(b.project.summary) + '</p>' +
        '</div>' +
        '<div class="buttons">' +
        (b.project.assessment_label ? '<span class="chip">' + escapeHtml(b.project.assessment_label) + '</span>' : '') +
        '<span class="chip ' + (assess.status === 'Submitted' ? 'pending' : (assess.status === 'Not Assessed' ? 'unassessed' : 'draft')) + '">' + escapeHtml(assess.status) + ' · v' + escapeHtml(assess.version_no || 1) + '</span>' +
        '<span class="chip ' + wfMeta.cls + '" id="workflow-stage-chip">' + escapeHtml(wfMeta.label) + '</span>' +
        '<button type="button" class="button small back-nav" id="view-profile-btn">Business Profile</button>' +
        '</div>' +
        '</div>' +
        '<section class="stat-grid">' +
        '<div class="stat"><small>Open Risks</small><strong>' + openRisksDisplay + '</strong><span class="stat-note">' + (isBlank ? statSub : 'Tracked in risk register') + '</span></div>' +
        '<div class="stat"><small>High-Priority Risks</small><strong>' + exposureDisplay + '</strong><span class="stat-note">' + (isBlank ? statSub : 'High / Critical exposure') + '</span></div>' +
        '<div class="stat"><small>Open Actions</small><strong>' + actionsDisplay + '</strong><span class="stat-note">' + (isBlank ? statSub : 'Missing owners or unfinished checks') + '</span></div>' +
        '<div class="stat' + (!isBlank && openBlockers ? ' stat-warn' : '') + '"><small>Submission Blockers</small><strong>' + blockersDisplay + '</strong><span class="stat-note">' + (isBlank ? statSub : 'Must be fixed before final sign-off') + '</span></div>' +
        '</section>';

      var tabs = '<nav class="tabs" aria-label="Dashboard Sections">' +
        [
          { id: 'overview', label: 'Overview' },
          { id: 'register', label: 'Risk Register' },
          { id: 'actions', label: 'Actions (' + (isBlank ? '—' : openFollowUps) + ')' },
          { id: 'reports', label: 'Reports' },
        ].map(function (t) {
          return '<button type="button" class="tab' + (st.tab === t.id ? ' active' : '') + '" data-tab-id="' + t.id + '">' + escapeHtml(t.label) + '</button>';
        }).join('') +
        '</nav>';

      var body = '';
      if (st.tab === 'overview') body = renderOverviewTab(b);
      else if (st.tab === 'register') body = renderRegisterTab(b);
      else if (st.tab === 'actions') body = renderActionsTab(b);
      else body = renderReportsTab(b);

      return header + tabs + body;
    }

    function openAssignOwnerModal(riskId, openerEl) {
      var row = st.bundle && (st.bundle.risks || []).find(function (r) { return r.id === Number(riskId); });
      if (!row) return;
      var html = '<form id="assign-owner-form" data-risk-id="' + row.id + '" data-rev="' + row.revision + '" class="form-grid">' +
        '<div><label for="ao-owner">Risk Owner</label><input id="ao-owner" required value="' + escapeHtml(row.risk_owner) + '" placeholder="e.g., Storefront Ops Lead"></div>' +
        '<div><label for="ao-date">Target Date</label><input id="ao-date" type="date" required value="' + escapeHtml(row.target_date) + '"></div>' +
        '<div class="wide"><label for="ao-plan">Action Plan</label><textarea id="ao-plan" rows="3" required placeholder="Describe concrete remediation milestone...">' + escapeHtml(row.action_plan) + '</textarea></div>' +
        '<div class="wide"><button type="submit" class="button primary">Save Owner &amp; Action Plan</button></div>' +
        '</form>';
      openModal('Assign Owner & Due Date', row.risk_title, html, openerEl);
    }

    function openControlStatusModal(riskId, openerEl) {
      var row = st.bundle && (st.bundle.risks || []).find(function (r) { return r.id === Number(riskId); });
      if (!row) return;
      var impOpts = ((st.refs && st.refs.implemented) || []).map(function (im) {
        return '<option value="' + escapeHtml(im) + '"' + (row.implemented === im ? ' selected' : '') + '>' + escapeHtml(im) + '</option>';
      }).join('');
      var html = '<form id="control-status-form" data-risk-id="' + row.id + '" data-rev="' + row.revision + '" class="form-grid">' +
        '<div class="wide"><label for="cs-impl">Control Implemented?</label><select id="cs-impl">' + impOpts + '</select></div>' +
        '<div class="wide"><label for="cs-prev">Preventive Control</label><textarea id="cs-prev" rows="3" required>' + escapeHtml(row.preventive_how) + '</textarea></div>' +
        '<div class="wide"><button type="submit" class="button primary">Update Control Status</button></div>' +
        '</form>';
      openModal('Update Control Status', row.risk_title, html, openerEl);
    }

    function openFollowUpModal(qId, openerEl) {
      var followUps = (st.bundle && st.bundle.risk_brain && st.bundle.risk_brain.questions) || [];
      var q = followUps.find(function (item) { return String(item.id) === String(qId); });
      if (!q) return;
      var html = '<form id="followup-form" data-q-id="' + escapeHtml(q.id) + '" class="form-grid">' +
        '<div class="wide"><p class="subtle">' + escapeHtml(q.question) + '</p></div>' +
        '<div class="wide"><label for="fu-note">Control / Remediation Update Note</label>' +
        '<textarea id="fu-note" rows="3" required placeholder="' + escapeHtml(q.evidence_hint) + '">' + escapeHtml(q.response_text || '') + '</textarea></div>' +
        '<div class="wide"><button type="submit" class="button primary">Record Update</button></div>' +
        '</form>';
      openModal('Record Control Update', q.risk_title || ('Row #' + q.risk_no), html, openerEl);
    }

    function openProposalModal(propId, openerEl) {
      var cr = st.bundle && st.bundle.contextual_review;
      var prop = cr && (cr.proposals || []).find(function (p) { return String(p.id) === String(propId); });
      if (!prop) return;
      var fields = prop.fields || {};
      var formHtml = '<form id="proposal-edit-form" class="ctx-editor" data-prop-id="' + escapeHtml(prop.id) + '">' +
        Object.keys(fields).map(function (k) {
          return '<div class="ctx-editor-field"><label>' + escapeHtml(k) +
            '<textarea name="' + escapeHtml(k) + '" rows="2">' + escapeHtml(fields[k]) + '</textarea></label></div>';
        }).join('') +
        '<div class="wide buttons"><button type="submit" class="button primary">Apply Edited Update</button></div>' +
        '</form>';
      openModal('Edit Recommended Register Update', prop.action, formHtml, openerEl);
    }

    function openCommentsModal(riskId, openerEl) {
      var list = api('/projects/' + st.projectId + '/comments' + (riskId ? '?risk_id=' + encodeURIComponent(riskId) : '')).comments;
      var items = list.map(function (c) {
        return '<div class="comment">' +
          '<div class="comment-meta"><strong>' + escapeHtml(c.author) + '</strong><span>' + escapeHtml(c.status) + ' · ' + escapeHtml(c.created_at) + '</span></div>' +
          '<p>' + escapeHtml(c.body) + '</p>' +
          (c.status !== 'Resolved' ? '<button type="button" class="button small" data-resolve-comment="' + c.id + '">Mark Resolved</button>' : '') +
          '</div>';
      }).join('') || '<div class="empty">No remarks yet.</div>';

      var form = '<form id="add-comment-form" data-risk-id="' + escapeHtml(riskId || '') + '">' +
        '<label for="new-comment-body">Add Reviewer Note</label>' +
        '<textarea id="new-comment-body" rows="3" required placeholder="Enter note..."></textarea>' +
        '<button type="submit" class="button primary">Save Remark</button>' +
        '</form>';
      openModal('Reviewer Remarks', riskId ? 'Scoped to Risk Row ID ' + riskId : 'Assessment Remarks', items + form, openerEl);
    }

    function renderDiscoveryCard(it, isSubmitted) {
      var stCls = it.status === 'Dismissed' ? ' is-dismissed' : (it.status === 'Added' ? ' is-added' : (it.status === 'Staged' ? ' is-staged' : ''));
      var actions = '';
      if (it.status === 'Added') {
        actions = '<span class="chip draft">Added to Register</span>';
      } else if (it.status === 'Dismissed') {
        actions = '<button type="button" class="button small" data-disc-action="restore" data-disc-id="' + escapeHtml(it.id) + '">Restore Suggestion</button>';
      } else if (isSubmitted) {
        actions = '<button type="button" class="button small" data-disc-action="stage" data-disc-id="' + escapeHtml(it.id) + '"' + (it.status === 'Staged' ? ' disabled' : '') + '>' + (it.status === 'Staged' ? 'Staged for Next Draft' : 'Stage for Next Draft') + '</button>' +
          '<button type="button" class="button small outline" id="disc-withdraw-' + escapeHtml(it.id) + '" data-disc-action="withdraw-add" data-disc-id="' + escapeHtml(it.id) + '">Withdraw to Draft &amp; Add</button>' +
          '<button type="button" class="button small" data-disc-action="dismiss" data-disc-id="' + escapeHtml(it.id) + '">Dismiss</button>';
      } else {
        actions = '<button type="button" class="button small primary" data-disc-action="add" data-disc-id="' + escapeHtml(it.id) + '">Add to Risk Register</button>' +
          '<button type="button" class="button small" data-disc-action="dismiss" data-disc-id="' + escapeHtml(it.id) + '">Dismiss</button>';
      }

      return '<article class="disc-card' + stCls + '" data-disc-card="' + escapeHtml(it.id) + '">' +
        '<div class="disc-card-head">' +
        '<div><span class="risk-id">' + escapeHtml(it.id) + ' · ' + escapeHtml(it.risk_category) + '</span>' +
        '<div class="erm-risk-title" style="font-size:15px">' + escapeHtml(it.risk_title) + '</div></div>' +
        '<div class="disc-badges">' +
        '<span class="rating ' + ratingClass(it.suggested_rating) + '">Suggested: ' + escapeHtml(it.suggested_rating) + '</span>' +
        '<span class="disc-conf">' + escapeHtml(it.confidence) + '</span>' +
        '<span class="chip ' + (it.status === 'Added' ? 'draft' : (it.status === 'Staged' ? 'pending' : '')) + '">' + escapeHtml(it.status) + '</span>' +
        '</div></div>' +
        '<div class="disc-context">' +
        '<div><strong>What could happen?</strong> ' + escapeHtml(it.risk_description || it.context_link) + '</div>' +
        '<div style="margin-top:4px"><strong>Why it matters:</strong> ' + escapeHtml(it.impact_scenario || it.context_link) + '</div>' +
        '<div style="margin-top:4px"><strong>Suggested action:</strong> ' + escapeHtml(it.preventive_how) + '</div>' +
        '</div>' +
        '<details class="disc-details">' +
        '<summary>Why ARIES flagged it · Evidence limit &amp; simulation note</summary>' +
        '<div class="disc-details-body">' +
        '<div><strong>Matched Business Context:</strong> ' + escapeHtml(it.context_link) + '</div>' +
        '<div><strong>Why Flagged:</strong> ' + escapeHtml(it.why_flagged) + '</div>' +
        '<div><strong>Category &amp; Score:</strong> ' + escapeHtml(it.risk_category) + ' · Suggested level: ' + escapeHtml(it.suggested_rating) + ' (' + escapeHtml(it.likelihood || '') + ' likelihood × ' + escapeHtml(it.impact || '') + ' impact)</div>' +
        (it.corrective_mitigation ? '<div><strong>If it happens (fallback):</strong> ' + escapeHtml(it.corrective_mitigation) + '</div>' : '') +
        '<div><strong>Simulation &amp; Evidence Limit:</strong> ' + escapeHtml(it.evidence_limit) + '</div>' +
        '</div></details>' +
        '<div class="buttons disc-card-actions">' + actions + '</div>' +
        '</article>';
    }

    function renderInlineDiscoveryPanel(bundle, disc, isSubmitted, activeRiskCount) {
      if (!disc) return '';
      var items = Array.isArray(disc.items) ? disc.items : [];
      var suggestedItems = items.filter(function (it) { return it.status === 'Suggested' || it.status === 'Staged'; });
      var acceptedItems = items.filter(function (it) { return it.status === 'Added'; });
      var dismissedItems = items.filter(function (it) { return it.status === 'Dismissed'; });
      var pureSuggestedCount = items.filter(function (it) { return it.status === 'Suggested'; }).length;
      var stagedCount = items.filter(function (it) { return it.status === 'Staged'; }).length;
      var acceptedCount = acceptedItems.length;
      var dismissedCount = dismissedItems.length;
      var activeCount = disc.existing_controls_count != null ? disc.existing_controls_count : activeRiskCount;

      var fallbackNotice = disc.fallback_mode
        ? '<div class="fallback-banner"><strong>' + escapeHtml(disc.fallback_notice) + '</strong></div>'
        : '';

      var lockNotice = isSubmitted
        ? '<div class="disc-lock-note"><strong>Submitted Snapshot Protection (' + escapeHtml(bundle.assessment.status) + ' · v' + escapeHtml(bundle.assessment.version_no || 1) + '):</strong> Inline suggestions are read-only and never alter this locked snapshot automatically. Use <strong>Stage for Next Draft</strong>, <strong>Dismiss</strong>, or explicitly confirm <strong>Withdraw to Draft &amp; Add</strong>.</div>'
        : '';

      var countsHtml =
        '<div class="disc-counts-row" aria-label="Discovery summary counts">' +
        '<span class="disc-count-pill is-suggested">Suggested: <strong>' + pureSuggestedCount + '</strong></span>' +
        '<span class="disc-count-pill is-staged">Staged: <strong>' + stagedCount + '</strong></span>' +
        '<span class="disc-count-pill is-accepted">Accepted: <strong>' + acceptedCount + '</strong></span>' +
        '<span class="disc-count-pill is-dismissed">Dismissed: <strong>' + dismissedCount + '</strong></span>' +
        '</div>';

      var suggestedSection =
        '<div class="disc-group" data-disc-group="suggested">' +
        '<div class="disc-group-head">Suggested &amp; Staged Gaps (' + suggestedItems.length + ')</div>' +
        (suggestedItems.length
          ? '<div class="disc-list">' + suggestedItems.map(function (it) { return renderDiscoveryCard(it, isSubmitted); }).join('') + '</div>'
          : '<div class="disc-group-empty">All surfaced missing-risk suggestions have been accepted or dismissed.</div>') +
        '</div>';

      var acceptedSection =
        '<div class="disc-group" data-disc-group="accepted">' +
        '<div class="disc-group-head">Accepted into Register (' + acceptedCount + ')</div>' +
        (acceptedItems.length
          ? '<div class="disc-list">' + acceptedItems.map(function (it) { return renderDiscoveryCard(it, isSubmitted); }).join('') + '</div>'
          : '<div class="disc-group-empty">No discovered risks added to the Risk Register yet.</div>') +
        '</div>';

      var dismissedSection = dismissedItems.length
        ? '<div class="disc-group is-dismissed-group" data-disc-group="dismissed">' +
          '<div class="disc-group-head">Dismissed Suggestions (' + dismissedCount + ')</div>' +
          '<div class="disc-list">' + dismissedItems.map(function (it) { return renderDiscoveryCard(it, isSubmitted); }).join('') + '</div>' +
          '</div>'
        : '';

      return '<section class="disc-panel" id="overview-discovery-panel" aria-labelledby="overview-discovery-heading">' +
        '<div class="disc-summary-bar">' +
        '<div><span class="disc-disclosure-pill">SIMULATED RULE-BASED DEMO · NO LIVE AI</span>' +
        '<h3 id="overview-discovery-heading" tabindex="-1">Simulated AI Risk Review — Missing Risk Discovery</h3>' +
        '<p class="subtle">Analyzed <strong>' + escapeHtml(activeCount) + ' existing registered risk(s)</strong> against business context · ' + escapeHtml(disc.summary) + '</p>' +
        countsHtml + '</div>' +
        '<button type="button" class="button small" id="refresh-disc-btn" data-run-ai-discovery="true">Refresh Discovery</button>' +
        '</div>' +
        fallbackNotice +
        lockNotice +
        '<div class="disc-sections">' +
        suggestedSection +
        acceptedSection +
        dismissedSection +
        '</div></section>';
    }

    function openWithdrawAddConfirmModal(discId, openerEl) {
      if (typeof document === 'undefined' || !st.bundle) return;
      var disc = st.bundle.ai_discovery;
      var item = disc && Array.isArray(disc.items)
        ? disc.items.find(function (it) { return String(it.id) === String(discId); })
        : null;
      if (!item) return;
      var bodyHtml =
        '<p class="welcome-lead">This assessment is currently a locked <strong>Submitted</strong> snapshot (v' + escapeHtml((st.bundle.assessment && st.bundle.assessment.version_no) || 1) + ').</p>' +
        '<div class="disc-lock-note" style="margin-bottom:12px">Confirming will unlock the snapshot status back to <strong>Draft</strong> and add <strong>' + escapeHtml(item.risk_title) + '</strong> (' + escapeHtml(item.id) + ') to the Risk Register.</div>' +
        '<div class="buttons" style="justify-content:flex-end">' +
        '<button type="button" class="button" id="cancel-withdraw-add-btn">Cancel</button>' +
        '<button type="button" class="button primary" id="confirm-withdraw-add-btn" data-confirm-withdraw-add="' + escapeHtml(item.id) + '">Confirm Withdraw &amp; Add</button>' +
        '</div>';
      openModal(
        'Confirm Withdraw to Draft & Add Risk',
        st.bundle.project.name,
        bodyHtml,
        openerEl,
        { compact: true }
      );
    }

    function findDiscCardElement(dId) {
      if (typeof document === 'undefined') return null;
      var cards = document.querySelectorAll('[data-disc-card]');
      for (var i = 0; i < cards.length; i += 1) {
        if (cards[i].getAttribute('data-disc-card') === String(dId)) return cards[i];
      }
      return null;
    }

    function applyInlineDiscoveryAction(dAction, dId, triggerEl) {
      if (dAction === 'withdraw-add') {
        openWithdrawAddConfirmModal(dId, triggerEl);
        return;
      }
      try {
        api('/projects/' + st.projectId + '/ai-review/items/' + encodeURIComponent(dId) + '/' + encodeURIComponent(dAction), { method: 'POST' });
        showToast(
          dAction === 'add'
            ? 'Added discovered risk to Risk Register.'
            : (dAction === 'stage'
                ? 'Staged risk for next draft (Submitted snapshot unchanged).'
                : (dAction === 'restore' ? 'Restored suggested risk.' : 'Dismissed suggested risk.'))
        );
        refreshData();
        render();
        if (typeof document !== 'undefined') {
          var card = findDiscCardElement(dId);
          var cardBtn = card ? card.querySelector('button:not([disabled]), summary') : document.getElementById('overview-discovery-heading');
          if (cardBtn && typeof cardBtn.focus === 'function') cardBtn.focus();
        }
      } catch (err) {
        showToast(err.message);
      }
    }

    function finishDeterministicPipeline(pid, mode) {
      var targetPid = Number(pid);
      var discRes;
      if (mode === 'full') {
        api('/projects/' + targetPid + '/assessment/simulate', { method: 'POST' });
      } else {
        api('/projects/' + targetPid + '/contextual-review/run', { method: 'POST' });
      }
      discRes = api('/projects/' + targetPid + '/ai-review/discover', { method: 'POST' });
      st.assessingProjectId = null;
      st.projectId = targetPid;
      st.view = 'project';
      st.tab = 'overview';
      refreshData();
      render();
      var riskLen = (st.bundle && st.bundle.counts && st.bundle.counts.active) || 0;
      var gapLen = (discRes && discRes.ai_discovery && discRes.ai_discovery.items)
        ? discRes.ai_discovery.items.filter(function (i) { return i.status === 'Suggested' || i.status === 'Staged'; }).length
        : 0;
      showToast(
        mode === 'full'
          ? ('Simulation complete: populated ' + riskLen + ' risk(s) and surfaced ' + gapLen + ' missing-risk suggestion(s) inline.')
          : ('Simulated AI Risk Review updated (' + gapLen + ' open gap suggestion(s) shown inline).')
      );
      if (typeof document !== 'undefined') {
        var targetEl = mode === 'discover'
          ? (document.getElementById('overview-discovery-panel') || document.getElementById('app'))
          : document.getElementById('app');
        if (targetEl && typeof targetEl.scrollIntoView === 'function') {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }

    function executeDeterministicPipeline(pid, mode) {
      var targetPid = Number(pid || st.projectId);
      var runMode = mode === 'discover' ? 'discover' : 'full';
      if (typeof document === 'undefined' || typeof setTimeout !== 'function') {
        finishDeterministicPipeline(targetPid, runMode);
        return;
      }
      st.assessToken += 1;
      var tok = st.assessToken;
      st.projectId = targetPid;
      st.view = 'project';
      st.tab = 'overview';
      st.assessMode = runMode;
      st.assessingProjectId = targetPid;
      st.assessStepIdx = 0;
      if (runMode === 'full') {
        api('/projects/' + targetPid + '/assessment/start', { method: 'POST' });
      }
      refreshData();
      render();
      var totalSteps = runMode === 'discover' ? 3 : 4;
      function advanceStep() {
        if (st.assessToken !== tok || st.assessingProjectId !== targetPid) return;
        st.assessStepIdx += 1;
        if (st.assessStepIdx < totalSteps) {
          render();
          setTimeout(advanceStep, 70);
          return;
        }
        finishDeterministicPipeline(targetPid, runMode);
      }
      setTimeout(advanceStep, 70);
    }

    function cloneFreshDraftForProject(srcPid) {
      var created = api('/projects/' + Number(srcPid) + '/clone-draft', { method: 'POST' });
      openProject(created.project.id, 'overview');
      showToast('Created clean Not Assessed draft (historical snapshot preserved untouched).');
    }

    function runAiDiscoveryForCurrentProject() {
      executeDeterministicPipeline(st.projectId, 'discover');
    }

    function runSimulationForProject(pid) {
      executeDeterministicPipeline(pid, 'full');
    }

    function handleAppClick(ev) {
      var target = ev.target;
      if (!target) return;

      var startPresetBtn = target.closest('[data-start-preset]');
      if (startPresetBtn) { openRegisterIdea(startPresetBtn.getAttribute('data-start-preset')); return; }

      var pickPresetBtn = target.closest('[data-pick-preset]');
      if (pickPresetBtn) { openRegisterIdea(pickPresetBtn.getAttribute('data-pick-preset')); return; }

      var profileBtn = target.closest('[data-open-profile]');
      if (profileBtn) { openProfile(profileBtn.getAttribute('data-open-profile')); return; }

      var simProfileBtn = target.closest('[data-sim-profile]');
      if (simProfileBtn) { runSimulationForProject(simProfileBtn.getAttribute('data-sim-profile')); return; }

      var cloneBtn = target.closest('[data-clone-draft]');
      if (cloneBtn) {
        cloneFreshDraftForProject(cloneBtn.getAttribute('data-clone-draft'));
        return;
      }

      var openBtn = target.closest('[data-open-project]');
      if (openBtn) {
        openProject(openBtn.getAttribute('data-open-project'), openBtn.getAttribute('data-tab') || 'overview');
        return;
      }

      var tabBtn = target.closest('[data-tab-id]');
      if (tabBtn) { st.tab = tabBtn.getAttribute('data-tab-id'); render(); return; }

      var assignBtn = target.closest('[data-assign-owner]');
      if (assignBtn) { openAssignOwnerModal(assignBtn.getAttribute('data-assign-owner'), assignBtn); return; }

      var ctrlBtn = target.closest('[data-update-control]');
      if (ctrlBtn) { openControlStatusModal(ctrlBtn.getAttribute('data-update-control'), ctrlBtn); return; }

      var fuBtn = target.closest('[data-record-followup]');
      if (fuBtn) { openFollowUpModal(fuBtn.getAttribute('data-record-followup'), fuBtn); return; }

      var propActionBtn = target.closest('[data-prop-action]');
      if (propActionBtn) {
        try {
          var pId = propActionBtn.getAttribute('data-prop-id');
          var act = propActionBtn.getAttribute('data-prop-action');
          api('/projects/' + st.projectId + '/contextual-review/proposals/' + encodeURIComponent(pId) + '/' + act, { method: 'POST' });
          refreshData();
          render();
          showToast('Updated recommendation ' + pId + ' (' + act + ')');
        } catch (err) {
          showToast(err.message);
        }
        return;
      }

      var propEditBtn = target.closest('[data-prop-edit]');
      if (propEditBtn) { openProposalModal(propEditBtn.getAttribute('data-prop-edit'), propEditBtn); return; }

      var riskActionBtn = target.closest('[data-risk-action]');
      if (riskActionBtn) {
        try {
          var rId = riskActionBtn.getAttribute('data-risk-id');
          var rAct = riskActionBtn.getAttribute('data-risk-action');
          if (rAct === 'move-up' || rAct === 'move-down') {
            api('/projects/' + st.projectId + '/risks/' + rId + '/move', {
              method: 'POST',
              body: { direction: rAct === 'move-up' ? 'up' : 'down' },
            });
          } else {
            api('/projects/' + st.projectId + '/risks/' + rId + '/' + rAct, { method: 'POST' });
          }
          refreshData();
          render();
        } catch (err) {
          showToast(err.message);
        }
        return;
      }

      var cmBtn = target.closest('[data-open-comments]');
      if (cmBtn) { openCommentsModal(cmBtn.getAttribute('data-open-comments'), cmBtn); return; }

      var delDocBtn = target.closest('[data-del-doc]');
      if (delDocBtn) {
        api('/projects/' + st.projectId + '/documents/' + delDocBtn.getAttribute('data-del-doc') + '/delete', { method: 'POST' });
        refreshData();
        render();
        showToast('Removed supporting brief');
        return;
      }

      var discBtn = target.closest('[data-disc-action]');
      if (discBtn) {
        applyInlineDiscoveryAction(
          discBtn.getAttribute('data-disc-action'),
          discBtn.getAttribute('data-disc-id'),
          discBtn
        );
        return;
      }

      var discTrigger = target.closest('[data-run-ai-discovery]');
      if (discTrigger) {
        runAiDiscoveryForCurrentProject();
        return;
      }

      var idActions = {
        'hero-register-btn': function () { openRegisterIdea('custom'); },
        'back-dashboard-btn': function () { openDashboard(); },
        'cancel-register-btn': function () { openDashboard(); },
        'view-profile-btn': function () { openProfile(st.projectId); },
        'run-risk-simulation-btn': function () { runSimulationForProject(st.projectId); },
        'profile-run-sim-btn': function () { runSimulationForProject(st.projectId); },
        'profile-discover-btn': function () { executeDeterministicPipeline(st.projectId, 'discover'); },
        'run-sim-ai-btn': function () { runAiDiscoveryForCurrentProject(); },
        'mark-reviewed-btn': function () {
          api('/projects/' + st.projectId + '/assessment/mark-reviewed', { method: 'POST' });
          refreshData();
          render();
          showToast('Marked assessment Reviewed.');
        },
        'refresh-actions-btn': function () {
          api('/projects/' + st.projectId + '/follow-ups/run', { method: 'POST' });
          refreshData();
          render();
          showToast('Action tracker refreshed.');
        },
        'check-brief-btn': function () {
          api('/projects/' + st.projectId + '/document-checks/run', { method: 'POST' });
          api('/projects/' + st.projectId + '/contextual-review/run', { method: 'POST' });
          refreshData();
          render();
          showToast('Brief coverage checks updated.');
        },
        'export-ai-html-btn': function () { downloadAIReport('html'); },
        'export-ai-md-btn': function () { downloadAIReport('md'); },
        'print-view-btn': function () { if (typeof root.print === 'function') root.print(); },
        'mode-compact-btn': function () { st.mode = 'compact'; render(); },
        'mode-full-btn': function () { st.mode = 'full'; render(); },
        'toggle-focus-btn': function () { st.focusMode = !st.focusMode; render(); },
        'exit-focus-btn': function () { st.focusMode = false; render(); },
        'export-csv-btn': function () { downloadScorecardCsv(); },
        'clear-filters-btn': function () {
          st.search = ''; st.filterCategory = ''; st.filterRating = ''; st.filterImplemented = ''; render();
        },
        'add-risk-row-btn': function () {
          api('/projects/' + st.projectId + '/risks', { method: 'POST', body: { risk_title: 'New Operational Risk (Demo)' } });
          refreshData();
          render();
          showToast('Added risk row');
        },
        'submit-demo-btn': function () {
          try {
            api('/projects/' + st.projectId + '/submit', { method: 'POST' });
            refreshData();
            render();
            showToast('Submitted immutable demo snapshot.');
          } catch (err) {
            showToast(err.message);
          }
        },
        'withdraw-btn': function () {
          api('/projects/' + st.projectId + '/withdraw', { method: 'POST' });
          refreshData();
          render();
          showToast('Withdrew snapshot back to Draft.');
        },
        'new-revision-btn': function () {
          api('/projects/' + st.projectId + '/new-revision', { method: 'POST' });
          refreshData();
          render();
          showToast('Started new draft revision.');
        },
      };

      if (target.id && Object.prototype.hasOwnProperty.call(idActions, target.id)) {
        idActions[target.id]();
      }
    }

    function handleAppChange(ev) {
      var target = ev.target;
      if (!target) return;

      var editRiskId = target.getAttribute('data-edit-risk');
      if (editRiskId) {
        var field = target.getAttribute('data-field');
        var rev = Number(target.getAttribute('data-rev'));
        var body = { revision: rev };
        body[field] = target.value;
        try {
          api('/projects/' + st.projectId + '/risks/' + editRiskId, { method: 'PUT', body: body });
          refreshData();
          render();
          showToast('Saved register edit.');
        } catch (err) {
          showToast(err.message);
        }
        return;
      }

      if (target.id === 'dashboard-search') {
        st.dashboardSearch = target.value;
        render();
        var el = document.getElementById('dashboard-search');
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
        return;
      }
      if (target.id === 'scorecard-search') { st.search = target.value; render(); }
      else if (target.id === 'filter-category') { st.filterCategory = target.value; render(); }
      else if (target.id === 'filter-rating') { st.filterRating = target.value; render(); }
      else if (target.id === 'filter-implemented') { st.filterImplemented = target.value; render(); }
      else if (target.id === 'toggle-archived') { st.showArchived = Boolean(target.checked); render(); }
      else if (target.id === 'freeze-select') {
        st.freeze = target.value;
        try { if (root.localStorage) root.localStorage.setItem(DemoData.FREEZE_STORAGE_KEY, st.freeze); } catch (_e) {}
        render();
      }
    }

    function handleAppSubmit(ev) {
      var form = ev.target;
      if (!form) return;
      try {
        if (form.id === 'register-idea-form') {
          ev.preventDefault();
          var created = api('/projects', {
            method: 'POST',
            body: {
              scenario_key: document.getElementById('ri-scenario-key').value,
              name: document.getElementById('ri-name').value,
              kind: document.getElementById('ri-kind').value,
              geography: document.getElementById('ri-geo').value,
              business_unit: document.getElementById('ri-bu').value,
              owner: document.getElementById('ri-owner').value,
              target_launch: document.getElementById('ri-launch').value,
              summary: document.getElementById('ri-summary').value,
              brief_excerpt: document.getElementById('ri-brief').value,
            },
          });
          openProfile(created.project.id);
          showToast('Business Profile created cleanly.');
        } else if (form.id === 'add-doc-form') {
          ev.preventDefault();
          var titleEl = document.getElementById('doc-title-input');
          var typeEl = document.getElementById('doc-type-input');
          var bodyEl = document.getElementById('doc-body-input');
          api('/projects/' + st.projectId + '/documents', {
            method: 'POST',
            body: {
              title: titleEl ? titleEl.value : '',
              doc_type: typeEl ? typeEl.value : 'Brief',
              excerpt: bodyEl ? bodyEl.value : '',
            },
          });
          refreshData();
          render();
          showToast('Attached supporting brief.');
        }
      } catch (err) {
        showToast(err.message);
      }
    }

    function handleModalClick(ev) {
      var target = ev.target;
      if (!target) return;
      if (target.id === 'modal-layer') { closeModal(false); return; }
      var welcomeBtn = target.closest('[data-welcome-mode]');
      if (welcomeBtn) {
        var mode = welcomeBtn.getAttribute('data-welcome-mode');
        closeModal(true);
        if (mode === 'guided') {
          startGuidedTour(0);
        } else if (mode === 'register') {
          openRegisterIdea('custom');
          var nameInput = typeof document !== 'undefined' ? document.getElementById('ri-name') : null;
          if (nameInput && typeof nameInput.focus === 'function') nameInput.focus();
        } else {
          openDashboard();
          showToast('Exploring freely. Reopen anytime via Guide / Start Tour.');
        }
        return;
      }
      if (target.id === 'cancel-withdraw-add-btn') {
        closeModal(false);
        return;
      }
      var confirmWithdrawBtn = target.closest('[data-confirm-withdraw-add]');
      if (confirmWithdrawBtn) {
        var wdId = confirmWithdrawBtn.getAttribute('data-confirm-withdraw-add');
        try {
          api('/projects/' + st.projectId + '/ai-review/items/' + encodeURIComponent(wdId) + '/add', {
            method: 'POST',
            body: { confirm_withdraw: true },
          });
          closeModal(true);
          refreshData();
          render();
          showToast('Snapshot withdrawn to Draft and discovered risk added.');
          var acceptedCard = findDiscCardElement(wdId);
          var acceptedFocus = acceptedCard
            ? acceptedCard.querySelector('summary')
            : (typeof document !== 'undefined' ? document.getElementById('overview-discovery-heading') : null);
          if (acceptedFocus && typeof acceptedFocus.focus === 'function') acceptedFocus.focus();
        } catch (err) {
          showToast(err.message);
        }
        return;
      }
      var resBtn = target.closest('[data-resolve-comment]');
      if (resBtn) {
        api('/projects/' + st.projectId + '/comments/' + resBtn.getAttribute('data-resolve-comment') + '/resolve', { method: 'POST' });
        refreshData();
        closeModal();
        render();
        showToast('Marked remark resolved.');
      }
    }

    function handleModalSubmit(ev) {
      var form = ev.target;
      if (!form) return;
      try {
        if (form.id === 'assign-owner-form') {
          ev.preventDefault();
          var rId = form.getAttribute('data-risk-id');
          var rev = Number(form.getAttribute('data-rev'));
          api('/projects/' + st.projectId + '/risks/' + rId, {
            method: 'PUT',
            body: {
              revision: rev,
              risk_owner: document.getElementById('ao-owner').value,
              target_date: document.getElementById('ao-date').value,
              action_plan: document.getElementById('ao-plan').value,
            },
          });
          api('/projects/' + st.projectId + '/contextual-review/run', { method: 'POST' });
          refreshData();
          closeModal();
          render();
          showToast('Saved Owner & Action Plan.');
        } else if (form.id === 'control-status-form') {
          ev.preventDefault();
          var cId = form.getAttribute('data-risk-id');
          var cRev = Number(form.getAttribute('data-rev'));
          api('/projects/' + st.projectId + '/risks/' + cId, {
            method: 'PUT',
            body: {
              revision: cRev,
              implemented: document.getElementById('cs-impl').value,
              preventive_how: document.getElementById('cs-prev').value,
            },
          });
          api('/projects/' + st.projectId + '/contextual-review/run', { method: 'POST' });
          refreshData();
          closeModal();
          render();
          showToast('Updated control implementation status.');
        } else if (form.id === 'followup-form') {
          ev.preventDefault();
          var qId = form.getAttribute('data-q-id');
          api('/projects/' + st.projectId + '/follow-ups/' + encodeURIComponent(qId) + '/respond', {
            method: 'POST',
            body: { response: document.getElementById('fu-note').value },
          });
          refreshData();
          closeModal();
          render();
          showToast('Recorded control update.');
        } else if (form.id === 'proposal-edit-form') {
          ev.preventDefault();
          var propId = form.getAttribute('data-prop-id');
          var fields = {};
          var inputs = form.querySelectorAll('textarea[name]');
          for (var i = 0; i < inputs.length; i += 1) {
            fields[inputs[i].getAttribute('name')] = inputs[i].value;
          }
          api('/projects/' + st.projectId + '/contextual-review/proposals/' + encodeURIComponent(propId) + '/accept', {
            method: 'POST',
            body: { fields: fields },
          });
          refreshData();
          closeModal();
          render();
          showToast('Applied edited update.');
        } else if (form.id === 'add-comment-form') {
          ev.preventDefault();
          var bodyEl = document.getElementById('new-comment-body');
          var riskId = form.getAttribute('data-risk-id');
          api('/projects/' + st.projectId + '/comments', {
            method: 'POST',
            body: { risk_id: riskId ? Number(riskId) : null, body: bodyEl ? bodyEl.value : '' },
          });
          refreshData();
          closeModal();
          render();
          showToast('Saved reviewer remark.');
        }
      } catch (err) {
        showToast(err.message);
      }
    }

    function setTourVisible(visible) {
      st.tourVisible = Boolean(visible);
      try {
        if (root.localStorage) {
          root.localStorage.setItem(DemoData.TOUR_STORAGE_KEY, st.tourVisible ? 'shown' : 'hidden');
        }
      } catch (_e) {}
      updateTourBanner();
    }

    function resetDemo() {
      st.assessingProjectId = null;
      st.assessToken += 1;
      router.reset();
      st.freeze = 'none';
      st.mode = 'compact';
      st.focusMode = false;
      st.tourVisible = true;
      st.tourActive = false;
      st.tourStep = 0;
      st.welcomeOpen = false;
      st.welcomeDismissed = false;
      st.guidedProjectId = null;
      st.search = '';
      st.filterCategory = '';
      st.filterRating = '';
      st.filterImplemented = '';
      st.showArchived = false;
      try {
        if (root.localStorage) {
          root.localStorage.removeItem(DemoData.FREEZE_STORAGE_KEY);
          root.localStorage.removeItem(DemoData.TOUR_STORAGE_KEY);
          root.localStorage.removeItem(DemoData.WELCOME_STORAGE_KEY);
        }
      } catch (_e) {}
      stopGuidedTour(false);
      openDashboard();
      openWelcomeModal();
      showToast('Demo state reset to initial launch & profiles.');
    }

    function render() {
      if (typeof document === 'undefined') return;
      renderBreadcrumb();
      updateTourBanner();
      var appEl = document.getElementById('app');
      if (!appEl) return;
      if (st.view === 'dashboard') appEl.innerHTML = renderDashboardView();
      else if (st.view === 'register') appEl.innerHTML = renderRegisterIdeaView();
      else if (st.view === 'profile') appEl.innerHTML = renderProfileView();
      else appEl.innerHTML = renderProjectView();
      if (st.tourActive) renderTourPopover();
    }

    function bindDom() {
      if (typeof document === 'undefined') return;
      var homeBtn = document.getElementById('home-link');
      var resetBtn = document.getElementById('reset-demo-btn');
      var tourToggleBtn = document.getElementById('tour-toggle-btn');
      var tourSkipBtn = document.getElementById('tour-skip-btn');
      var tourActionBtn = document.getElementById('tour-action-btn');
      var popBack = document.getElementById('tour-popover-back');
      var popNext = document.getElementById('tour-popover-next');
      var popSkip = document.getElementById('tour-popover-skip');
      var popSkipBtn = document.getElementById('tour-popover-skip-btn');
      var crumb = document.getElementById('crumb');
      var appEl = document.getElementById('app');
      var modalLayer = document.getElementById('modal-layer');
      var modalClose = document.getElementById('modal-close');

      if (homeBtn) homeBtn.addEventListener('click', openDashboard);
      if (resetBtn) resetBtn.addEventListener('click', resetDemo);
      if (tourToggleBtn) {
        tourToggleBtn.addEventListener('click', function () {
          if (st.tourActive) { stopGuidedTour(true); return; }
          openWelcomeModal(tourToggleBtn);
        });
      }
      if (tourSkipBtn) tourSkipBtn.addEventListener('click', function () { setTourVisible(false); });
      if (popBack) popBack.addEventListener('click', function () { stepGuidedTour(-1); });
      if (popNext) popNext.addEventListener('click', function () { stepGuidedTour(1); });
      if (popSkip) popSkip.addEventListener('click', function () { stopGuidedTour(true); });
      if (popSkipBtn) popSkipBtn.addEventListener('click', function () { stopGuidedTour(true); });
      if (tourActionBtn) {
        tourActionBtn.addEventListener('click', function () {
          var go = tourActionBtn.getAttribute('data-tour-go');
          if (go === 'register') openRegisterIdea('merch-drop');
          else if (go === 'run-simulation') runSimulationForProject(st.projectId);
          else if (go === 'open-assessment') openProject(st.projectId, 'overview');
          else openDashboard();
        });
      }
      if (crumb) {
        crumb.addEventListener('click', function (ev) {
          if (ev.target.closest('[data-nav="dashboard"]')) openDashboard();
          else if (ev.target.closest('[data-nav="profile"]')) openProfile(st.projectId);
        });
      }
      if (appEl) {
        appEl.addEventListener('click', handleAppClick);
        appEl.addEventListener('change', handleAppChange);
        appEl.addEventListener('submit', handleAppSubmit);
      }
      if (modalLayer) {
        modalLayer.addEventListener('click', handleModalClick);
        modalLayer.addEventListener('submit', handleModalSubmit);
      }
      if (modalClose) modalClose.addEventListener('click', function () { closeModal(false); });
      document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') {
          var layer = document.getElementById('modal-layer');
          if (layer && !layer.classList.contains('hidden')) {
            closeModal(false);
            return;
          }
          if (st.tourActive) {
            stopGuidedTour(true);
            return;
          }
          if (st.focusMode) {
            st.focusMode = false;
            render();
          }
        }
      });
      if (typeof window !== 'undefined') {
        window.addEventListener('resize', function () {
          if (st.tourActive) renderTourPopover();
        });
      }
    }

    function init() {
      bindDom();
      openDashboard();
      if (!st.welcomeDismissed) {
        openWelcomeModal();
      }
    }

    return {
      state: st,
      api: api,
      init: init,
      render: render,
      openDashboard: openDashboard,
      openRegisterIdea: openRegisterIdea,
      openProfile: openProfile,
      openProject: openProject,
      openWelcomeModal: openWelcomeModal,
      startGuidedTour: startGuidedTour,
      stopGuidedTour: stopGuidedTour,
      setTourVisible: setTourVisible,
      resetDemo: resetDemo,
      downloadAIReport: downloadAIReport,
      downloadScorecardCsv: downloadScorecardCsv,
      escapeHtml: escapeHtml,
      csvCell: csvCell,
    };
  }

  if (typeof document !== 'undefined') {
    var ctrl = createController();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', ctrl.init);
    } else {
      ctrl.init();
    }
  }

  return {
    createController: createController,
    escapeHtml: escapeHtml,
    csvCell: csvCell,
    ratingClass: ratingClass,
    contextualStatusMeta: contextualStatusMeta,
    exportScorecardCsvText: exportScorecardCsvText,
  };
});
