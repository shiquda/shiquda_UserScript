// ==UserScript==
// @name         Overleaf Review Inline Diff
// @namespace    http://tampermonkey.net/
// @version      0.5.0
// @description  Compare Overleaf changes inline or side by side, then accept or reject them.
// @license      MIT
// @match        https://*.overleaf.com/project/*
// @run-at       document-idle
// @sandbox      DOM
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const panelSelector = '[data-testid="review-panel"]';
  const entrySelector = '.review-panel-entry-change';
  const textSelector = '.review-panel-expandable-content';
  const styleId = 'ol-inline-diff-style';
  if (document.getElementById(styleId)) return;

  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `
    .ol-inline-diff-button.btn {
      width: 24px; min-width: 0; padding: 0; margin-right: -4px;
      font-size: 11px; line-height: 1.25; border-radius: 4px;
    }
    .ol-inline-diff-button[aria-pressed="true"] { box-shadow: inset 0 0 0 1px currentColor; }
    .review-panel-entry-header:has(.ol-inline-diff-button) .review-panel-entry-time {
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .ol-inline-diff-text {
      overflow: auto; user-select: text;
      white-space: pre-wrap; overflow-wrap: anywhere; cursor: text;
      font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5;
      --old-bg: #ffdce0; --old-fg: #86181d; --new-bg: #dcffe4; --new-fg: #144620;
    }
    .overall-theme-dark .ol-inline-diff-text, body[data-theme="default"] .ol-inline-diff-text {
      --old-bg: #542b30; --old-fg: #ffb4ab; --new-bg: #214531; --new-fg: #a2edab;
    }
    .ol-inline-diff-text del { background: var(--old-bg); color: var(--old-fg); }
    .ol-inline-diff-text ins { background: var(--new-bg); color: var(--new-fg); text-decoration: none; }
    .ol-inline-diff-hidden { position: relative; }
    .ol-inline-diff-hidden > .ol-inline-diff-text { position: absolute; inset: 0 26px 0 0; }
    .ol-inline-diff-hidden > :not(.ol-inline-diff-text, .ol-inline-diff-expand) { visibility: hidden; }
    .ol-inline-diff-expand {
      position: absolute; inset: 0 0 auto auto; width: 22px; height: 22px;
      display: grid; place-items: center; box-sizing: border-box; padding: 0;
      color: inherit; background: transparent; cursor: pointer;
      border: 1px solid currentColor; border-radius: 4px; font-size: 14px; line-height: 1;
    }
    .ol-inline-diff-expand:hover { background: color-mix(in srgb, currentColor 15%, transparent); }
    .ol-inline-diff-dialog {
      --surface: #fff; --ink: #202833; --rule: #d7dee7;
      width: min(960px, calc(100vw - 32px)); max-width: none; max-height: calc(100dvh - 32px);
      padding: 0; box-sizing: border-box; overflow: hidden; margin: auto;
      border: 1px solid var(--rule); border-radius: 8px; color: var(--ink); background: var(--surface);
      box-shadow: 0 12px 48px #0004; color-scheme: light;
    }
    body[data-theme="default"] .ol-inline-diff-dialog {
      --surface: #1b222c; --ink: #f4f5f6; --rule: #435267; color-scheme: dark;
    }
    .ol-inline-diff-dialog[open] { display: flex; flex-direction: column; }
    .ol-inline-diff-dialog::backdrop { background: #10182280; }
    .ol-inline-diff-dialog header, .ol-inline-diff-dialog footer {
      display: flex; align-items: center; gap: 8px; padding: 12px 20px;
    }
    .ol-inline-diff-dialog header { justify-content: space-between; border-bottom: 1px solid var(--rule); }
    .ol-inline-diff-dialog footer { justify-content: flex-end; flex-wrap: wrap; border-top: 1px solid var(--rule); }
    .ol-inline-diff-dialog footer button { display: inline-flex; align-items: center; gap: 6px; }
    .ol-inline-diff-dialog footer svg { width: 16px; height: 16px; flex: none; }
    .ol-inline-diff-dialog h2 { margin: 0; color: inherit; font-size: 16px; font-weight: 600; }
    .ol-inline-diff-dialog > .ol-inline-diff-text {
      min-height: 0; padding: 20px; font-size: 14px; line-height: 1.65; overscroll-behavior: contain;
    }
    .ol-inline-diff-dialog header { flex-wrap: wrap; }
    .ol-inline-diff-dialog h2 { margin-right: auto; }
    .ol-inline-diff-dialog:has(> .ol-diff-split) { width: min(1240px, calc(100vw - 32px)); }
    .ol-diff-split {
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
      min-height: 0; overflow: auto; overscroll-behavior: contain;
    }
    .ol-diff-split > strong {
      position: sticky; top: 0; background: var(--surface); z-index: 1;
      padding: 10px 16px; font-size: 13px; border-bottom: 1px solid var(--rule);
    }
    .ol-diff-split > strong::before {
      content: ''; display: inline-block; width: 9px; height: 9px; margin-right: 8px;
      border-radius: 2px; background: #db6565;
    }
    .ol-diff-split > strong:nth-child(2)::before { background: #32af70; }
    .ol-diff-split > :nth-child(even) { border-left: 1px solid var(--rule); }
    .ol-diff-split > .ol-inline-diff-text {
      overflow: visible; padding: 16px; font-size: 14px; line-height: 1.65;
    }
    .ol-diff-split del { text-decoration: none; }
    .ol-diff-split .ol-diff-pair { outline: 1px solid currentColor; border-radius: 2px; }
    .ol-inline-diff-dialog button:focus-visible, .ol-inline-diff-expand:focus-visible {
      outline: 2px solid currentColor; outline-offset: 2px;
    }
    .ol-inline-diff-error { color: inherit; font-size: 12px; }
  `;
  document.head.append(style);

  function tokenize(text) {
    return text.match(/\\(?:[a-zA-Z@]+|[^\r\n])|\s+|[\p{L}\p{M}\p{N}]+|[^]/gu) ?? [];
  }

  function render(oldText, newText) {
    const a = tokenize(oldText);
    const b = tokenize(newText);
    const box = document.createElement('div');
    box.className = 'ol-inline-diff-text';
    box.addEventListener('click', event => event.stopPropagation());

    let kind, run = [];
    function flush() {
      if (!run.length) return;
      const text = run.join('');
      if (kind) {
        const mark = document.createElement(kind);
        mark.textContent = text;
        box.append(mark);
      } else {
        box.append(text);
      }
      run = [];
    }
    function emit(type, token) {
      if (type !== kind) flush();
      kind = type;
      run.push(token);
    }
    let start = 0, m = a.length, n = b.length;
    while (start < m && start < n && a[start] === b[start]) emit(null, a[start++]);
    while (m > start && n > start && a[m - 1] === b[n - 1]) { m--; n--; }

    // The shorter side often survives intact (e.g. adding a LaTeX wrapper).
    const oldShorter = m <= n;
    const short = oldShorter ? a : b, long = oldShorter ? b : a;
    const shortEnd = Math.min(m, n), longEnd = Math.max(m, n);
    let k = start;
    for (let t = start; t < longEnd && k < shortEnd; t++) if (long[t] === short[k]) k++;
    if (k === shortEnd) {
      k = start;
      for (let t = start; t < longEnd; t++) {
        if (k < shortEnd && long[t] === short[k]) emit(null, short[k++]);
        else emit(oldShorter ? 'ins' : 'del', long[t]);
      }
    } else {
      const rows = m - start + 1, cols = n - start + 1;
      let i = 0, j = 0;
      // Bound work on the UI thread for very large, unrelated replacements.
      if (rows * cols <= 3_000_000) {
        const lcs = new Uint32Array(rows * cols);
        for (let x = rows - 2; x >= 0; x--) {
          for (let y = cols - 2; y >= 0; y--) {
            const p = x * cols + y;
            lcs[p] = a[start + x] === b[start + y]
              ? 1 + lcs[p + cols + 1] : Math.max(lcs[p + cols], lcs[p + 1]);
          }
        }
        while (i < rows - 1 && j < cols - 1) {
          const p = i * cols + j;
          if (a[start + i] === b[start + j]) { emit(null, a[start + i++]); j++; }
          else if (lcs[p + cols] >= lcs[p + 1]) emit('del', a[start + i++]);
          else emit('ins', b[start + j++]);
        }
      } else {
        box.title = 'This replacement is too large for a word-by-word comparison.';
      }
      while (i < rows - 1) emit('del', a[start + i++]);
      while (j < cols - 1) emit('ins', b[start + j++]);
    }
    for (let i = m; i < a.length; i++) emit(null, a[i]);
    flush();
    return box;
  }

  function cardParts(entry) {
    const body = entry.querySelector('.review-panel-change-body');
    const removed = body?.querySelector('del.review-panel-content-highlight');
    const old = removed?.querySelector(textSelector);
    const next = removed?.parentElement.querySelector(`:scope > ${textSelector}`);
    const actions = entry.querySelector('.review-panel-entry-actions');
    if (old && next && actions) return { body, old, next, actions, pos: entry.dataset.pos };
  }

  function expansionButton(text, label) {
    const links = text.nextElementSibling;
    const button = links?.matches('.review-panel-expandable-links') && links.querySelector('button');
    return button?.textContent?.trim().toLowerCase() === label ? button : null;
  }

  function stopCardKeys(button) {
    for (const type of ['keydown', 'keyup']) button.addEventListener(type, event => {
      if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
    });
  }

  function dialogButton(label, className) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.className = className;
    return button;
  }

  function actionIcon(accept) {
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('viewBox', '0 0 16 16');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', accept ? 'M3 8l3 3 7-7' : 'M4 4l8 8M12 4l-8 8');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.75');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    icon.append(path);
    return icon;
  }

  function nativeAction(actions, label) {
    const button = actions.querySelector(`button[aria-label="${label}"]`);
    return button && !button.matches(':disabled, [aria-disabled="true"]') ? button : null;
  }

  function splitView(inline) {
    const grid = document.createElement('div');
    grid.className = 'ol-diff-split';
    grid.tabIndex = 0;
    const old = inline.cloneNode(false);
    const next = inline.cloneNode(false);
    old.removeAttribute('tabindex');
    next.removeAttribute('tabindex');
    const pairs = new Map();
    let group;
    for (const node of inline.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        old.append(node.cloneNode());
        next.append(node.cloneNode());
        group = null;
      } else {
        const mark = node.cloneNode(true);
        (node.localName === 'del' ? old : next).append(mark);
        group ??= [];
        group.push(mark);
        pairs.set(mark, group);
      }
    }
    for (const [label, column] of [['Original', old], ['Revised', next]]) {
      const heading = document.createElement('strong');
      heading.textContent = label;
      grid.append(heading);
      column.setAttribute('role', 'group');
      column.setAttribute('aria-label', label);
    }
    grid.append(old, next);
    function highlight(event) {
      for (const mark of pairs.get(event.target) ?? []) {
        mark.classList.toggle('ol-diff-pair', event.type === 'pointerover');
      }
    }
    grid.addEventListener('pointerover', highlight);
    grid.addEventListener('pointerout', highlight);
    return grid;
  }

  function openWideDiff(entry, state) {
    if (!state.box?.isConnected || state.dialog?.open) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'ol-inline-diff-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', 'ol-inline-diff-dialog-title');
    const header = document.createElement('header');
    const title = document.createElement('h2');
    title.id = 'ol-inline-diff-dialog-title';
    title.textContent = 'Change diff';
    const close = dialogButton('Close', 'btn btn-secondary');
    close.autofocus = true;
    close.addEventListener('click', () => dialog.close());
    const toggle = dialogButton('Side by side', 'btn btn-secondary');
    header.append(title, toggle, close);
    const copy = state.box.cloneNode(true);
    copy.tabIndex = 0;
    let split, active = copy, savedScroll = 0;
    toggle.addEventListener('click', () => {
      split ??= splitView(copy);
      const target = active === copy ? split : copy;
      const scroll = active.scrollTop;
      active.replaceWith(target);
      target.scrollTop = savedScroll;
      savedScroll = scroll;
      active = target;
      toggle.textContent = active === split ? 'Inline' : 'Side by side';
    });
    const footer = document.createElement('footer');
    for (const label of ['Reject change', 'Accept change']) {
      const accept = label === 'Accept change';
      const action = dialogButton(label, accept ? 'btn btn-primary' : 'btn btn-secondary');
      action.prepend(actionIcon(accept));
      action.disabled = !nativeAction(state.actions, label);
      action.addEventListener('click', () => {
        const current = entry.isConnected && cardParts(entry);
        if (!current || cards.get(entry) !== state || current.pos !== state.pos ||
            current.body !== state.body || current.old !== state.old || current.next !== state.next ||
            current.old.textContent !== state.oldText || current.next.textContent !== state.newText) {
          dialog.close();
          return;
        }
        const native = nativeAction(current.actions, label);
        if (!native) { action.disabled = true; return; }
        // Release the modal before Overleaf handles the action or opens its own dialog.
        dialog.close();
        native.click();
      });
      footer.append(action);
    }
    dialog.append(header, copy, footer);
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (state.dialog === dialog) state.dialog = null;
    });
    document.body.append(dialog);
    state.dialog = dialog;
    dialog.showModal();
  }

  function reset(state, restoreFolds = false) {
    clearTimeout(state.timer);
    state.dialog?.close();
    state.expand?.remove();
    state.box?.remove();
    state.note?.remove();
    state.body.classList.remove('ol-inline-diff-hidden');
    state.button.title = 'Show inline diff';
    state.button.removeAttribute('aria-busy');
    state.button.setAttribute('aria-pressed', 'false');
    const folded = state.folded;
    state.folded = null;
    state.box = state.note = state.expand = null;
    if (restoreFolds && folded) {
      for (const text of folded) expansionButton(text, 'show less')?.click();
    }
  }

  function showDiff(state) {
    const { old, next, body } = state;
    if (!state.folded || state.box) return;
    if ([old, next].some(text => expansionButton(text, 'show more'))) return;
    if (state.folded.some(text => !expansionButton(text, 'show less'))) return;
    clearTimeout(state.timer);
    state.oldText = old.textContent;
    state.newText = next.textContent;
    state.box = render(state.oldText, state.newText);
    const entry = body.closest(entrySelector);
    const expand = dialogButton('↗', 'ol-inline-diff-expand');
    expand.title = 'Open wide diff';
    expand.setAttribute('aria-label', expand.title);
    expand.setAttribute('aria-haspopup', 'dialog');
    stopCardKeys(expand);
    expand.addEventListener('click', event => {
      event.stopPropagation();
      openWideDiff(entry, state);
    });
    state.expand = expand;
    body.append(state.box, expand);
    body.classList.add('ol-inline-diff-hidden');
    state.button.title = 'Show original change';
    state.button.removeAttribute('aria-busy');
    state.button.setAttribute('aria-pressed', 'true');
  }

  function activate(entry, state) {
    state.note?.remove();
    state.note = null;
    state.folded = [state.old, state.next].filter(text => expansionButton(text, 'show more'));
    if (state.folded.length) {
      state.button.title = 'Expanding change…';
      state.button.setAttribute('aria-busy', 'true');
      for (const text of state.folded) expansionButton(text, 'show more')?.click();
      state.timer = setTimeout(() => {
        if (!entry.isConnected || cards.get(entry) !== state) return;
        reset(state, true);
        state.note = document.createElement('div');
        state.note.className = 'ol-inline-diff-error';
        state.note.setAttribute('role', 'status');
        state.note.textContent = 'Could not expand the full change. Open Show more and try Diff again.';
        state.body.after(state.note);
      }, 2500);
    }
    showDiff(state);
  }

  const cards = new Map();
  function scan() {
    const panel = document.querySelector(panelSelector);
    const entries = new Set(panel?.querySelectorAll(entrySelector));
    for (const [entry, state] of cards) {
      const parts = entries.has(entry) && cardParts(entry);
      if (!parts || parts.body !== state.body || parts.old !== state.old || parts.next !== state.next || parts.pos !== state.pos) {
        reset(state);
        state.wrap.remove();
        cards.delete(entry);
      } else {
        state.actions = parts.actions;
        if (state.wrap.parentNode !== parts.actions) parts.actions.prepend(state.wrap);
        if (state.dialog?.open) {
          for (const action of state.dialog.querySelectorAll('footer button')) {
            const disabled = !nativeAction(parts.actions, action.textContent);
            if (action.disabled !== disabled) action.disabled = disabled;
          }
        }
        if (state.box && (state.oldText !== state.old.textContent || state.newText !== state.next.textContent || !state.box.isConnected)) {
          reset(state, true);
          activate(entry, state);
        } else if (state.folded) {
          showDiff(state);
        }
      }
    }
    for (const entry of entries) {
      if (cards.has(entry)) continue;
      const parts = cardParts(entry);
      if (!parts) continue;
      const wrap = document.createElement('div');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn ol-inline-diff-button';
      button.textContent = 'Diff';
      button.title = 'Show inline diff';
      button.setAttribute('aria-pressed', 'false');
      wrap.append(button);
      parts.actions.prepend(wrap);
      const state = { ...parts, wrap, button };
      cards.set(entry, state);
      stopCardKeys(button);
      button.addEventListener('click', event => {
        event.stopPropagation();
        if (state.box) reset(state, true);
        else if (!state.folded) activate(entry, state);
      });
      activate(entry, state);
    }
  }

  let frame = 0;
  function schedule() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; scan(); });
  }
  const observer = new MutationObserver(records => {
    if (records.some(record => {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      return target?.closest(panelSelector) || [...record.addedNodes, ...record.removedNodes].some(node =>
        node instanceof Element && (node.matches(panelSelector) || node.querySelector(panelSelector)));
    })) schedule();
  });
  observer.observe(document.body, {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['data-pos', 'disabled', 'aria-disabled']
  });
  scan();
})();
