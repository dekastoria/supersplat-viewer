import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { renderViewerHtml } from '../dist/index.js';

const source = new URL('../src/', import.meta.url);
const languages = new URL('locales/', source);
const keys = JSON.parse(readFileSync(new URL('en.json', languages)));

test('Indonesian native dictionary covers every current English key', () => {
    const file = new URL('id.json', languages);
    assert.ok(existsSync(file), 'Indonesian native dictionary is missing');
    const id = JSON.parse(readFileSync(file));
    assert.deepEqual(Object.keys(id).sort(), Object.keys(keys).sort());
    assert.ok(Object.values(id).every((value) => typeof value === 'string' && value.trim()));
});

test('native viewer buttons have names from visible or accessible localized text', () => {
    const markup = readFileSync(new URL('ui.html', source), 'utf8');
    for (const [button] of markup.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)) {
        assert.match(button, /data-i18n(?:-aria-label)?="[^"]+"/, button.split('>')[0]);
        for (const [, key] of button.matchAll(/data-i18n(?:-aria-label)?="([^"]+)"/g)) {
            assert.ok(keys[key], `No English text for ${key}`);
        }
    }
});

const element = (selector) => ({
    dataset: {},
    attributes: {},
    textContent: '',
    setAttribute(key, value) {
        this.attributes[key] = value;
    },
    classList: new Set(),
    selector
});

// Execute the complete rendered module and bootstrap against a minimal DOM boundary, stopping
// at the failed settings request (before the engine would need a real graphics context).
function startup(lang, preferences) {
    const html = renderViewerHtml({ inlineJs: true });
    const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    const entries = new Map();
    const attributes = new Map();
    const root = {
        set innerHTML(markup) {
            for (const [, selector, attr, text] of markup.matchAll(
                /<(?:div|button) class="(sse-\w+)[^"]*"([^>]*)>([^<]*)/g
            )) {
                const el = element(selector);
                el.textContent = text.trim();
                el.classList.remove = el.classList.delete;
                const key = attr.match(/data-i18n-aria-label="([^"]+)"/)?.[1];
                if (key) {
                    attrsFor('data-i18n-aria-label').push(el);
                    el.dataset.i18nAriaLabel = key;
                }
                entries.set(`.${selector}`, el);
            }
        },
        querySelector: (selector) => entries.get(selector),
        querySelectorAll: (selector) => attrsFor(selector.slice(1, -1))
    };
    function attrsFor(key) {
        if (!attributes.has(key)) attributes.set(key, []);
        return attributes.get(key);
    }
    const diagnostic = new Error('settings fixture failure');
    const errors = [];
    const serveSettings = {
        then(_resolve, reject) {
            reject(diagnostic);
        }
    };
    const window = { sse: { options: { lang, contentUrl: './lod-meta.json' }, settings: serveSettings } };
    const context = vm.createContext({
        window,
        document: { createElement: () => root, body: { appendChild: () => root } },
        location: { href: 'https://viewer.test/index.html' },
        navigator: { languages: preferences, language: preferences[0], userAgent: 'test' },
        console: {
            log: () => undefined,
            error(error) {
                errors.push(error);
            }
        },
        setTimeout,
        clearTimeout,
        performance,
        TextDecoder,
        TextEncoder,
        URL
    });
    // Remove only ESM-only syntax; keep the viewer code and the compiled bootstrap call intact.
    const result = vm.runInContext(
        scripts
            .at(-1)
            .replace(/^export \{[^\n]+\};$/gm, '')
            .replaceAll('import.meta.url', "'https://viewer.test/index.js'"),
        context
    );
    return { result, root, entries, errors, diagnostic };
}

for (const [name, lang, preferences, expectedLang, settings, message] of [
    [
        'explicit English overrides Indonesian',
        'en',
        ['id-ID', 'fr-FR'],
        'en',
        'Settings',
        'The tour could not be loaded. Reload the page to try again.'
    ],
    [
        'explicit Indonesian overrides English',
        'id',
        ['en-US'],
        'id',
        'Pengaturan',
        'Tur gagal dimuat. Muat ulang halaman untuk mencoba lagi.'
    ],
    [
        'browser Indonesian is used without explicit language',
        undefined,
        ['id-ID', 'en-US'],
        'id',
        'Pengaturan',
        'Tur gagal dimuat. Muat ulang halaman untuk mencoba lagi.'
    ]
]) {
    test(`inline viewer: ${name} before settings settle`, async () => {
        const { result, root, entries, errors, diagnostic } = startup(lang, preferences);
        // Catch the raw startup promise on the unpatched baseline so RED fails for missing UI,
        // not because the test runner saw an unhandled fixture rejection.
        const complete = Promise.resolve(result).catch(() => undefined);
        assert.equal(root.lang, expectedLang);
        assert.equal(entries.get('.sse-settings').attributes['aria-label'], settings);
        assert.equal(entries.get('.sse-loadingText').textContent, '0%');
        await complete;
        assert.equal(entries.get('.sse-loadingText').textContent, message);
        assert.equal(entries.get('.sse-loadingText').attributes.role, 'alert');
        assert.ok(entries.get('.sse-loadingBar').classList.has('sse-hidden'));
        assert.deepEqual(errors, [diagnostic]);
    });
}
