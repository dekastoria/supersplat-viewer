import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { initXrControls } from '../src/ui/xr-controls.ts';

test('the standalone tour hides the native Info button through createViewer', async () => {
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    const script = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].at(-1)?.[1];
    assert.ok(script);
    let options;
    await vm.runInNewContext(script.replace("import { createViewer } from './index.js';", ''), {
        window: { sse: { options: {}, settings: {} } },
        document: { body: {} },
        createViewer: async (value) => {
            options = value;
        }
    });
    assert.equal(options.onInfo, false);
});

test('native AR/VR stay hidden and ignore clicks even when a browser supports both modes', () => {
    const listeners = new Map();
    const elements = new Map();
    const root = {
        querySelector(selector) {
            const classes = new Set(['sse-hidden']);
            const el = {
                classList: {
                    contains: (name) => classes.has(name),
                    toggle: (name, show) => (show ? classes.add(name) : classes.delete(name))
                },
                addEventListener(name, handler) {
                    listeners.set(`${selector}:${name}`, handler);
                }
            };
            elements.set(selector, el);
            return el;
        }
    };
    const state = { hasAR: true, hasVR: true, canStartAR: true, canStartVR: true, loaded: true, xrMode: null };
    const started = [];
    initXrControls(
        {
            state,
            events: { on: () => undefined },
            startXR: async (mode) => {
                started.push(mode);
            }
        },
        root
    );
    for (const selector of ['.sse-arMode', '.sse-vrMode']) {
        listeners.get(`${selector}:click`)?.();
        assert.ok(elements.get(selector)?.classList.contains('sse-hidden'), `${selector} was revealed`);
    }
    assert.deepEqual(started, []);
});

test('desktop and touch annotation arrows remain responsive in the built CSS', () => {
    const css = readFileSync(new URL('../public/index.css', import.meta.url), 'utf8');
    assert.match(css, /\.sse-annotationNav\.sse-desktop > button \{[^}]*width: clamp\(30px, 8vw, 34px\)/);
    assert.match(css, /\.sse-annotationNav\.sse-desktop > \.sse-annotationInfo \{[^}]*max-width: calc\(100vw - 84px\)/);
    assert.match(
        css,
        /\.sse-annotationNav\.sse-touch > button \{[^}]*width: clamp\(40px, 11vw, 44px\)[^}]*height: clamp\(56px, 20vw, 80px\)/
    );
    assert.match(css, /\.sse-annotationNav > button > svg \{[^}]*width: clamp\(16px, 5vw, 20px\)/);
});
