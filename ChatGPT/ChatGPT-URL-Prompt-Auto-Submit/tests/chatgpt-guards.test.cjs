const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');

const source = readFileSync(join(__dirname, '../chatgpt-url-prompt-auto-submit.user.js'), 'utf8');

function harness({ query = 'new question', href, originalHref, draft = 'old question', hasButton = true, editor } = {}) {
    const location = new URL(href ?? 'https://chatgpt.com/?q=' + encodeURIComponent(query) + '&model=auto');
    let clock = 1000;
    let tick = null;
    const sent = [];
    const input = editor ?? { value: draft };
    input.closest = () => null;
    input.focus = () => {};
    const currentText = () => input.value ?? input.innerText;
    input.dispatchEvent = e => sent.push({ via: 'enter', text: currentText(), key: e.key });
    const button = {
        disabled: !hasButton,
        getAttribute: () => null,
        getClientRects: () => [{}],
        click: () => sent.push({ via: 'click', text: currentText() }),
    };

    vm.runInNewContext(source, {
        URL, location, window: { location },
        document: {
            querySelector(selector) {
                if (selector === '#prompt-textarea') return input;
                if (selector === '#composer-submit-button') return button;
                return null;
            },
        },
        performance: { getEntriesByType: () => [{ name: originalHref ?? location.href }] },
        history: { state: null, replaceState: (_, __, url) => { location.href = url; } },
        console: { log() {} },
        Date: { now: () => clock },
        KeyboardEvent: class { constructor(type, init) { Object.assign(this, { type }, init); } },
        setInterval: callback => { tick = callback; return 1; },
        clearInterval: () => { tick = null; },
    });

    return {
        input, location, sent, button,
        at(ms) { clock = 1000 + ms; tick?.(); },
        stopped: () => tick === null,
    };
}

test('waits for the exact new prompt, then clicks once and removes only prompt parameters', () => {
    const h = harness();
    assert.deepEqual(h.sent, []);
    h.at(600);
    assert.deepEqual(h.sent, []);
    assert.equal(h.location.searchParams.get('q'), 'new question');
    h.input.value = 'new question';
    h.at(800);
    h.at(1500);
    assert.deepEqual(h.sent, [{ via: 'click', text: 'new question' }]);
    assert.equal(h.location.searchParams.has('q'), false);
    assert.equal(h.location.searchParams.get('model'), 'auto');
});

test('a restored draft that never matches is preserved, even after the timeout', () => {
    const h = harness();
    h.at(5000);
    h.at(30200);
    assert.deepEqual(h.sent, []);
    assert.equal(h.input.value, 'old question');
    assert.equal(h.location.searchParams.get('q'), 'new question');
    assert.equal(h.stopped(), true);
    h.input.value = 'new question';
    h.at(31000);
    assert.deepEqual(h.sent, []);
});

test('does not accept a substring, different internal whitespace, or a different ZWJ sequence', () => {
    for (const [query, draft] of [
        ['new question', 'prefix new question'],
        ['new  question', 'new question'],
        ['👩‍💻', '👩💻'],
    ]) {
        const h = harness({ query, draft });
        assert.deepEqual(h.sent, []);
        h.at(6000);
        assert.deepEqual(h.sent, []);
    }
});

test('Enter fallback starts after the matching prompt and resets if the editor changes', () => {
    const h = harness({ hasButton: false });
    h.at(5000);
    assert.deepEqual(h.sent, []);
    h.input.value = 'new question';
    h.at(5200);
    h.at(8000);
    h.input.value = 'manual draft';
    h.at(8200);
    h.input.value = 'new question';
    h.at(8400);
    h.at(13200);
    assert.deepEqual(h.sent, []);
    h.at(13400);
    h.at(14000);
    assert.deepEqual(h.sent, [{ via: 'enter', text: 'new question', key: 'Enter' }]);
});

test('does not submit on existing conversation URLs, including navigation-timing fallback', () => {
    for (const path of ['/c/example', '/uc/example', '/g/example/c/other']) {
        const h = harness({ href: 'https://chatgpt.com' + path + '?q=old+question' });
        assert.deepEqual(h.sent, []);
        assert.equal(h.stopped(), true);
    }
    const h = harness({
        href: 'https://chatgpt.com/c/example',
        originalHref: 'https://chatgpt.com/?q=old+question',
    });
    assert.deepEqual(h.sent, []);
    assert.equal(h.stopped(), true);
});

test('stops if a pending homepage navigates to an existing conversation', () => {
    const h = harness();
    h.location.pathname = '/c/example';
    h.input.value = 'new question';
    h.at(200);
    assert.deepEqual(h.sent, []);
    assert.equal(h.stopped(), true);
});

test('matches a multiline textarea prompt from ?prompt with CRLF normalization', () => {
    const query = 'a + b\r\n  second line\r\n\r\nthird';
    const draft = 'a + b\n  second line\n\nthird';
    const h = harness({ href: 'https://chatgpt.com/?prompt=' + encodeURIComponent(query), draft });
    assert.deepEqual(h.sent, [{ via: 'click', text: draft }]);
    assert.equal(h.location.searchParams.has('prompt'), false);
});

test('matches ProseMirror paragraphs, including an empty placeholder paragraph', () => {
    const p = innerText => ({ nodeName: 'P', innerText, childNodes: [], firstChild: null });
    const empty = { nodeName: 'P', innerText: '\n', childNodes: [{ nodeName: 'BR' }], firstChild: { nodeName: 'BR' } };
    const paragraphs = [p('first'), empty, p('  last')];
    const innerText = 'first\n\n\n\n  last';
    const h = harness({
        query: 'first\n\n  last',
        editor: {
            classList: { contains: name => name === 'ProseMirror' },
            childNodes: paragraphs, children: paragraphs, innerText,
        },
    });
    assert.deepEqual(h.sent, [{ via: 'click', text: innerText }]);
});

test('matches a native prefill after ChatGPT removes q, using the original navigation URL', () => {
    const h = harness({
        href: 'https://chatgpt.com/?model=auto',
        originalHref: 'https://chatgpt.com/?q=new+question',
        draft: 'new question',
    });
    assert.deepEqual(h.sent, [{ via: 'click', text: 'new question' }]);
    assert.equal(h.location.searchParams.get('model'), 'auto');
});

test('without a URL prompt, a nonempty draft is not touched', () => {
    const h = harness({ href: 'https://chatgpt.com/' });
    assert.deepEqual(h.sent, []);
    assert.equal(h.input.value, 'old question');
    assert.equal(h.stopped(), true);
});
