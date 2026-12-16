(function (root, factory) {
  var dataLib = typeof module === 'object' && module.exports ? require('./demo_data.js') : root.AriesDemoData;
  var mod = factory(dataLib);
  if (typeof module === 'object' && module.exports) {
    module.exports = mod;
  }
  root.AriesDemoApi = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DemoData) {
  'use strict';

  function clone(val) {
    return JSON.parse(JSON.stringify(val));
  }

  function nowIso() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function csvCell(value) {
    var str = String(value == null ? '' : value);
    if (/^[\s\u0000-\u001f]*[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    return '"' + str.replace(/"/g, '""') + '"';
  }

  function computeRating(likelihood, impact) {
    var row = DemoData.MATRIX[likelihood];
    if (!row) return '';
    return row[impact] || '';
  }

  function getMemoryStorage() {
    var store = {};
    return {
      getItem: function (k) {
        return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null;
      },
      setItem: function (k, v) {
        store[k] = String(v);
      },
      removeItem: function (k) {
        delete store[k];
      },
    };
  }

  function resolveStorage(customStorage) {
    if (customStorage) return customStorage;
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        return globalThis.localStorage;
      }
    } catch (_e) {
      // Fall back to in-memory storage when localStorage is blocked.
    }
    return getMemoryStorage();
  }

  function isPlaceholderText(text) {
    var s = String(text || '').trim().toLowerCase();
    if (!s) return true;
    return /\b(tbc|tbd|todo|wait and see|placeholder|n\/a)\b/.test(s);
  }

  function formatRiskCode(no) {
    if (no == null || no === '') return 'Register Gap';
    var n = Number(no);
    return 'R-' + (n < 10 ? '0' + n : String(n));
  }

  function urgencyRank(urgency) {
    if (urgency === 'Urgent') return 0;
    if (urgency === 'Follow-up' || urgency === 'Medium') return 1;
    return 2;
  }

  function isSupportedScenario(scenarioKey) {
    return scenarioKey === 'northstar-gold' ||
      scenarioKey === 'harborline-wallet' ||
      scenarioKey === 'merch-drop' ||
      scenarioKey === 'cross-border-box';
  }

  function checkDraftReadiness(risks, comments) {
    var issues = [];
    var activeRisks = (risks || []).filter(function (r) { return !r.is_archived; });
    if (!activeRisks.length) {
      issues.push({ severity: 'Error', risk_id: null, risk_no: null, message: 'At least one active risk entry is required before submission.' });
    }
    activeRisks.forEach(function (r) {
      if (!String(r.risk_title || '').trim()) {
        issues.push({ severity: 'Error', risk_id: r.id, risk_no: r.no, message: 'Row ' + r.no + ': Risk Title is required.' });
      }
      if (!r.likelihood || !r.impact) {
        issues.push({ severity: 'Error', risk_id: r.id, risk_no: r.no, message: 'Row ' + r.no + ': Likelihood and Impact must be scored.' });
      }
      if (isPlaceholderText(r.preventive_how)) {
        issues.push({ severity: 'Warning', risk_id: r.id, risk_no: r.no, message: 'Row ' + r.no + ': Preventive control uses placeholder wording ("' + String(r.preventive_how || '').trim() + '").' });
      }
      if (r.inherent_rating === 'High' || r.inherent_rating === 'Extreme') {
        if (!String(r.action_plan || '').trim() || !String(r.risk_owner || '').trim() || !String(r.target_date || '').trim()) {
          issues.push({
            severity: 'Error',
            risk_id: r.id,
            risk_no: r.no,
            message: 'Row ' + r.no + ' (' + r.inherent_rating + '): Action Plan, Risk Owner, and Target Date are required.',
          });
        }
      }
    });
    var openComments = (comments || []).filter(function (c) { return c.status !== 'Resolved'; });
    if (openComments.length > 0) {
      issues.push({
        severity: 'Warning',
        risk_id: openComments[0].risk_id || null,
        risk_no: null,
        message: openComments.length + ' open reviewer comment(s) remain unresolved.',
      });
    }
    return issues;
  }

  function analyzeRiskSignals(risks) {
    var signals = [];
    (risks || []).forEach(function (r) {
      if (r.is_archived) return;
      var code = formatRiskCode(r.no);
      var rating = r.inherent_rating || 'Unrated';
      var highOrExtreme = rating === 'High' || rating === 'Extreme';
      var owner = String(r.risk_owner || '').trim();
      var due = String(r.target_date || '').trim();
      var ctrlStatus = String(r.implemented || 'Not started').trim();

      if ((highOrExtreme || rating === 'Moderate') && (!owner || !String(r.action_plan || '').trim() || !due)) {
        if (highOrExtreme || (!owner && !due)) {
          signals.push({
            kind: 'clarification',
            severity: highOrExtreme ? 'High' : 'Medium',
            urgency: highOrExtreme ? 'Urgent' : 'Follow-up',
            risk_no: r.no,
            risk_id: r.id,
            risk_code: code,
            risk_title: r.risk_title || 'Untitled Risk',
            risk_rating: rating,
            what_happens: r.risk_description || '',
            why_matters: r.impact_scenario || '',
            likelihood: r.likelihood || '',
            impact: r.impact || '',
            owner: owner,
            due_date: due,
            control_status: ctrlStatus,
            title: 'No owner or target deadline assigned',
            detail: code + ' is rated ' + rating + ' risk (' + (r.likelihood || '?') + ' × ' + (r.impact || '?') + '), yet no owner, action plan, or target deadline is filled in.',
            next_step: 'Assign an accountable owner, concrete action step, and target date.',
            proposal_id: null,
            question: 'Who is responsible for "' + (r.risk_title || code) + '", and what is the completion deadline?',
            evidence_hint: 'Enter an owner name, action step, and target completion date.',
          });
        }
      }

      if (isPlaceholderText(r.preventive_how)) {
        signals.push({
          kind: 'revision',
          severity: highOrExtreme ? 'High' : 'Medium',
          urgency: highOrExtreme ? 'Urgent' : 'Follow-up',
          risk_no: r.no,
          risk_id: r.id,
          risk_code: code,
          risk_title: r.risk_title || 'Untitled Risk',
          risk_rating: rating,
          what_happens: r.risk_description || '',
          why_matters: r.impact_scenario || '',
          likelihood: r.likelihood || '',
          impact: r.impact || '',
          owner: owner,
          due_date: due,
          control_status: ctrlStatus,
          title: 'Safety plan still uses placeholder text ("TBC")',
          detail: 'Preventive step currently says "' + (r.preventive_how || '(empty)') + '" with status ' + ctrlStatus + ' instead of a concrete pre-launch check.',
          next_step: r.risk_title === 'Collector Packaging Fails Final Print & Quality Check'
            ? 'Apply the suggested advance box sample & 500-spare-box safety check.'
            : 'Replace placeholder text with a specific safety check and timeline.',
          proposal_id: r.risk_title === 'Collector Packaging Fails Final Print & Quality Check' ? 'P-101' : null,
          question: 'Replace placeholder note ("TBC") on "' + (r.risk_title || code) + '" with a concrete check.',
          evidence_hint: 'Describe the exact check or backup safeguard.',
        });
      } else if (ctrlStatus === 'Not started' || ctrlStatus === 'No') {
        signals.push({
          kind: 'revision',
          severity: 'Medium',
          urgency: 'Follow-up',
          risk_no: r.no,
          risk_id: r.id,
          risk_code: code,
          risk_title: r.risk_title || 'Untitled Risk',
          risk_rating: rating,
          what_happens: r.risk_description || '',
          why_matters: r.impact_scenario || '',
          likelihood: r.likelihood || '',
          impact: r.impact || '',
          owner: owner,
          due_date: due,
          control_status: ctrlStatus,
          title: 'Planned safety check not started yet',
          detail: 'Planned check "' + (r.preventive_how || '(none)') + '" is still marked "' + ctrlStatus + '".',
          next_step: 'Update implementation status once this safeguard is put in place.',
          proposal_id: null,
          question: 'Confirm rollout timeline for safety check on "' + (r.risk_title || code) + '".',
          evidence_hint: 'Confirm launch-week completion date or interim backup.',
        });
      }
    });
    return signals;
  }

  function buildControlFollowUps(risks) {
    return analyzeRiskSignals(risks).map(function (sig, idx) {
      return {
        id: 'ACT-' + (idx + 1),
        risk_id: sig.risk_id,
        risk_no: sig.risk_no,
        risk_title: sig.risk_title,
        title: sig.title,
        urgency: sig.urgency,
        severity: sig.severity,
        status: 'Open',
        question: sig.question,
        evidence_hint: sig.evidence_hint,
        response_text: '',
        responded_at: null,
      };
    });
  }

  function checkDocumentConsistency(docs, risks) {
    var checks = [];
    var activeRisks = (risks || []).filter(function (r) { return !r.is_archived; });
    var allRiskText = activeRisks.map(function (r) {
      return [r.risk_title, r.risk_description, r.preventive_how, r.action_plan, r.status_notes].join(' ').toLowerCase();
    }).join('\n');

    if (!docs || !docs.length) {
      checks.push({
        id: 'DOC-0',
        status: 'Info',
        title: 'No supporting brief attached yet',
        detail: 'Showing deterministic starter governance baseline checks. Attach a brief or choose a sample preset for tailored brief coverage.',
        risk_code: 'Documents',
        risk_title: 'Supporting Documentation',
        next_step: '',
        proposal_id: null,
      });
      return checks;
    }

    var docText = docs.map(function (d) { return [d.title, d.excerpt].join(' '); }).join(' ').toLowerCase();
    if (docText.indexOf('customs') !== -1 || docText.indexOf('cross-border') !== -1) {
      var hasCustoms = allRiskText.indexOf('customs') !== -1 || allRiskText.indexOf('duty') !== -1;
      checks.push({
        id: 'DOC-CUSTOMS',
        status: hasCustoms ? 'Documented' : 'Gap',
        title: hasCustoms ? 'International customs tax rule covered' : 'Customs duty requirement missing from Risk List',
        detail: hasCustoms
          ? 'Risk List covers import duty calculation and international border delays described in the Launch Brief.'
          : 'The Launch Brief specifies international shipping requiring a customs duty calculator, which is not yet tracked in your Risk List.',
        what_happens: 'Overseas parcels arrive with unpaid import taxes or unclear forms and stall at country borders.',
        why_matters: 'Customers get hit with unexpected fees or weeks-long delays and demand refunds.',
        risk_code: hasCustoms ? 'Brief Alignment' : 'Register Gap',
        risk_title: 'International Customs Delays & Surprise Import Taxes',
        next_step: hasCustoms ? '' : 'Add international customs hold & import-tax risk to the Risk List.',
        proposal_id: hasCustoms ? null : 'P-102',
      });
    }
    if (docText.indexOf('reserve') !== -1 || docText.indexOf('price cap') !== -1) {
      var hasReserve = allRiskText.indexOf('reserve') !== -1 || allRiskText.indexOf('price-cap') !== -1 || allRiskText.indexOf('cap') !== -1;
      checks.push({
        id: 'DOC-CONTROLS',
        status: hasReserve ? 'Documented' : 'Gap',
        title: hasReserve ? 'Price-cap and 3% reserve stock commitments covered' : 'Reserve stock or supplier price-cap note missing',
        detail: hasReserve
          ? 'Risk entries explicitly trace the first-batch supplier price cap and 3% reserve stock promised in the Launch Brief.'
          : 'Current risk entries omit the price-cap or 3% reserve stock commitments stated in the Launch Brief.',
        risk_code: hasReserve ? 'R-01 / R-03' : 'Register Gap',
        risk_title: 'Supplier Price Cap & 3% Reserve Stock Tracked',
        what_happens: hasReserve ? '' : 'Emergency stock buffers and first-batch supplier price limits are left untracked before sales open.',
        why_matters: hasReserve ? '' : 'Sudden material price hikes or lost parcels could exhaust stock and trigger customer refunds.',
        next_step: hasReserve ? '' : 'Record reserve stock and supplier price-cap safeguards.',
        proposal_id: null,
      });
    }
    if (!checks.length) {
      checks.push({
        id: 'DOC-GENERAL',
        status: 'Documented',
        title: 'Supporting brief attached (' + activeRisks.length + ' active register row(s))',
        detail: 'Deterministic simulation checked attached brief keywords against current register entries.',
        risk_code: 'Brief Alignment',
        risk_title: 'Document Terms Coverage',
        next_step: '',
        proposal_id: null,
      });
    }
    return checks;
  }

  function groupFindingsByRisk(findings) {
    var groupsMap = {};
    var groupOrder = [];
    var alignments = [];

    (findings || []).forEach(function (f) {
      if (f.kind === 'positive') {
        alignments.push(f);
        return;
      }
      var gKey = f.risk_no != null ? ('risk:' + f.risk_no) : ('gap:' + (f.risk_code || f.id || f.title));
      var issueUrgency = f.urgency || (f.severity === 'High' ? 'Urgent' : 'Follow-up');
      if (!groupsMap[gKey]) {
        groupsMap[gKey] = {
          key: gKey,
          risk_no: f.risk_no != null ? f.risk_no : null,
          risk_id: f.risk_id != null ? f.risk_id : null,
          risk_code: f.risk_code || (f.risk_no != null ? formatRiskCode(f.risk_no) : 'Register Gap'),
          risk_title: f.risk_title || (f.risk_no != null ? ('Risk #' + f.risk_no) : f.title),
          risk_rating: f.risk_rating || (f.risk_no != null ? 'Rated' : 'Unrated'),
          what_happens: f.what_happens || '',
          why_matters: f.why_matters || '',
          likelihood: f.likelihood || '',
          impact: f.impact || '',
          owner: f.owner || '',
          due_date: f.due_date || '',
          control_status: f.control_status || '',
          highest_urgency: issueUrgency,
          issues: [],
          _seenTitles: {},
        };
        groupOrder.push(groupsMap[gKey]);
      }
      var grp = groupsMap[gKey];
      var dedupKey = String(f.title || '').toLowerCase();
      if (!grp._seenTitles[dedupKey]) {
        grp._seenTitles[dedupKey] = true;
        grp.issues.push(Object.assign({}, f, { urgency: issueUrgency }));
      }
      if (urgencyRank(issueUrgency) < urgencyRank(grp.highest_urgency)) {
        grp.highest_urgency = issueUrgency;
      }
    });

    groupOrder.sort(function (a, b) {
      var uDiff = urgencyRank(a.highest_urgency) - urgencyRank(b.highest_urgency);
      if (uDiff !== 0) return uDiff;
      var aNo = a.risk_no == null ? 9999 : a.risk_no;
      var bNo = b.risk_no == null ? 9999 : b.risk_no;
      return aNo - bNo;
    });

    return {
      riskGroups: groupOrder.map(function (g) {
        delete g._seenTitles;
        return g;
      }),
      alignments: alignments,
    };
  }

  var EDITABLE_RISK_FIELDS = [
    'risk_category', 'risk_title', 'risk_description', 'impact_scenario',
    'preventive_how', 'implemented', 'corrective_mitigation',
    'likelihood', 'impact', 'treatment_option', 'action_plan',
    'risk_owner', 'target_date', 'target_likelihood', 'target_impact', 'status_notes',
  ];

  function renderExportHtml(project, review, risks) {
    var stateLabel = !review
      ? 'No readiness summary generated yet'
      : (review.is_current === false
        ? 'Stale — register edited since last check'
        : 'Current against active demo risk register');
    var grouped = groupFindingsByRisk((review && review.findings) || []);
    var cardsHtml = grouped.riskGroups.map(function (grp) {
      var metaLine = (grp.risk_no != null)
        ? ('Owner: ' + escapeHtml(grp.owner || 'Unassigned') + ' · Due: ' + escapeHtml(grp.due_date || 'Not set') +
           (grp.control_status ? (' · Control: ' + escapeHtml(grp.control_status)) : ''))
        : 'Brief commitment gap not yet tracked in register';
      var issueList = grp.issues.map(function (f) {
        var urg = f.urgency || 'Follow-up';
        return '<li class="issue">' +
          '<div class="issue-head"><strong>' + escapeHtml(f.title) + '</strong> ' +
          '<span class="pill prio-' + escapeHtml(urg.toLowerCase()) + '">Urgency: ' + escapeHtml(urg) + '</span></div>' +
          '<details><summary>Why flagged? / Details</summary><p>' + escapeHtml(f.detail) + '</p>' +
          (f.next_step ? '<p><strong>Next step:</strong> ' + escapeHtml(f.next_step) + '</p>' : '') +
          '</details></li>';
      }).join('');
      var plainSummaryHtml = (grp.what_happens ? '<p style="margin:6px 0 3px;font-size:13px"><strong>What could happen?</strong> ' + escapeHtml(grp.what_happens) + '</p>' : '') +
        (grp.why_matters ? '<p style="margin:0 0 6px;font-size:13px"><strong>Why it matters:</strong> ' + escapeHtml(grp.why_matters) + '</p>' : '');
      return '<section class="card">' +
        '<div class="card-head"><div><strong>' + escapeHtml(grp.risk_title) + '</strong> <small>(' + escapeHtml(grp.risk_code) + ')</small>' +
        '<div class="meta">' + metaLine + '</div></div>' +
        '<span class="pill rating">Risk level: ' + escapeHtml(grp.risk_rating) + '</span></div>' +
        plainSummaryHtml +
        '<ul>' + issueList + '</ul></section>';
    }).join('') || '<p>No open risks flagged.</p>';

    var alignHtml = grouped.alignments.length
      ? '<details class="card"><summary><strong>Documented Alignments (' + grouped.alignments.length + ')</strong></summary><ul>' +
        grouped.alignments.map(function (a) {
          return '<li><strong>' + escapeHtml(a.title) + '</strong><details><summary>Details</summary><p>' + escapeHtml(a.detail) + '</p></details></li>';
        }).join('') + '</ul></details>'
      : '';

    var rowsHtml = (risks || []).filter(function (r) { return !r.is_archived; }).map(function (r) {
      return '<tr><td>' + escapeHtml(formatRiskCode(r.no)) + '</td><td>' + escapeHtml(r.risk_category) + '</td><td><strong>' +
        escapeHtml(r.risk_title) + '</strong>' +
        (r.risk_description ? '<div style="margin-top:3px;font-size:11.5px"><strong>What could happen?</strong> ' + escapeHtml(r.risk_description) + '</div>' : '') +
        (r.impact_scenario ? '<div style="margin-top:2px;font-size:11.5px;color:#41566f"><strong>Why it matters:</strong> ' + escapeHtml(r.impact_scenario) + '</div>' : '') +
        '</td><td>' + escapeHtml(r.inherent_rating) + '</td><td>' +
        escapeHtml(r.residual_rating) + '</td><td>' + escapeHtml(r.risk_owner || 'Unassigned') + '</td></tr>';
    }).join('');

    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>' +
      escapeHtml(project.name) + ' — Corporate Risk Report (Demo)</title>\n<style>' +
      'body{font-family:Segoe UI,Arial,sans-serif;max-width:920px;margin:20px auto;padding:0 16px;color:#173762;line-height:1.45}' +
      '.banner{background:#fff8db;border:1.5px solid #d97706;padding:10px 14px;border-radius:8px;margin-bottom:14px;font-size:13px}' +
      '.card{border:1px solid #c5d3e3;border-left:4px solid #173762;border-radius:8px;padding:10px 14px;margin:10px 0;background:#fff}' +
      '.card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid #e4ecf5}' +
      '.meta{font-size:12px;color:#4f617a;margin-top:2px}' +
      '.pill{font-size:11px;font-weight:700;border-radius:12px;padding:2px 8px;border:1px solid #c5d3e3;background:#f4f7fb}' +
      '.prio-urgent{background:#fff0f1;border-color:#ebb8be;color:#992434}.prio-follow-up{background:#fff6dc;border-color:#ebd092;color:#7a4e05}' +
      'ul{margin:8px 0 2px;padding-left:18px}.issue{margin:6px 0}details{margin-top:4px;font-size:12px;color:#41566f}summary{cursor:pointer;font-weight:600}' +
      'table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #d3dce8;padding:7px;text-align:left;font-size:12px}th{background:#eef2f7}' +
      '</style>\n</head>\n<body>\n' +
      '<div class="banner"><strong>SIMULATED AI / DEMO ONLY — FICTIONAL DATA &amp; ILLUSTRATIVE SCORING</strong><br>' +
      'Static portfolio preview. Contains zero live LLM inference, zero proprietary client data, and does not represent approved institutional methodologies.</div>\n' +
      '<h1>' + escapeHtml(project.name) + '</h1>\n' +
      '<p><strong>Report State:</strong> ' + escapeHtml(stateLabel) + '<br>' +
      '<strong>Provenance:</strong> ' + escapeHtml((review && review.engine) || DemoData.DEMO_PROVENANCE) + '</p>\n' +
      '<h2>Executive Summary</h2>\n<p>' + escapeHtml((review && review.summary) || 'No readiness summary generated.') + '</p>\n' +
      '<h2>Priority Risks Requiring Attention</h2>\n' + cardsHtml + '\n' + alignHtml + '\n' +
      '<h2>Active Fictional Risk Register</h2>\n' +
      '<table><thead><tr><th>Risk</th><th>Category</th><th>Risk Title</th><th>Inherent</th><th>Residual</th><th>Owner</th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody></table>\n</body>\n</html>\n';
  }

  function renderExportMarkdown(project, review, risks) {
    var mdState = !review
      ? 'No readiness summary generated yet'
      : (review.is_current === false
        ? 'Stale (register modified since check)'
        : 'Current against demo register');
    var lines = [
      '> **SIMULATED AI / DEMO ONLY — FICTIONAL DEMONSTRATION DATA**',
      '> Static public portfolio preview. Not a live LLM response and not approved institutional methodologies.',
      '',
      '# ' + (project.name || 'ARIES Demo Project'),
      '',
      '- **Provenance:** ' + ((review && review.engine) || DemoData.DEMO_PROVENANCE),
      '- **Report State:** ' + mdState,
      '',
      '## Executive Summary',
      (review && review.summary) || 'No readiness summary generated yet.',
      '',
      '## Priority Risks Requiring Attention',
    ];
    var grouped = groupFindingsByRisk((review && review.findings) || []);
    if (!grouped.riskGroups.length) {
      lines.push('- None');
    } else {
      grouped.riskGroups.forEach(function (grp) {
        lines.push('', '### ' + grp.risk_code + ' — ' + grp.risk_title + ' (Risk level: ' + grp.risk_rating + ')');
        if (grp.what_happens) lines.push('- **What could happen?** ' + grp.what_happens);
        if (grp.why_matters) lines.push('- **Why it matters:** ' + grp.why_matters);
        if (grp.risk_no != null) {
          lines.push('- Owner: ' + (grp.owner || 'Unassigned') + ' | Due: ' + (grp.due_date || 'Not set') + ' | Control: ' + (grp.control_status || 'Unknown'));
        }
        grp.issues.forEach(function (f) {
          lines.push('- **Why ARIES flagged it — ' + f.title + '** (Urgency: ' + (f.urgency || f.severity || 'Info') + ')');
          lines.push('  - Reason: ' + f.detail);
          if (f.next_step) lines.push('  - Suggested action: ' + f.next_step);
        });
      });
    }
    if (grouped.alignments.length) {
      lines.push('', '## Documented Alignments');
      grouped.alignments.forEach(function (a) {
        lines.push('- **' + a.title + '**');
        lines.push('  - Details: ' + a.detail);
      });
    }
    lines.push('', '## Active Risk Register', '');
    (risks || []).filter(function (r) { return !r.is_archived; }).forEach(function (r) {
      lines.push('- ' + formatRiskCode(r.no) + ' [' + (r.risk_category || '') + '] **' + (r.risk_title || '') + '** — Inherent: ' + (r.inherent_rating || '') + ', Residual: ' + (r.residual_rating || '') + ', Owner: ' + (r.risk_owner || 'Unassigned'));
      if (r.risk_description) lines.push('  - **What could happen?** ' + r.risk_description);
      if (r.impact_scenario) lines.push('  - **Why it matters:** ' + r.impact_scenario);
    });
    return lines.join('\n') + '\n';
  }

  function createRouter(options) {
    var opts = options || {};
    var storage = resolveStorage(opts.storage);
    var storageKey = opts.storageKey || DemoData.STORAGE_KEY;

    function isPlainObject(val) {
      return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
    }

    function isValidDb(parsed) {
      if (!isPlainObject(parsed)) return false;
      if (!Array.isArray(parsed.projects)) return false;
      if (!isPlainObject(parsed.assessments) || !isPlainObject(parsed.categories) || !isPlainObject(parsed.risks)) return false;
      if (!isPlainObject(parsed.documents) || !isPlainObject(parsed.contextualReviews)) return false;
      if (!isPlainObject(parsed.history) || !isPlainObject(parsed.submissions)) return false;
      return parsed.projects.every(function (p) {
        return isPlainObject(p) && p.id != null && typeof p.name === 'string' && Array.isArray(parsed.risks[String(p.id)]);
      });
    }

    function cleanBusinessName(name) {
      return String(name || 'Initiative')
        .replace(/\s*(?:—\s*New Assessment Run|\(Draft Session\))+\s*$/i, '')
        .trim() || 'Initiative';
    }

    function migrateDbBusinessGrouping(db) {
      if (!db || !Array.isArray(db.projects)) return false;
      var byId = {};
      db.projects.forEach(function (p) { byId[String(p.id)] = p; });
      var changed = false;

      db.projects.forEach(function (p) {
        if (p.is_historical_example === undefined && (p.id === 1 || p.id === 2)) {
          p.is_historical_example = true;
          changed = true;
        }
        if (!p.business_id) {
          var cursor = p;
          var seen = {};
          while (cursor && cursor.cloned_from_project_id && !seen[String(cursor.id)]) {
            seen[String(cursor.id)] = true;
            var parentProj = byId[String(cursor.cloned_from_project_id)];
            if (!parentProj) break;
            cursor = parentProj;
          }
          var rootId = cursor ? cursor.id : p.id;
          p.business_id = rootId === 1 ? 'biz-northstar-gold' : (rootId === 2 ? 'biz-harborline-wallet' : ('biz-' + rootId));
          changed = true;
        }
        var cleaned = cleanBusinessName(p.name);
        if (cleaned !== p.name) {
          p.name = cleaned;
          changed = true;
        }
        if (!p.assessment_label) {
          var aObj = db.assessments && db.assessments[String(p.id)];
          if (p.is_historical_example) {
            p.assessment_label = (aObj && aObj.status === 'Submitted')
              ? 'Historical Submitted Snapshot'
              : 'Historical Seeded Example (Baseline)';
          } else {
            p.assessment_label = p.cloned_from_project_id ? 'Visitor Assessment Run' : 'Assessment Run #1';
          }
          changed = true;
        }
      });
      return changed;
    }

    function loadDb() {
      var raw = storage.getItem(storageKey);
      if (raw) {
        try {
          var parsed = JSON.parse(raw);
          if (isValidDb(parsed)) {
            if (!isPlainObject(parsed.aiDiscoveries)) parsed.aiDiscoveries = {};
            if (migrateDbBusinessGrouping(parsed)) {
              storage.setItem(storageKey, JSON.stringify(parsed));
            }
            return parsed;
          }
        } catch (_e) {
          // Re-seed if malformed or incompatible schema.
        }
      }
      var seed = DemoData.createSeedDb();
      migrateDbBusinessGrouping(seed);
      storage.setItem(storageKey, JSON.stringify(seed));
      return seed;
    }

    function saveDb(db) {
      storage.setItem(storageKey, JSON.stringify(db));
    }

    function nextId(db) {
      db.nextId = (db.nextId || 3000) + 1;
      return db.nextId;
    }

    function recordHistory(db, pid, action, actor, detail) {
      var key = String(pid);
      if (!db.history[key]) db.history[key] = [];
      db.history[key].unshift({
        id: nextId(db),
        project_id: Number(pid),
        action: action,
        actor: actor || 'Demo User',
        detail: detail || '',
        at: nowIso(),
      });
    }

    function markReviewsStale(db, pid) {
      var key = String(pid);
      if (db.contextualReviews[key]) db.contextualReviews[key].is_current = false;
      if (db.riskBrainReviews[key]) db.riskBrainReviews[key].is_current = false;
      if (db.documentReviews[key]) db.documentReviews[key].is_current = false;
    }

    function renumberRisks(db, pid) {
      var list = db.risks[String(pid)] || [];
      var activeNo = 1;
      list.forEach(function (r) {
        if (!r.is_archived) {
          r.no = activeNo++;
        }
      });
    }

    function getProjectOr404(db, pid) {
      var idNum = Number(pid);
      return db.projects.find(function (p) { return p.id === idNum; }) || null;
    }

    function ensureAssessmentShape(db, proj) {
      var key = String(proj.id);
      var assess = db.assessments[key];
      if (!assess) return null;
      if (!assess.workflow_state) {
        assess.workflow_state = assess.status === 'Not Assessed'
          ? 'not_assessed'
          : (assess.status === 'Submitted' ? 'reviewed' : 'completed');
      }
      if (!assess.assessment_basis) {
        assess.assessment_basis = DemoData.assessmentBasisForScenario(proj.scenario_key);
      }
      if (typeof assess.run_count !== 'number') {
        assess.run_count = assess.workflow_state === 'not_assessed' ? 0 : 1;
      }
      if (!Object.prototype.hasOwnProperty.call(assess, 'assessed_at')) {
        assess.assessed_at = assess.workflow_state === 'not_assessed' ? null : (assess.updated_at || nowIso());
      }
      if (!Object.prototype.hasOwnProperty.call(assess, 'reviewed_at')) {
        assess.reviewed_at = assess.workflow_state === 'reviewed' ? (assess.submitted_at || assess.updated_at || nowIso()) : null;
      }
      return assess;
    }

    function promoteReviewedState(db, pid) {
      var assess = db.assessments[String(pid)];
      if (!assess) return;
      if (assess.workflow_state === 'completed' || assess.workflow_state === 'assessing') {
        assess.workflow_state = 'reviewed';
        assess.reviewed_at = assess.reviewed_at || nowIso();
        assess.updated_at = nowIso();
      }
    }

    function buildBusinessGroups(db) {
      var groupsMap = {};
      var groupsList = [];

      db.projects.forEach(function (p) {
        var bid = p.business_id || ('biz-' + p.id);
        if (!groupsMap[bid]) {
          groupsMap[bid] = {
            business_id: bid,
            runs: [],
          };
          groupsList.push(groupsMap[bid]);
        }
        groupsMap[bid].runs.push(p);
      });

      var formatted = groupsList.map(function (grp) {
        var visitorRuns = grp.runs.filter(function (p) { return !p.is_historical_example; });
        var historicalRuns = grp.runs.filter(function (p) { return Boolean(p.is_historical_example); });

        visitorRuns.sort(function (a, b) {
          return String(b.created_at || '').localeCompare(String(a.created_at || '')) || (Number(b.id) - Number(a.id));
        });
        historicalRuns.sort(function (a, b) {
          return Number(b.id) - Number(a.id);
        });

        var ordered = visitorRuns.concat(historicalRuns);
        var rootProj = historicalRuns[historicalRuns.length - 1] || ordered[ordered.length - 1];
        var primaryProj = visitorRuns[0] || rootProj;
        var hasVisitor = visitorRuns.length > 0;

        var historyEntries = ordered.map(function (runProj, idx) {
          var assess = ensureAssessmentShape(db, runProj);
          var rList = db.risks[String(runProj.id)] || [];
          var activeCount = rList.filter(function (r) { return !r.is_archived; }).length;
          var label = runProj.assessment_label || (runProj.is_historical_example ? 'Historical Example' : ('Assessment Run #' + (visitorRuns.length - idx)));
          return {
            project_id: runProj.id,
            label: label,
            is_historical_example: Boolean(runProj.is_historical_example),
            status: assess ? assess.status : 'Not Assessed',
            workflow_state: assess ? assess.workflow_state : 'not_assessed',
            risk_count: activeCount,
            run_count: assess ? (assess.run_count || 0) : 0,
            version_no: assess ? (assess.version_no || 1) : 1,
            created_at: runProj.created_at || null,
            updated_at: (assess && assess.updated_at) || runProj.updated_at || null,
            assessed_at: (assess && assess.assessed_at) || null,
            submitted_at: (assess && assess.submitted_at) || null,
          };
        });

        var latestVisitorEntry = hasVisitor ? historyEntries[0] : null;
        return {
          business_id: grp.business_id,
          canonical_project_id: primaryProj.id,
          root_project_id: rootProj.id,
          name: cleanBusinessName(primaryProj.name || rootProj.name),
          kind: primaryProj.kind,
          business_unit: primaryProj.business_unit,
          owner: primaryProj.owner,
          target_launch: primaryProj.target_launch,
          geography: primaryProj.geography,
          summary: primaryProj.summary,
          scenario_key: primaryProj.scenario_key,
          is_seeded_sample: Boolean(historicalRuns.length),
          has_visitor_assessments: hasVisitor,
          latest_assessment: latestVisitorEntry,
          visitor_run_count: visitorRuns.length,
          historical_count: historicalRuns.length,
          total_versions: historyEntries.length,
          assessment_history: historyEntries,
        };
      });

      var seededOrder = { 'biz-northstar-gold': 1, 'biz-harborline-wallet': 2 };
      formatted.sort(function (a, b) {
        var sa = seededOrder[a.business_id] || 0;
        var sb = seededOrder[b.business_id] || 0;
        if (sa === 0 && sb === 0) {
          return Number(b.canonical_project_id) - Number(a.canonical_project_id);
        }
        if (sa === 0) return -1;
        if (sb === 0) return 1;
        return sa - sb;
      });
      return formatted;
    }

    function buildProjectBundle(db, pid) {
      var proj = getProjectOr404(db, pid);
      if (!proj) return null;
      var key = String(proj.id);
      var assessObj = ensureAssessmentShape(db, proj);
      var risks = clone(db.risks[key] || []);
      var active = risks.filter(function (r) { return !r.is_archived; });
      var comments = clone(db.comments[key] || []);
      var validationIssues = checkDraftReadiness(active, comments);
      var counts = { Extreme: 0, High: 0, Moderate: 0, Low: 0, active: active.length, archived: risks.length - active.length };
      active.forEach(function (r) {
        if (Object.prototype.hasOwnProperty.call(counts, r.inherent_rating)) {
          counts[r.inherent_rating] += 1;
        }
      });
      var bizGroup = buildBusinessGroups(db).find(function (b) { return b.business_id === proj.business_id; }) || null;
      return {
        project: clone(proj),
        assessment: clone(assessObj),
        business_group: bizGroup,
        categories: clone(db.categories[key] || []),
        risks: risks,
        documents: clone(db.documents[key] || []),
        contextual_review: clone(db.contextualReviews[key] || null),
        ai_discovery: clone((db.aiDiscoveries && db.aiDiscoveries[key]) || null),
        risk_brain: clone(db.riskBrainReviews[key] || null),
        document_brain: clone(db.documentReviews[key] || null),
        open_comment_count: comments.filter(function (c) { return c.status !== 'Resolved'; }).length,
        validation: { issues: validationIssues },
        counts: counts,
        simulated_demo_only: true,
      };
    }

    function runContextualSimulation(db, pid) {
      var proj = getProjectOr404(db, pid);
      if (!proj) return { status: 404, data: { error: 'Project not found' } };
      var key = String(proj.id);
      var risks = db.risks[key] || [];
      var docs = db.documents[key] || [];
      var fallbackMode = !isSupportedScenario(proj.scenario_key);
      var docChecks = checkDocumentConsistency(docs, risks);
      var signals = analyzeRiskSignals(risks);
      var followUps = buildControlFollowUps(risks);
      var existing = db.contextualReviews[key];
      var findings = [];

      signals.forEach(function (sig, i) {
        findings.push({
          id: 'SIM-F-' + (i + 1),
          kind: sig.kind,
          severity: sig.severity,
          urgency: sig.urgency,
          risk_no: sig.risk_no,
          risk_id: sig.risk_id,
          risk_code: sig.risk_code,
          risk_title: sig.risk_title,
          risk_rating: sig.risk_rating,
          what_happens: sig.what_happens || '',
          why_matters: sig.why_matters || '',
          likelihood: sig.likelihood || '',
          impact: sig.impact || '',
          owner: sig.owner,
          due_date: sig.due_date,
          control_status: sig.control_status,
          title: sig.title,
          detail: sig.detail,
          next_step: sig.next_step,
          proposal_id: sig.proposal_id,
        });
      });

      docChecks.forEach(function (c) {
        if (c.status === 'Info' && !docs.length) return;
        findings.push({
          id: 'SIM-' + c.id,
          kind: c.status === 'Gap' ? 'missing' : 'positive',
          severity: c.status === 'Gap' ? 'High' : 'Info',
          urgency: c.status === 'Gap' ? 'Urgent' : 'Info',
          risk_no: null,
          risk_id: null,
          risk_code: c.risk_code || (c.status === 'Gap' ? 'Register Gap' : 'Brief Alignment'),
          risk_title: c.risk_title || c.title,
          risk_rating: c.status === 'Gap' ? 'Unrated' : 'Documented',
          what_happens: c.what_happens || '',
          why_matters: c.why_matters || '',
          owner: '',
          due_date: '',
          control_status: c.status === 'Gap' ? 'Missing' : 'Documented',
          title: c.title,
          detail: c.detail,
          next_step: c.next_step || '',
          proposal_id: c.proposal_id || null,
        });
      });

      var proposals = existing && Array.isArray(existing.proposals) ? clone(existing.proposals) : [];
      if (!proposals.length && proj.scenario_key === 'northstar-gold') {
        var pkgRow = risks.find(function (r) { return !r.is_archived && r.risk_title === 'Collector Packaging Fails Final Print & Quality Check'; });
        if (pkgRow) {
          proposals.push({
            id: 'P-101',
            action: 'Replace Placeholder With Packaging Inspection Gate',
            target_risk_id: pkgRow.id,
            status: 'Proposed',
            rationale: 'Replace "TBC" wording on Packaging Quality Check with an advance box inspection and 500 spare boxes.',
            fields: {
              preventive_how: 'Approve signed pre-launch sample box 14 days early and keep 500 spare boxes ready.',
              implemented: 'Partially',
              action_plan: 'Complete supplier print & box quality inspection and save sign-off.',
            },
          });
        }
        if (docChecks.some(function (c) { return c.id === 'DOC-CUSTOMS' && c.status === 'Gap'; })) {
          proposals.push({
            id: 'P-102',
            action: 'Add Missing Risk (International Customs Delays & Import Taxes)',
            target_risk_id: null,
            status: 'Proposed',
            rationale: 'Cover the international import duty requirement stated in the Launch Brief.',
            fields: {
              risk_category: 'Shipping & Parcel Security',
              risk_title: 'International Packages Held at Customs Over Missing Tax Info',
              risk_description: 'International orders face unexpected import tax bills or border holds when collectible descriptions are incomplete.',
              impact_scenario: 'Packages sit unclaimed at customs, arrive past promised dates, or trigger costly returns.',
              preventive_how: 'Collect estimated import duties upfront at checkout with accurate international item labels.',
              implemented: 'Not started',
              corrective_mitigation: 'Send buyers automated customs clearance alerts and fast broker escalation.',
              likelihood: 'Possible',
              impact: 'Moderate',
              inherent_rating: 'Moderate',
              treatment_option: 'Mitigate',
              action_plan: 'Enable international import duty calculator at checkout before launch.',
              risk_owner: 'Logistics Lead (Demo)',
              target_date: '2026-07-06',
              target_likelihood: 'Unlikely',
              target_impact: 'Minor',
              residual_rating: 'Low',
              status_notes: 'Added from Launch Brief coverage check.',
            },
          });
        }
      }
      var groupedSummary = groupFindingsByRisk(findings);
      var review = {
        id: nextId(db),
        project_id: proj.id,
        engine: DemoData.DEMO_PROVENANCE,
        fallback_mode: fallbackMode,
        fallback_notice: fallbackMode
          ? 'Custom Input Fallback (Simulated Demo Mode): Arbitrary free text is not parsed by a live LLM. Generated a generic 3-item starter governance checklist so you can edit owners, controls, and exports.'
          : '',
        generated_at: nowIso(),
        is_current: true,
        summary: (fallbackMode ? 'Starter Governance Fallback: ' : '') +
          groupedSummary.riskGroups.length + ' risk area(s) require management attention across ' +
          risks.filter(function (r) { return !r.is_archived; }).length + ' active risk(s) and ' +
          docs.length + ' document(s); ' + groupedSummary.alignments.length + ' documented alignment(s).',
        findings: findings,
        proposals: proposals,
      };
      db.contextualReviews[key] = review;
      db.riskBrainReviews[key] = {
        id: nextId(db),
        project_id: proj.id,
        engine: DemoData.DEMO_PROVENANCE,
        generated_at: nowIso(),
        is_current: true,
        questions: followUps,
      };
      db.documentReviews[key] = {
        id: nextId(db),
        project_id: proj.id,
        engine: DemoData.DEMO_PROVENANCE,
        generated_at: nowIso(),
        is_current: true,
        checks: docChecks,
      };
      recordHistory(db, proj.id, 'Simulated Assessment Run', 'Demo Router', fallbackMode ? 'Starter fallback checklist generated' : groupedSummary.riskGroups.length + ' priority risk area(s)');
      saveDb(db);
      return { status: 200, data: { contextual_review: clone(review), fallback_mode: fallbackMode, simulated_demo_only: true } };
    }

    function runAiDiscoveryReview(db, pid) {
      var proj = getProjectOr404(db, pid);
      if (!proj) return { status: 404, data: { error: 'Project not found' } };
      var key = String(proj.id);
      if (!db.aiDiscoveries) db.aiDiscoveries = {};
      var activeRisks = (db.risks[key] || []).filter(function (r) { return !r.is_archived; });
      var activeTitles = activeRisks.map(function (r) { return String(r.risk_title || '').trim().toLowerCase(); });
      var prev = db.aiDiscoveries[key];
      var prevById = {};
      if (prev && Array.isArray(prev.items)) {
        prev.items.forEach(function (item) { prevById[String(item.id)] = item; });
      }

      var templates = (DemoData.DISCOVERY_SCENARIOS && DemoData.DISCOVERY_SCENARIOS[proj.scenario_key])
        || (DemoData.DISCOVERY_SCENARIOS && DemoData.DISCOVERY_SCENARIOS.custom)
        || [];
      var fallbackMode = !isSupportedScenario(proj.scenario_key);

      var items = templates.map(function (tpl) {
        var existing = prevById[String(tpl.id)];
        var titleLower = String(tpl.risk_title || '').trim().toLowerCase();
        var alreadyInRegister = activeTitles.some(function (t) {
          return t === titleLower || (t.length > 10 && titleLower.indexOf(t.slice(0, 16)) !== -1);
        });
        var status = alreadyInRegister
          ? 'Added'
          : (existing && (existing.status === 'Dismissed' || existing.status === 'Staged' || existing.status === 'Added') ? existing.status : 'Suggested');
        return Object.assign({}, clone(tpl), {
          status: status,
          added_risk_id: existing && existing.added_risk_id ? existing.added_risk_id : null,
        });
      });

      var suggestedCount = items.filter(function (i) { return i.status === 'Suggested' || i.status === 'Staged'; }).length;
      var discovery = {
        id: prev && prev.id ? prev.id : nextId(db),
        project_id: proj.id,
        scenario_key: proj.scenario_key || 'custom',
        engine: 'SIMULATED RULE-BASED DEMO · NO LIVE AI (' + DemoData.DEMO_PROVENANCE + ')',
        fallback_mode: fallbackMode,
        fallback_notice: fallbackMode
          ? 'Custom Input Fallback (Checklist Mode — Not Live AI): Free-text inputs are not sent to an LLM. Showing transparent starter governance gaps for manual review.'
          : '',
        generated_at: nowIso(),
        existing_controls_count: activeRisks.length,
        items: items,
        summary: suggestedCount + ' potential missing risk area(s) surfaced alongside ' + activeRisks.length + ' registered risk(s).',
      };
      db.aiDiscoveries[key] = discovery;
      var discAssess = ensureAssessmentShape(db, proj);
      if (discAssess && (discAssess.workflow_state === 'not_assessed' || discAssess.workflow_state === 'assessing')) {
        discAssess.workflow_state = 'completed';
        discAssess.assessed_at = discAssess.assessed_at || nowIso();
        discAssess.run_count = Math.max(1, discAssess.run_count || 0);
      }
      recordHistory(db, proj.id, 'Simulated AI Risk Review Run', 'Demo Discovery Rules', discovery.summary);
      saveDb(db);
      return { status: 200, data: { ai_discovery: clone(discovery), fallback_mode: fallbackMode, simulated_demo_only: true } };
    }

    function handle(method, rawPath, body) {
      var m = String(method || 'GET').toUpperCase();
      var fullPath = String(rawPath || '/');
      var qIdx = fullPath.indexOf('?');
      var path = qIdx === -1 ? fullPath : fullPath.slice(0, qIdx);
      var queryStr = qIdx === -1 ? '' : fullPath.slice(qIdx + 1);
      var params = {};
      if (queryStr) {
        queryStr.split('&').forEach(function (pair) {
          if (!pair) return;
          var eq = pair.indexOf('=');
          var k = eq === -1 ? pair : pair.slice(0, eq);
          var v = eq === -1 ? '' : pair.slice(eq + 1);
          params[decodeURIComponent(k)] = decodeURIComponent(v);
        });
      }
      var payload = body && typeof body === 'object' ? body : {};
      var db = loadDb();

      if (m === 'GET' && path === '/references') {
        return { status: 200, data: DemoData.buildReferencesPayload() };
      }

      if (m === 'GET' && path === '/intelligence/capabilities') {
        return {
          status: 200,
          data: {
            local_ai_ready: false,
            simulated_demo_only: true,
            model: 'Simulated Demo Fixture (No Live LLM)',
            context: 0,
            error: 'Simulated AI Demo Mode — deterministic client-side checks only.',
          },
        };
      }

      if (m === 'GET' && path === '/projects') {
        var projectsWithState = db.projects.map(function (p) {
          var assess = ensureAssessmentShape(db, p);
          var rList = db.risks[String(p.id)] || [];
          return Object.assign({}, clone(p), {
            assessment_status: assess ? assess.status : 'Not Assessed',
            workflow_state: assess ? assess.workflow_state : 'not_assessed',
            assessment_basis: assess ? assess.assessment_basis : DemoData.assessmentBasisForScenario(p.scenario_key),
            run_count: assess ? (assess.run_count || 0) : 0,
            risk_count: rList.filter(function (r) { return !r.is_archived; }).length,
          });
        });
        return { status: 200, data: { projects: projectsWithState, businesses: buildBusinessGroups(db), simulated_demo_only: true } };
      }

      if (m === 'POST' && path === '/projects') {
        var name = cleanBusinessName(payload.name);
        if (!String(payload.name || '').trim()) return { status: 400, data: { error: 'Business idea name is required.' } };
        var newId = nextId(db);
        var scenarioKey = String(payload.scenario_key || 'custom').trim() || 'custom';
        var proj = {
          id: newId,
          business_id: String(payload.business_id || ('biz-' + newId)),
          scenario_key: scenarioKey,
          name: name,
          kind: String(payload.kind || 'Product Launch'),
          business_unit: String(payload.business_unit || 'Consumer Ops (Demo)'),
          owner: String(payload.owner || 'Alex Rivera (Demo)'),
          target_launch: String(payload.target_launch || '2026-08-15'),
          geography: String(payload.geography || 'Domestic'),
          summary: String(payload.summary || 'Fictional initiative registered in browser demo.'),
          methodology_version: 'Demo-Fictional-2026.1 (Illustrative Only)',
          is_historical_example: false,
          assessment_label: 'Assessment Run #1',
          created_at: nowIso(),
          updated_at: nowIso(),
        };
        var catId = nextId(db);
        db.projects.unshift(proj);
        db.assessments[String(newId)] = {
          id: nextId(db),
          project_id: newId,
          title: 'Pre-Launch Risk Assessment',
          status: 'Not Assessed',
          workflow_state: 'not_assessed',
          assessment_basis: DemoData.assessmentBasisForScenario(scenarioKey),
          run_count: 0,
          assessed_at: null,
          reviewed_at: null,
          version_no: 1,
          submitted_at: null,
          submitted_by: null,
          updated_at: nowIso(),
        };
        db.categories[String(newId)] = [{ id: catId, project_id: newId, name: 'General Operations', sort_order: 1 }];
        db.risks[String(newId)] = [];
        db.documents[String(newId)] = [];
        var excerpt = String(payload.brief_excerpt || '').trim();
        if (excerpt) {
          db.documents[String(newId)].push({
            id: nextId(db),
            project_id: newId,
            filename: 'business_idea_brief_fictional.md',
            title: proj.name + ' — Brief',
            doc_type: 'Idea Context',
            chars: excerpt.length,
            uploaded_at: nowIso(),
            excerpt: excerpt.slice(0, 1200),
          });
        }
        db.contextualReviews[String(newId)] = null;
        if (!db.aiDiscoveries) db.aiDiscoveries = {};
        db.aiDiscoveries[String(newId)] = null;
        db.riskBrainReviews[String(newId)] = { id: nextId(db), project_id: newId, engine: DemoData.DEMO_PROVENANCE, generated_at: nowIso(), is_current: true, questions: [] };
        db.documentReviews[String(newId)] = { id: nextId(db), project_id: newId, engine: DemoData.DEMO_PROVENANCE, generated_at: nowIso(), is_current: true, checks: [] };
        db.comments[String(newId)] = [];
        db.submissions[String(newId)] = [];
        db.history[String(newId)] = [];
        recordHistory(db, newId, 'Registered Business Profile', proj.owner, proj.name + ' (' + proj.geography + ')');
        saveDb(db);
        return { status: 201, data: { project: clone(proj), assessment: clone(db.assessments[String(newId)]) } };
      }

      var match = path.match(/^\/projects\/(\d+)$/);
      if (match) {
        var pid = Number(match[1]);
        var project = getProjectOr404(db, pid);
        if (!project) return { status: 404, data: { error: 'Project not found' } };
        if (m === 'GET') return { status: 200, data: buildProjectBundle(db, pid) };
      }

      match = path.match(/^\/projects\/(\d+)\/clone-draft$/);
      if (match && m === 'POST') {
        var srcPid = Number(match[1]);
        var srcProj = getProjectOr404(db, srcPid);
        if (!srcProj) return { status: 404, data: { error: 'Project not found' } };
        var clonedId = nextId(db);
        var bizId = srcProj.business_id || ('biz-' + (srcProj.cloned_from_project_id || srcProj.id));
        var baseName = cleanBusinessName(srcProj.name);
        var existingVisitorCount = db.projects.filter(function (p) {
          return (p.business_id || ('biz-' + (p.cloned_from_project_id || p.id))) === bizId && !p.is_historical_example;
        }).length;
        var nextRunNumber = existingVisitorCount + 1;
        var clonedProj = {
          id: clonedId,
          business_id: bizId,
          scenario_key: srcProj.scenario_key || 'custom',
          name: baseName,
          kind: srcProj.kind,
          business_unit: srcProj.business_unit,
          owner: srcProj.owner,
          target_launch: srcProj.target_launch,
          geography: srcProj.geography,
          summary: srcProj.summary,
          methodology_version: srcProj.methodology_version,
          is_historical_example: false,
          assessment_label: 'Assessment Run #' + nextRunNumber,
          cloned_from_project_id: srcProj.cloned_from_project_id || srcPid,
          created_at: nowIso(),
          updated_at: nowIso(),
        };
        db.projects.unshift(clonedProj);
        db.assessments[String(clonedId)] = {
          id: nextId(db),
          project_id: clonedId,
          title: 'Pre-Launch Risk Assessment (Run #' + nextRunNumber + ')',
          status: 'Not Assessed',
          workflow_state: 'not_assessed',
          assessment_basis: DemoData.assessmentBasisForScenario(clonedProj.scenario_key),
          run_count: 0,
          assessed_at: null,
          reviewed_at: null,
          version_no: nextRunNumber,
          submitted_at: null,
          submitted_by: null,
          updated_at: nowIso(),
        };
        db.categories[String(clonedId)] = [{ id: nextId(db), project_id: clonedId, name: 'General Operations', sort_order: 1 }];
        db.risks[String(clonedId)] = [];
        db.documents[String(clonedId)] = (db.documents[String(srcPid)] || []).map(function (d) {
          return Object.assign({}, clone(d), { id: nextId(db), project_id: clonedId, uploaded_at: nowIso() });
        });
        db.contextualReviews[String(clonedId)] = null;
        if (!db.aiDiscoveries) db.aiDiscoveries = {};
        db.aiDiscoveries[String(clonedId)] = null;
        db.riskBrainReviews[String(clonedId)] = { id: nextId(db), project_id: clonedId, engine: DemoData.DEMO_PROVENANCE, generated_at: nowIso(), is_current: true, questions: [] };
        db.documentReviews[String(clonedId)] = { id: nextId(db), project_id: clonedId, engine: DemoData.DEMO_PROVENANCE, generated_at: nowIso(), is_current: true, checks: [] };
        db.comments[String(clonedId)] = [];
        db.submissions[String(clonedId)] = [];
        db.history[String(clonedId)] = [];
        recordHistory(db, clonedId, 'Started New Assessment Draft', clonedProj.owner, 'Cloned business context cleanly from historical project #' + srcPid + ' (historical snapshot preserved untouched).');
        saveDb(db);
        return { status: 201, data: { project: clone(clonedProj), assessment: clone(db.assessments[String(clonedId)]) } };
      }

      match = path.match(/^\/projects\/(\d+)\/assessment\/start$/);
      if (match && m === 'POST') {
        var stPid = Number(match[1]);
        var stProj = getProjectOr404(db, stPid);
        if (!stProj) return { status: 404, data: { error: 'Project not found' } };
        var stAssess = ensureAssessmentShape(db, stProj);
        if (stAssess) {
          stAssess.workflow_state = 'assessing';
          stAssess.updated_at = nowIso();
          saveDb(db);
        }
        return { status: 200, data: { assessment: clone(stAssess) } };
      }

      match = path.match(/^\/projects\/(\d+)\/assessment\/mark-reviewed$/);
      if (match && m === 'POST') {
        var mrPid = Number(match[1]);
        var mrProj = getProjectOr404(db, mrPid);
        if (!mrProj) return { status: 404, data: { error: 'Project not found' } };
        var mrAssess = ensureAssessmentShape(db, mrProj);
        if (mrAssess) {
          if (mrAssess.workflow_state === 'not_assessed') {
            return { status: 409, data: { error: 'Run risk simulation before marking assessment reviewed.' } };
          }
          mrAssess.workflow_state = 'reviewed';
          mrAssess.reviewed_at = nowIso();
          mrAssess.updated_at = nowIso();
          recordHistory(db, mrPid, 'Marked Assessment Reviewed', 'Demo Reviewer', 'Verified risk register, gaps & control status.');
          saveDb(db);
        }
        return { status: 200, data: { assessment: clone(mrAssess) } };
      }

      match = path.match(/^\/projects\/(\d+)\/assessment\/simulate$/);
      if (match && m === 'POST') {
        var simPid = Number(match[1]);
        var simProj = getProjectOr404(db, simPid);
        if (!simProj) return { status: 404, data: { error: 'Project not found' } };
        var simKey = String(simProj.id);
        var simAssess = ensureAssessmentShape(db, simProj);
        if (!db.risks[simKey] || !db.risks[simKey].length) {
          db.risks[simKey] = DemoData.createPresetRisks(simPid, simProj.scenario_key, simProj);
        }
        if (simAssess) {
          if (simAssess.status === 'Not Assessed') {
            simAssess.status = 'Draft';
          }
          if (simAssess.workflow_state !== 'reviewed') {
            simAssess.workflow_state = 'completed';
          }
          simAssess.run_count = (simAssess.run_count || 0) + 1;
          simAssess.assessed_at = nowIso();
          simAssess.updated_at = nowIso();
        }
        var simOut = runContextualSimulation(db, simPid);
        return {
          status: simOut.status,
          data: Object.assign({}, simOut.data, {
            project: clone(simProj),
            assessment: clone(simAssess),
          }),
        };
      }

      match = path.match(/^\/projects\/(\d+)\/documents$/);
      if (match) {
        var docPid = Number(match[1]);
        if (!getProjectOr404(db, docPid)) return { status: 404, data: { error: 'Project not found' } };
        if (m === 'GET') return { status: 200, data: { documents: clone(db.documents[String(docPid)] || []) } };
        if (m === 'POST') {
          var docTitle = String(payload.title || payload.filename || '').trim();
          var docText = String(payload.excerpt || payload.content || '').trim();
          if (!docTitle && !docText) return { status: 400, data: { error: 'Document title or content is required' } };
          var docObj = {
            id: nextId(db),
            project_id: docPid,
            filename: String(payload.filename || (docTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.md')),
            title: docTitle || 'Uploaded Fictional Document',
            doc_type: String(payload.doc_type || 'Brief'),
            chars: docText.length,
            uploaded_at: nowIso(),
            excerpt: docText.slice(0, 1200) || '(Empty fictional snippet)',
          };
          if (!db.documents[String(docPid)]) db.documents[String(docPid)] = [];
          db.documents[String(docPid)].push(docObj);
          markReviewsStale(db, docPid);
          recordHistory(db, docPid, 'Added Document', 'Demo User', docObj.title);
          saveDb(db);
          return { status: 201, data: { document: clone(docObj) } };
        }
      }

      match = path.match(/^\/projects\/(\d+)\/documents\/(\d+)\/delete$/);
      if (match && m === 'POST') {
        var ddPid = Number(match[1]);
        var did = Number(match[2]);
        var dList = db.documents[String(ddPid)] || [];
        var dIdx = dList.findIndex(function (d) { return d.id === did; });
        if (dIdx === -1) return { status: 404, data: { error: 'Document not found' } };
        dList.splice(dIdx, 1);
        markReviewsStale(db, ddPid);
        saveDb(db);
        return { status: 200, data: { deleted: true } };
      }

      match = path.match(/^\/projects\/(\d+)\/contextual-review\/export$/);
      if (match && m === 'GET') {
        var exPid = Number(match[1]);
        var exProj = getProjectOr404(db, exPid);
        if (!exProj) return { status: 404, data: { error: 'Project not found' } };
        var fmt = String(params.format || 'html').toLowerCase();
        var exReview = db.contextualReviews[String(exPid)] || null;
        var exRisks = db.risks[String(exPid)] || [];
        if (fmt === 'md' || fmt === 'markdown') {
          return {
            status: 200,
            data: {
              format: 'md',
              filename: 'aries_journey_demo_report_' + exPid + '.md',
              mime: 'text/markdown;charset=utf-8',
              content: renderExportMarkdown(exProj, exReview, exRisks),
            },
          };
        }
        return {
          status: 200,
          data: {
            format: 'html',
            filename: 'aries_journey_demo_report_' + exPid + '.html',
            mime: 'text/html;charset=utf-8',
            content: renderExportHtml(exProj, exReview, exRisks),
          },
        };
      }

      match = path.match(/^\/projects\/(\d+)\/contextual-review\/run$/);
      if (match && m === 'POST') {
        return runContextualSimulation(db, Number(match[1]));
      }

      match = path.match(/^\/projects\/(\d+)\/ai-review\/discover$/);
      if (match && m === 'POST') {
        return runAiDiscoveryReview(db, Number(match[1]));
      }

      match = path.match(/^\/projects\/(\d+)\/ai-review\/items\/([^/]+)\/(dismiss|restore|stage|add)$/);
      if (match && m === 'POST') {
        var dPid = Number(match[1]);
        var dKey = String(dPid);
        var dItemId = decodeURIComponent(match[2]);
        var dAction = match[3];
        var discObj = db.aiDiscoveries && db.aiDiscoveries[dKey];
        if (!discObj || !Array.isArray(discObj.items)) return { status: 404, data: { error: 'Discovery review not found' } };
        var dItem = discObj.items.find(function (it) { return String(it.id) === String(dItemId); });
        if (!dItem) return { status: 404, data: { error: 'Discovery item not found' } };

        if (dAction === 'dismiss') {
          dItem.status = 'Dismissed';
          promoteReviewedState(db, dPid);
          recordHistory(db, dPid, 'Dismissed Suggested Risk', 'Demo User', dItem.id + ': ' + dItem.risk_title);
          saveDb(db);
          return { status: 200, data: { item: clone(dItem), ai_discovery: clone(discObj) } };
        }
        if (dAction === 'restore') {
          dItem.status = 'Suggested';
          promoteReviewedState(db, dPid);
          recordHistory(db, dPid, 'Restored Suggested Risk', 'Demo User', dItem.id + ': ' + dItem.risk_title);
          saveDb(db);
          return { status: 200, data: { item: clone(dItem), ai_discovery: clone(discObj) } };
        }
        if (dAction === 'stage') {
          dItem.status = 'Staged';
          promoteReviewedState(db, dPid);
          recordHistory(db, dPid, 'Staged Gap for Next Draft', 'Demo User', dItem.id + ': ' + dItem.risk_title + ' (Locked snapshot unchanged)');
          saveDb(db);
          return { status: 200, data: { item: clone(dItem), ai_discovery: clone(discObj) } };
        }
        if (dAction === 'add') {
          var dAssess = db.assessments[dKey];
          if (dAssess && dAssess.status === 'Submitted') {
            if (!payload.confirm_withdraw) {
              return { status: 423, data: { error: 'Submitted snapshot is locked. Choose Stage for Next Draft or Withdraw Snapshot to Draft & Add.' } };
            }
            dAssess.status = 'Draft';
            dAssess.updated_at = nowIso();
            recordHistory(db, dPid, 'Withdrew Snapshot to Draft', 'Demo User', 'Explicitly unlocked to add discovered risk ' + dItem.risk_title);
          } else if (dAssess && dAssess.status === 'Not Assessed') {
            dAssess.status = 'Draft';
            dAssess.updated_at = nowIso();
          }
          if (dItem.status === 'Added' && dItem.added_risk_id) {
            return { status: 200, data: { item: clone(dItem), ai_discovery: clone(discObj), duplicate_prevented: true } };
          }
          var dRisks = db.risks[dKey] || [];
          var existingMatch = dRisks.find(function (r) {
            return !r.is_archived && String(r.risk_title || '').trim().toLowerCase() === String(dItem.risk_title || '').trim().toLowerCase();
          });
          if (existingMatch) {
            dItem.status = 'Added';
            dItem.added_risk_id = existingMatch.id;
            saveDb(db);
            return { status: 200, data: { item: clone(dItem), ai_discovery: clone(discObj), duplicate_prevented: true } };
          }
          var dCats = db.categories[dKey] || [];
          var dCatObj = dCats.find(function (c) { return c.name === dItem.risk_category; });
          if (!dCatObj) {
            dCatObj = { id: nextId(db), project_id: dPid, name: dItem.risk_category || 'General Operations', sort_order: dCats.length + 1 };
            dCats.push(dCatObj);
            db.categories[dKey] = dCats;
          }
          var projObj = getProjectOr404(db, dPid);
          var newRiskRow = {
            id: nextId(db),
            project_id: dPid,
            category_id: dCatObj.id,
            no: dRisks.filter(function (r) { return !r.is_archived; }).length + 1,
            revision: 1,
            can_delete: true,
            is_archived: false,
            risk_category: dCatObj.name,
            risk_title: dItem.risk_title,
            risk_description: dItem.context_link + ' ' + dItem.why_flagged,
            impact_scenario: dItem.why_flagged,
            preventive_how: dItem.preventive_how,
            implemented: 'Not started',
            corrective_mitigation: dItem.corrective_mitigation,
            likelihood: dItem.likelihood || 'Possible',
            impact: dItem.impact || 'Moderate',
            inherent_rating: computeRating(dItem.likelihood || 'Possible', dItem.impact || 'Moderate') || dItem.suggested_rating || 'Moderate',
            treatment_option: dItem.treatment_option || 'Mitigate',
            action_plan: dItem.action_plan || '',
            risk_owner: (projObj && projObj.owner) || 'Demo Lead',
            target_date: (projObj && projObj.target_launch) || '2026-08-15',
            target_likelihood: 'Unlikely',
            target_impact: 'Minor',
            residual_rating: 'Low',
            status_notes: 'Added from Simulated AI Risk Review (' + dItem.id + ').',
          };
          dRisks.push(newRiskRow);
          db.risks[dKey] = dRisks;
          dItem.status = 'Added';
          dItem.added_risk_id = newRiskRow.id;
          recordHistory(db, dPid, 'Added Discovered Risk', 'Demo User', newRiskRow.risk_title + ' (from ' + dItem.id + ')');
          markReviewsStale(db, dPid);
          runContextualSimulation(db, dPid);
          promoteReviewedState(db, dPid);
          saveDb(db);
          return { status: 201, data: { risk: clone(newRiskRow), item: clone(dItem), ai_discovery: clone(discObj) } };
        }
      }

      match = path.match(/^\/projects\/(\d+)\/contextual-review\/proposals\/([^/]+)\/(accept|dismiss|defer|reconsider|up|down)$/);
      if (match && m === 'POST') {
        var prPid = Number(match[1]);
        var propId = decodeURIComponent(match[2]);
        var action = match[3];
        var revObj = db.contextualReviews[String(prPid)];
        if (!revObj || !Array.isArray(revObj.proposals)) return { status: 404, data: { error: 'Review not found' } };
        var pIdx = revObj.proposals.findIndex(function (p) { return String(p.id) === String(propId); });
        if (pIdx === -1) return { status: 404, data: { error: 'Proposal not found' } };
        var prop = revObj.proposals[pIdx];

        if (action === 'up' && pIdx > 0) {
          revObj.proposals[pIdx] = revObj.proposals[pIdx - 1];
          revObj.proposals[pIdx - 1] = prop;
        } else if (action === 'down' && pIdx < revObj.proposals.length - 1) {
          revObj.proposals[pIdx] = revObj.proposals[pIdx + 1];
          revObj.proposals[pIdx + 1] = prop;
        } else if (action === 'dismiss') {
          prop.status = 'Dismissed';
          recordHistory(db, prPid, 'Dismissed Register Update', 'Demo User', prop.id + ': ' + prop.action);
        } else if (action === 'defer') {
          prop.status = 'Deferred';
          recordHistory(db, prPid, 'Deferred Register Update', 'Demo User', prop.id + ': ' + prop.action);
        } else if (action === 'reconsider') {
          prop.status = 'Proposed';
          recordHistory(db, prPid, 'Reopened Register Update', 'Demo User', prop.id + ': ' + prop.action);
        } else if (action === 'accept') {
          var assess = db.assessments[String(prPid)];
          if (assess && assess.status === 'Submitted') {
            return { status: 423, data: { error: 'Assessment is Submitted; withdraw to Draft before applying updates.' } };
          }
          var pRisks = db.risks[String(prPid)] || [];
          var mergedFields = clone(prop.fields || {});
          if (payload.fields && typeof payload.fields === 'object') {
            Object.keys(payload.fields).forEach(function (fk) { mergedFields[fk] = payload.fields[fk]; });
          }
          if (prop.target_risk_id) {
            var targetRow = pRisks.find(function (r) { return r.id === prop.target_risk_id; });
            if (!targetRow) return { status: 404, data: { error: 'Target risk row not found' } };
            EDITABLE_RISK_FIELDS.forEach(function (fk) {
              if (Object.prototype.hasOwnProperty.call(mergedFields, fk)) {
                targetRow[fk] = String(mergedFields[fk] == null ? '' : mergedFields[fk]);
              }
            });
            targetRow.inherent_rating = computeRating(targetRow.likelihood, targetRow.impact) || targetRow.inherent_rating;
            targetRow.residual_rating = computeRating(targetRow.target_likelihood, targetRow.target_impact) || targetRow.residual_rating;
            targetRow.revision = (targetRow.revision || 1) + 1;
            prop.applied_risk_id = targetRow.id;
          } else {
            var cats = db.categories[String(prPid)] || [];
            var catName = String(mergedFields.risk_category || (cats[0] && cats[0].name) || 'General Operations');
            var matchingCat = cats.find(function (c) { return c.name === catName; }) || cats[0];
            var createdRow = {
              id: nextId(db),
              project_id: prPid,
              category_id: matchingCat ? matchingCat.id : nextId(db),
              no: pRisks.filter(function (r) { return !r.is_archived; }).length + 1,
              revision: 1,
              can_delete: true,
              is_archived: false,
              risk_category: catName,
              risk_title: String(mergedFields.risk_title || 'New Risk'),
              risk_description: String(mergedFields.risk_description || ''),
              impact_scenario: String(mergedFields.impact_scenario || ''),
              preventive_how: String(mergedFields.preventive_how || ''),
              implemented: String(mergedFields.implemented || 'Not started'),
              corrective_mitigation: String(mergedFields.corrective_mitigation || ''),
              likelihood: String(mergedFields.likelihood || 'Possible'),
              impact: String(mergedFields.impact || 'Moderate'),
              inherent_rating: '',
              treatment_option: String(mergedFields.treatment_option || 'Mitigate'),
              action_plan: String(mergedFields.action_plan || ''),
              risk_owner: String(mergedFields.risk_owner || ''),
              target_date: String(mergedFields.target_date || ''),
              target_likelihood: String(mergedFields.target_likelihood || 'Unlikely'),
              target_impact: String(mergedFields.target_impact || 'Minor'),
              residual_rating: '',
              status_notes: String(mergedFields.status_notes || 'Added from recommended update.'),
            };
            createdRow.inherent_rating = computeRating(createdRow.likelihood, createdRow.impact);
            createdRow.residual_rating = computeRating(createdRow.target_likelihood, createdRow.target_impact);
            pRisks.push(createdRow);
            renumberRisks(db, prPid);
            prop.applied_risk_id = createdRow.id;
          }
          prop.status = 'Accepted';
          markReviewsStale(db, prPid);
          recordHistory(db, prPid, 'Applied Register Update', 'Demo User', prop.id + ': ' + prop.action);
        }
        promoteReviewedState(db, prPid);
        saveDb(db);
        return { status: 200, data: { proposal: clone(prop), contextual_review: clone(revObj) } };
      }

      match = path.match(/^\/projects\/(\d+)\/risks$/);
      if (match && m === 'POST') {
        var nrPid = Number(match[1]);
        if (!getProjectOr404(db, nrPid)) return { status: 404, data: { error: 'Project not found' } };
        var nrAssess = db.assessments[String(nrPid)];
        if (nrAssess && nrAssess.status === 'Submitted') {
          return { status: 423, data: { error: 'Assessment is Submitted; withdraw to Draft before adding risks.' } };
        }
        var rList = db.risks[String(nrPid)] || (db.risks[String(nrPid)] = []);
        var catList = db.categories[String(nrPid)] || [];
        var catNm = String(payload.risk_category || (catList[0] && catList[0].name) || 'General Operations');
        var newRow = {
          id: nextId(db),
          project_id: nrPid,
          category_id: Number(payload.category_id) || (catList[0] && catList[0].id) || 1,
          no: rList.filter(function (r) { return !r.is_archived; }).length + 1,
          revision: 1,
          can_delete: true,
          is_archived: false,
          risk_category: catNm,
          risk_title: String(payload.risk_title || 'New Operational Risk (Demo)'),
          risk_description: String(payload.risk_description || ''),
          impact_scenario: String(payload.impact_scenario || ''),
          preventive_how: String(payload.preventive_how || ''),
          implemented: String(payload.implemented || 'Not started'),
          corrective_mitigation: String(payload.corrective_mitigation || ''),
          likelihood: String(payload.likelihood || 'Possible'),
          impact: String(payload.impact || 'Moderate'),
          inherent_rating: '',
          treatment_option: String(payload.treatment_option || 'Mitigate'),
          action_plan: String(payload.action_plan || ''),
          risk_owner: String(payload.risk_owner || ''),
          target_date: String(payload.target_date || ''),
          target_likelihood: String(payload.target_likelihood || 'Unlikely'),
          target_impact: String(payload.target_impact || 'Minor'),
          residual_rating: '',
          status_notes: String(payload.status_notes || ''),
        };
        newRow.inherent_rating = computeRating(newRow.likelihood, newRow.impact);
        newRow.residual_rating = computeRating(newRow.target_likelihood, newRow.target_impact);
        rList.push(newRow);
        renumberRisks(db, nrPid);
        markReviewsStale(db, nrPid);
        promoteReviewedState(db, nrPid);
        recordHistory(db, nrPid, 'Added Risk Row', 'Demo User', newRow.risk_title);
        saveDb(db);
        return { status: 201, data: { row: clone(newRow) } };
      }

      match = path.match(/^\/projects\/(\d+)\/risks\/(\d+)$/);
      if (match && m === 'PUT') {
        var uPid = Number(match[1]);
        var uRid = Number(match[2]);
        if (!getProjectOr404(db, uPid)) return { status: 404, data: { error: 'Project not found' } };
        var uAssess = db.assessments[String(uPid)];
        if (uAssess && uAssess.status === 'Submitted') {
          return { status: 423, data: { error: 'Assessment is Submitted; withdraw to Draft before editing.' } };
        }
        var uRisks = db.risks[String(uPid)] || [];
        var row = uRisks.find(function (r) { return r.id === uRid; });
        if (!row) return { status: 404, data: { error: 'Risk row not found' } };

        var expectedRev = payload.revision;
        if (!Number.isInteger(expectedRev) || expectedRev < 1) {
          return { status: 400, data: { error: 'Integer field revision >= 1 is required for optimistic locking.' } };
        }
        if (expectedRev !== row.revision) {
          return {
            status: 409,
            data: {
              error: 'Revision conflict: expected revision ' + expectedRev + ', current revision is ' + row.revision + '.',
              current_revision: row.revision,
              row: clone(row),
            },
          };
        }

        EDITABLE_RISK_FIELDS.forEach(function (field) {
          if (Object.prototype.hasOwnProperty.call(payload, field)) {
            row[field] = String(payload[field] == null ? '' : payload[field]);
          }
        });
        row.inherent_rating = computeRating(row.likelihood, row.impact);
        row.residual_rating = computeRating(row.target_likelihood, row.target_impact);
        row.revision += 1;
        markReviewsStale(db, uPid);
        promoteReviewedState(db, uPid);
        recordHistory(db, uPid, 'Edited Risk Row #' + row.no, 'Demo User', 'Updated row revision to ' + row.revision);
        saveDb(db);
        return { status: 200, data: { row: clone(row), review_stale: true } };
      }

      match = path.match(/^\/projects\/(\d+)\/risks\/(\d+)\/(move|archive|restore|delete)$/);
      if (match && m === 'POST') {
        var rPid = Number(match[1]);
        var rid = Number(match[2]);
        var rAction = match[3];
        if (!getProjectOr404(db, rPid)) return { status: 404, data: { error: 'Project not found' } };
        var rAssess = db.assessments[String(rPid)];
        if (rAssess && rAssess.status === 'Submitted') {
          return { status: 423, data: { error: 'Assessment is Submitted; withdraw to Draft first.' } };
        }
        var rows = db.risks[String(rPid)] || [];
        var rIdx = rows.findIndex(function (r) { return r.id === rid; });
        if (rIdx === -1) return { status: 404, data: { error: 'Risk row not found' } };
        if (rAction === 'archive') { rows[rIdx].is_archived = true; rows[rIdx].revision += 1; }
        else if (rAction === 'restore') { rows[rIdx].is_archived = false; rows[rIdx].revision += 1; }
        else if (rAction === 'delete') { rows.splice(rIdx, 1); }
        else if (rAction === 'move') {
          var dir = payload.direction === 'up' ? -1 : 1;
          var targetIdx = rIdx + dir;
          if (targetIdx >= 0 && targetIdx < rows.length) {
            var tmp = rows[rIdx];
            rows[rIdx] = rows[targetIdx];
            rows[targetIdx] = tmp;
          }
        }
        renumberRisks(db, rPid);
        markReviewsStale(db, rPid);
        recordHistory(db, rPid, 'Risk ' + rAction, 'Demo User', 'Risk ID ' + rid);
        saveDb(db);
        return { status: 200, data: { ok: true } };
      }

      match = path.match(/^\/projects\/(\d+)\/follow-ups\/run$/);
      if (match && m === 'POST') {
        var fuPid = Number(match[1]);
        if (!getProjectOr404(db, fuPid)) return { status: 404, data: { error: 'Project not found' } };
        var questions = buildControlFollowUps(db.risks[String(fuPid)] || []);
        db.riskBrainReviews[String(fuPid)] = {
          id: nextId(db),
          project_id: fuPid,
          engine: DemoData.DEMO_PROVENANCE,
          generated_at: nowIso(),
          is_current: true,
          questions: questions,
        };
        recordHistory(db, fuPid, 'Refreshed Action Follow-Ups', 'Demo Router', questions.length + ' open item(s)');
        saveDb(db);
        return { status: 200, data: { risk_brain: clone(db.riskBrainReviews[String(fuPid)]) } };
      }

      match = path.match(/^\/projects\/(\d+)\/follow-ups\/([^/]+)\/respond$/);
      if (match && m === 'POST') {
        var fpPid = Number(match[1]);
        var qId = decodeURIComponent(match[2]);
        var rbObj = db.riskBrainReviews[String(fpPid)];
        if (!rbObj || !Array.isArray(rbObj.questions)) return { status: 404, data: { error: 'Action list not found' } };
        var qItem = rbObj.questions.find(function (q) { return String(q.id) === String(qId); });
        if (!qItem) return { status: 404, data: { error: 'Action item not found' } };
        var respText = String(payload.response || payload.response_text || '').trim();
        if (!respText) return { status: 400, data: { error: 'Update note is required' } };
        qItem.response_text = respText;
        qItem.status = 'Resolved';
        qItem.responded_at = nowIso();
        promoteReviewedState(db, fpPid);
        recordHistory(db, fpPid, 'Recorded Control Update', 'Demo User', qId);
        saveDb(db);
        return { status: 200, data: { question: clone(qItem), risk_brain: clone(rbObj) } };
      }

      match = path.match(/^\/projects\/(\d+)\/document-checks\/run$/);
      if (match && m === 'POST') {
        var dbrPid = Number(match[1]);
        if (!getProjectOr404(db, dbrPid)) return { status: 404, data: { error: 'Project not found' } };
        var checks = checkDocumentConsistency(db.documents[String(dbrPid)] || [], db.risks[String(dbrPid)] || []);
        db.documentReviews[String(dbrPid)] = {
          id: nextId(db),
          project_id: dbrPid,
          engine: DemoData.DEMO_PROVENANCE,
          generated_at: nowIso(),
          is_current: true,
          checks: checks,
        };
        recordHistory(db, dbrPid, 'Checked Brief Coverage', 'Demo Router', checks.length + ' check(s)');
        saveDb(db);
        return { status: 200, data: { document_brain: clone(db.documentReviews[String(dbrPid)]) } };
      }

      match = path.match(/^\/projects\/(\d+)\/comments$/);
      if (match) {
        var cmPid = Number(match[1]);
        if (!getProjectOr404(db, cmPid)) return { status: 404, data: { error: 'Project not found' } };
        var cmList = db.comments[String(cmPid)] || (db.comments[String(cmPid)] = []);
        if (m === 'GET') {
          var filterRid = params.risk_id ? Number(params.risk_id) : null;
          var filtered = filterRid ? cmList.filter(function (c) { return c.risk_id === filterRid; }) : cmList;
          return { status: 200, data: { comments: clone(filtered) } };
        }
        if (m === 'POST') {
          var bodyTxt = String(payload.body || '').trim();
          if (!bodyTxt) return { status: 400, data: { error: 'Comment body is required' } };
          var cm = {
            id: nextId(db),
            project_id: cmPid,
            risk_id: payload.risk_id ? Number(payload.risk_id) : null,
            author: String(payload.author || 'Demo Reviewer'),
            body: bodyTxt,
            status: 'Open',
            created_at: nowIso(),
            resolved_at: null,
          };
          cmList.push(cm);
          recordHistory(db, cmPid, 'Added Remark', cm.author, bodyTxt.slice(0, 80));
          saveDb(db);
          return { status: 201, data: { comment: clone(cm) } };
        }
      }

      match = path.match(/^\/projects\/(\d+)\/comments\/(\d+)\/resolve$/);
      if (match && m === 'POST') {
        var rsPid = Number(match[1]);
        var cid = Number(match[2]);
        var list = db.comments[String(rsPid)] || [];
        var cObj = list.find(function (c) { return c.id === cid; });
        if (!cObj) return { status: 404, data: { error: 'Comment not found' } };
        cObj.status = 'Resolved';
        cObj.resolved_at = nowIso();
        saveDb(db);
        return { status: 200, data: { comment: clone(cObj) } };
      }

      match = path.match(/^\/projects\/(\d+)\/(save|submit|withdraw|new-revision)$/);
      if (match && m === 'POST') {
        var sPid = Number(match[1]);
        var sAction = match[2];
        var sProj = getProjectOr404(db, sPid);
        if (!sProj) return { status: 404, data: { error: 'Project not found' } };
        var sAssess = db.assessments[String(sPid)];
        if (!sAssess) return { status: 404, data: { error: 'Assessment not found' } };

        if (sAction === 'submit') {
          var issues = checkDraftReadiness(db.risks[String(sPid)] || [], db.comments[String(sPid)] || []);
          var blockers = issues.filter(function (i) { return i.severity === 'Error'; });
          if (blockers.length > 0) {
            return {
              status: 422,
              data: { error: 'Cannot submit snapshot while readiness blocker(s) remain.', issues: blockers },
            };
          }
          sAssess.status = 'Submitted';
          sAssess.workflow_state = 'reviewed';
          sAssess.reviewed_at = sAssess.reviewed_at || nowIso();
          sAssess.submitted_at = nowIso();
          sAssess.submitted_by = String(payload.submitted_by || sProj.owner || 'Demo User');
          var subId = nextId(db);
          var activeRows = (db.risks[String(sPid)] || []).filter(function (r) { return !r.is_archived; });
          if (!db.submissions[String(sPid)]) db.submissions[String(sPid)] = [];
          db.submissions[String(sPid)].unshift({
            id: subId,
            project_id: sPid,
            version_no: sAssess.version_no || 1,
            submitted_at: sAssess.submitted_at,
            submitted_by: sAssess.submitted_by,
            summary: activeRows.length + ' active risk(s) locked in demo snapshot.',
          });
          db.snapshots[String(subId)] = {
            submission_id: subId,
            project: clone(sProj),
            risks: clone(activeRows),
          };
          recordHistory(db, sPid, 'Submitted Snapshot', sAssess.submitted_by, 'Version ' + (sAssess.version_no || 1));
          saveDb(db);
          return { status: 200, data: { assessment: clone(sAssess), submission_id: subId } };
        }
        if (sAction === 'withdraw') {
          sAssess.status = 'Draft';
          sAssess.updated_at = nowIso();
          recordHistory(db, sPid, 'Withdrew to Draft', 'Demo User', 'Unlocked register for editing');
          saveDb(db);
          return { status: 200, data: { assessment: clone(sAssess) } };
        }
        if (sAction === 'new-revision') {
          sAssess.status = 'Draft';
          sAssess.version_no = (sAssess.version_no || 1) + 1;
          sAssess.updated_at = nowIso();
          recordHistory(db, sPid, 'Started New Revision', 'Demo User', 'Version ' + sAssess.version_no);
          saveDb(db);
          return { status: 200, data: { assessment: clone(sAssess) } };
        }
      }

      match = path.match(/^\/projects\/(\d+)\/submissions$/);
      if (match && m === 'GET') {
        var subPid = Number(match[1]);
        if (!getProjectOr404(db, subPid)) return { status: 404, data: { error: 'Project not found' } };
        return { status: 200, data: { submissions: clone(db.submissions[String(subPid)] || []) } };
      }

      match = path.match(/^\/projects\/(\d+)\/history$/);
      if (match && m === 'GET') {
        var hPid = Number(match[1]);
        if (!getProjectOr404(db, hPid)) return { status: 404, data: { error: 'Project not found' } };
        return { status: 200, data: { history: clone(db.history[String(hPid)] || []) } };
      }

      return { status: 404, data: { error: 'Unknown static demo endpoint: ' + m + ' ' + path } };
    }

    function reset() {
      var seed = DemoData.createSeedDb();
      saveDb(seed);
      return seed;
    }

    return {
      handle: handle,
      reset: reset,
      getStorageKey: function () { return storageKey; },
    };
  }

  return {
    createRouter: createRouter,
    escapeHtml: escapeHtml,
    csvCell: csvCell,
    computeRating: computeRating,
    checkDraftReadiness: checkDraftReadiness,
    buildControlFollowUps: buildControlFollowUps,
    checkDocumentConsistency: checkDocumentConsistency,
    groupFindingsByRisk: groupFindingsByRisk,
    renderExportHtml: renderExportHtml,
    renderExportMarkdown: renderExportMarkdown,
  };
});
