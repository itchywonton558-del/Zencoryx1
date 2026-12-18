/* Session d20b602f — table renderers over ./data/*.json (no dependencies). */
/* jshint esversion: 9 */
(function () {
  'use strict';

  function fetchJSON(name) {
    return fetch('data/' + name).then(function (r) {
      if (!r.ok) throw new Error(name + ': HTTP ' + r.status);
      return r.json();
    });
  }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function money(x) {
    if (x === null || x === undefined) return '';
    var s = (Math.round(x * 1e4) / 1e4).toFixed(4);
    return (x > 0 ? '+' : '') + s;
  }

  function num(x) {
    if (x === null || x === undefined) return '';
    return String(Math.round(x * 1e4) / 1e4);
  }

  function link(url, label) {
    if (!url) return '<span class="badge warn">unverified</span>';
    return '<a class="ext" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(label || 'source') + '</a>';
  }

  function badge(text) {
    var cls = 'mute';
    var t = String(text || '');
    if (/SUPPORTED$/.test(t) && !/NOT/.test(t)) cls = 'ok';
    else if (/NOT SUPPORTED|REJECTED|HIGH/i.test(t)) cls = 'bad';
    else if (/NOT ROBUST|LOW_N|MISS|MEDIUM/i.test(t)) cls = 'warn';
    else if (/PASS|OK|done/i.test(t)) cls = 'ok';
    return '<span class="badge ' + cls + '">' + esc(t) + '</span>';
  }

  function table(el, headers, rows) {
    var html = '<table><thead><tr>';
    headers.forEach(function (h) {
      html += '<th' + (h.num ? ' class="num"' : '') + '>' + esc(h.label) + '</th>';
    });
    html += '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr>' + r + '</tr>';
    });
    html += '</tbody></table>';
    el.innerHTML = html;
  }

  function td(v, cls) {
    return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + (v === null || v === undefined ? '' : v) + '</td>';
  }

  function statusCards(meta, results, stats) {
    var el = document.getElementById('statusCards');
    if (!el) return;
    var h1 = results.h_d1;
    var h2 = results.h_d2;
    var cards = [
      ['H-D-1 verdict', badge(h1.verdict), 'n = ' + h1.n_settled + ' settled · mean ' + money(h1.mean_net_per_contract) + ' /contract'],
      ['H-D-2 verdict', badge(h2.verdict), 'derived topics: ' + esc((h2.topics || []).join(', ') || 'none')],
      ['Unified ledger', stats.totals.rows + ' rows', stats.totals.forward_rows + ' forward · ' + stats.totals.replay_rows + ' replay'],
      ['Last refresh', esc((meta.generatedIso || '').replace('T', ' ').replace(/\.\d+Z/, 'Z')), 'scheduled 24/7 re-analysis'],
    ];
    var html = '';
    cards.forEach(function (c) {
      html += '<div class="card"><div class="label">' + esc(c[0]) + '</div><div class="value">' + c[1] + '</div><div class="sub">' + c[2] + '</div></div>';
    });
    el.innerHTML = html;
  }

  function categoryTables(stats) {
    var el = document.getElementById('categoryTable');
    if (!el) return;
    var rows = [];
    Object.keys(stats.byCategory).forEach(function (cat) {
      var c = stats.byCategory[cat];
      var f = c.forward_deduplicated;
      var r = c.offline_replay;
      rows.push(
        td(esc(cat)) +
        td(f.settled, 'num') + td(money(f.net_per_contract), 'num') + td(num(f.win_rate), 'num') +
        td(r.settled, 'num') + td(money(r.net_per_contract), 'num') + td(num(r.win_rate), 'num') +
        td(f.net_per_contract_ci95 && f.net_per_contract_ci95.lo !== null ? money(f.net_per_contract_ci95.lo) + ' .. ' + money(f.net_per_contract_ci95.hi) : '', 'num') +
        td(money(f.fee2x_net_per_contract), 'num') +
        td(link('data/category-stats.json', 'category-stats.json'))
      );
    });
    table(el, [
      { label: 'category' }, { label: 'fwd n', num: true }, { label: 'fwd mean net', num: true }, { label: 'fwd win rate', num: true },
      { label: 'replay n', num: true }, { label: 'replay mean net', num: true }, { label: 'replay win rate', num: true },
      { label: 'fwd bootstrap 95% CI', num: true }, { label: 'fwd fee 2x mean', num: true }, { label: 'source' },
    ], rows);
  }

  function topicTable(stats) {
    var el = document.getElementById('topicTable');
    if (!el) return;
    var rows = [];
    Object.keys(stats.byTopic).forEach(function (t) {
      var c = stats.byTopic[t];
      rows.push(
        td(esc(t)) +
        td(c.forward_all.rows, 'num') + td(c.forward_all.settled, 'num') + td(money(c.forward_all.net_per_contract), 'num') +
        td(c.offline_replay.rows, 'num') + td(c.offline_replay.settled, 'num') + td(money(c.offline_replay.net_per_contract), 'num') +
        td(link('data/category-stats.json', 'category-stats.json'))
      );
    });
    table(el, [
      { label: 'topic' }, { label: 'fwd rows', num: true }, { label: 'fwd settled', num: true }, { label: 'fwd mean net', num: true },
      { label: 'replay rows', num: true }, { label: 'replay settled', num: true }, { label: 'replay mean net', num: true }, { label: 'source' },
    ], rows);
  }

  function tradeTable(results) {
    var el = document.getElementById('tradeTable');
    if (!el) return;
    var rows = [];
    ['h_d1', 'h_d2'].forEach(function (key) {
      if (key === 'h_d2') return; // identical rule set on current data; h_d1 rows shown once
      results[key].trades.forEach(function (t) {
        rows.push(
          td(esc(t.hypothesis)) + td(esc(t.ticker)) + td(esc(t.topic)) + td(esc(t.side)) +
          td(num(t.entry), 'num') + td(esc(t.entry_basis)) + td(num(t.fee), 'num') +
          td(esc(t.result)) + td(money(t.net), 'num') + td(badge(t.outcome)) +
          td('<span class="mono" title="' + esc(t.reasoning) + '">' + esc(t.reasoning.slice(0, 90)) + '…</span>') +
          td(link(t.source_url || t.kalshi_url, 'market'))
        );
      });
    });
    table(el, [
      { label: 'hyp' }, { label: 'ticker' }, { label: 'topic' }, { label: 'side' },
      { label: 'entry', num: true }, { label: 'entry basis' }, { label: 'fee', num: true },
      { label: 'result' }, { label: 'net', num: true }, { label: 'outcome' }, { label: 'reasoning (logged)' }, { label: 'source' },
    ], rows);
  }

  function gatesTable(results) {
    var el = document.getElementById('gatesTable');
    if (!el) return;
    var rows = [];
    ['h_d1', 'h_d2'].forEach(function (key) {
      var h = results[key];
      Object.keys(h.gates).forEach(function (g) {
        var v = h.gates[g];
        var detail = Object.keys(v)
          .filter(function (k) { return k !== 'pass' && k !== 'criterion'; })
          .map(function (k) { return k + '=' + v[k]; }).join(', ');
        rows.push(
          td(esc(h.id)) + td(esc(g)) + td(badge(v.pass ? 'PASS' : 'FAIL')) +
          td(esc(v.criterion)) + td(esc(detail), 'mono') +
          td(link('data/results.json', 'results.json'))
        );
      });
    });
    table(el, [{ label: 'hyp' }, { label: 'gate' }, { label: 'status' }, { label: 'criterion (pre-registered)' }, { label: 'observed' }, { label: 'source' }], rows);
  }

  function benchmarkTable(results) {
    var el = document.getElementById('benchmarkTable');
    if (!el) return;
    var b = results.benchmarks;
    var rows = [
      td('universe markets') + td(b.universe_markets, 'num') + td('recorded results in the history dataset') + td(link('data/results.json', 'results.json')),
      td('YES base rate') + td(num(b.yes_base_rate), 'num') + td('share of markets resolving yes') + td(link('data/results.json', 'results.json')),
      td('always-YES at last pre-close bar') + td(money(b.always_yes_last_preclose_mean_net), 'num') + td('descriptive control (not a gate)') + td(link('data/results.json', 'results.json')),
      td('always-NO at last pre-close bar') + td(money(b.always_no_last_preclose_mean_net), 'num') + td('descriptive control (not a gate)') + td(link('data/results.json', 'results.json')),
    ];
    table(el, [{ label: 'benchmark' }, { label: 'value', num: true }, { label: 'meaning' }, { label: 'source' }], rows);
  }

  function challengeTable(log) {
    var el = document.getElementById('challengeTable');
    if (!el) return;
    var rows = log.challenges.map(function (c) {
      var ev = c.evidence.map(function (e) { return link(e.url, e.label); }).join(' · ');
      return td(esc(c.id)) + td(badge(c.severity.toUpperCase())) + td(esc(c.title)) +
        td(esc(c.statement)) + td(ev) + td(esc(c.status));
    });
    table(el, [{ label: 'id' }, { label: 'severity' }, { label: 'challenge' }, { label: 'fundamental reasoning' }, { label: 'evidence' }, { label: 'status' }], rows);
  }

  function ledgerSummary(ledger) {
    var el = document.getElementById('ledgerSources');
    if (!el) return;
    var seen = {};
    ledger.rows.forEach(function (r) {
      if (!seen[r.source_file]) seen[r.source_file] = { n: 0, fwd: 0, replay: 0, url: r.source_blob };
      seen[r.source_file].n += 1;
      if (r.evidence_class === 'forward_execution') seen[r.source_file].fwd += 1;
      else seen[r.source_file].replay += 1;
    });
    var rows = Object.keys(seen).sort().map(function (f) {
      var s = seen[f];
      return td('<span class="mono">' + esc(f) + '</span>') + td(s.n, 'num') + td(s.fwd, 'num') + td(s.replay, 'num') + td(link(s.url, 'blob'));
    });
    table(el, [{ label: 'evidence file' }, { label: 'rows', num: true }, { label: 'forward', num: true }, { label: 'replay', num: true }, { label: 'source' }], rows);
  }

  function runMeta(meta, results) {
    var el = document.getElementById('runMeta');
    if (!el) return;
    var rows = [
      td('last refresh') + td(esc(meta.generatedIso)) + td('run-meta.json'),
      td('pre-registration') + td('<span class="mono">' + esc(results.preRegistration) + '</span>') + td(link('https://github.com/itchywonton558-del/Zencoryx1/blob/main/' + results.preRegistration, 'blob')),
      td('pre-registration sha256') + td('<span class="mono">' + esc(results.hypothesisSha256.slice(0, 16)) + '…</span>') + td(link('data/results.json', 'results.json')),
      td('input dataset sha256') + td('<span class="mono">' + esc(results.inputs[0].sha256.slice(0, 16)) + '…</span>') + td(link('https://github.com/itchywonton558-del/Zencoryx1/blob/main/' + results.inputs[0].path, 'blob')),
      td('fee formula') + td(esc(results.feeFormula.formula)) + td(link(results.feeFormula.source, 'official fee schedule')),
      td('demo environment') + td('Kalshi demo (mock funds)') + td(link('https://docs.kalshi.com/getting_started/demo_env', 'official demo docs')),
    ];
    table(el, [{ label: 'item' }, { label: 'value' }, { label: 'source' }], rows);
  }

  function boot() {
    return Promise.all([
      fetchJSON('run-meta.json'),
      fetchJSON('results.json'),
      fetchJSON('category-stats.json'),
      fetchJSON('challenge-log.json'),
      fetchJSON('unified-ledger.json'),
    ]).then(function (all) {
      var meta = all[0], results = all[1], stats = all[2], log = all[3], ledger = all[4];
      statusCards(meta, results, stats);
      categoryTables(stats);
      topicTable(stats);
      tradeTable(results);
      gatesTable(results);
      benchmarkTable(results);
      challengeTable(log);
      ledgerSummary(ledger);
      runMeta(meta, results);
      var stamp = document.querySelectorAll('.refresh-stamp');
      stamp.forEach(function (n) { n.textContent = (meta.generatedIso || '').replace('T', ' ').replace(/\.\d+Z/, 'Z'); });
    }).catch(function (e) {
      document.querySelectorAll('.loading').forEach(function (n) {
        n.textContent = 'Data failed to load: ' + e.message;
        n.classList.add('bad');
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
