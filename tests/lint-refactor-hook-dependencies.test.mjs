import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as errorHandler from '../lib/error-handler.ts';

const require = createRequire(import.meta.url);

function hookHarness() {
    const slots = [];
    const effects = [];
    let cursor = 0;
    const unchanged = (before, after) => before && after && before.length === after.length && before.every((value, i) => Object.is(value, after[i]));
    const hooks = {
        useState(initial) {
            const index = cursor++;
            if (!slots[index]) {
                const slot = { value: typeof initial === 'function' ? initial() : initial };
                slot.set = update => { slot.value = typeof update === 'function' ? update(slot.value) : update; };
                slots[index] = slot;
            }
            return [slots[index].value, slots[index].set];
        },
        useRef(initial) {
            const index = cursor++;
            slots[index] ??= { current: initial };
            return slots[index];
        },
        useCallback(callback, deps) {
            const index = cursor++;
            if (!unchanged(slots[index]?.deps, deps)) slots[index] = { deps, callback };
            return slots[index].callback;
        },
        useEffect(callback, deps) {
            const index = cursor++;
            const previous = slots[index];
            if (unchanged(previous?.deps, deps)) return;
            slots[index] = { deps };
            effects.push(() => { previous?.cleanup?.(); slots[index].cleanup = callback(); });
        },
        useImperativeHandle() {},
        forwardRef: render => render,
    };
    return {
        hooks,
        render(component, connectRefs) {
            cursor = 0;
            const result = component();
            connectRefs?.(slots);
            effects.splice(0).forEach(effect => effect());
            return result;
        },
    };
}

function load(relative, imports, globals = {}) {
    const source = fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
    });
    const exports = {};
    vm.runInNewContext(outputText, {
        exports, console: { log() {}, error() {}, warn() {} }, setTimeout, clearTimeout,
        require: name => Object.hasOwn(imports, name) ? imports[name] : require(name),
        ...globals,
    });
    return exports;
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const json = data => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => data });

test('lecture list fetches once on mount and reloads exactly once after a successful save', async () => {
    const harness = hookHarness();
    let reads = 0;
    let writes = 0;
    const useApi = load('../lib/hooks/useApi.ts', {
        react: harness.hooks,
        '@/lib/client-authenticated-fetch': { authenticatedFetch: async (url, options) => {
            assert.equal(url, '/api/admin/lecture-list');
            if (options?.method === 'POST') {
                writes++;
                return json({ success: true, added: 1, total: 1 });
            }
            reads++;
            return json({ items: [{ id: 'lecture-1', createdAt: 'old', updatedAt: 'old', title: 'Fixture' }] });
        } },
    });
    const { useLectureList } = load('../lib/hooks/useLectureList.ts', { react: harness.hooks, './useApi': useApi });
    harness.render(useLectureList);
    await settle();
    const state = harness.render(useLectureList);
    assert.equal(reads, 1);
    assert.equal(state.items[0]._id, 'lecture-1');
    assert.equal(state.items[0].title, 'Fixture');
    assert.equal('updatedAt' in state.items[0], false);
    assert.equal('createdAt' in state.items[0], false);
    assert.equal((await state.saveItems([{ title: 'Fixture' }])).added, 1);
    harness.render(useLectureList);
    await settle();
    assert.equal(writes, 1);
    assert.equal(reads, 2);
});

test('user profile reload depends on user email, role and authentication readiness', async () => {
    const harness = hookHarness();
    let auth = { user: { email: 'first@example.test' }, role: 'user', loading: true };
    const calls = [];
    const { useUserProfile } = load('../lib/hooks/useUserProfile.ts', {
        react: harness.hooks,
        '@/components/AuthProvider': { useAuth: () => auth },
        '@/lib/client-user-info': { fetchSharedUserInfo: async url => {
            calls.push(url);
            return json(url.includes('instructor-status') ? { isInstructor: true } : { position: 'F1', hospital: 'Fixture' });
        } },
    });
    harness.render(useUserProfile);
    assert.equal(calls.length, 0);
    auth = { ...auth, loading: false };
    harness.render(useUserProfile);
    await settle();
    assert.equal(harness.render(useUserProfile).userInfo.position, 'F1');
    assert.equal(calls.length, 2);
    auth = { ...auth, user: { email: 'first@example.test' } };
    harness.render(useUserProfile);
    assert.equal(calls.length, 2);
    auth = { ...auth, user: { email: 'second@example.test' }, role: 'admin' };
    harness.render(useUserProfile);
    await settle();
    assert.equal(harness.render(useUserProfile).userInfo.isAdmin, true);
    assert.equal(calls.length, 4);
    assert.match(calls[2], /second%40example\.test/);
});

test('changing the video completion callback does not reset playback or duplicate its final save', async () => {
    const harness = hookHarness();
    const listeners = new Map();
    let pauses = 0;
    const video = {
        currentTime: 0, duration: 100, paused: false, ended: false, volume: 1,
        pause() { pauses++; },
        addEventListener: (name, listener) => listeners.set(name, listener),
        removeEventListener: (name, listener) => { if (listeners.get(name) === listener) listeners.delete(name); },
    };
    const eventTarget = { addEventListener() {}, removeEventListener() {} };
    const saves = [];
    const progressReads = [];
    const priorProgress = [];
    const { default: Player } = load('../components/viewers/CustomVideoPlayer.tsx', {
        react: harness.hooks,
        '@/lib/error-handler': errorHandler,
        '@/lib/learning-session': { getLearningAuthToken: async () => 'fixture-token' },
        '@/lib/hooks/useVideoWatchTime': { useVideoWatchTime: () => ({
            trackWatchTime() {}, markPlaybackStarted() {}, markPlaybackStopped() {},
            async saveFinalWatchTime(currentTime, duration) { saves.push([currentTime, duration]); },
            setPriorWatchedProgress(...args) { priorProgress.push(args); },
            thresholdReached: false, cumulativePercentage: 0,
        }) },
    }, { window: eventTarget, document: eventTarget, localStorage: { setItem() {} }, AbortController, URLSearchParams,
        fetch: async (url, options) => {
            progressReads.push(url);
            assert.match(url, /^\/api\/video\/watch-time\?/);
            assert.equal(options.method, 'GET');
            assert.equal(options.headers.Authorization, 'Bearer fixture-token');
            return json({ resumePosition: 0, watchedSegments: [], duration: 100, uniquePercentage: 0, alreadyCompleted: false });
        },
    });
    const base = { videoUrl: '/fixture.mp4', userEmail: 'learner@example.test', videoTitle: 'Fixture', category: 'Basic' };
    const callbacks = [];
    harness.render(() => Player({ ...base, onEnded: () => callbacks.push('old') }), slots => { slots[0].current = video; });
    assert.equal(pauses, 1);
    const ended = listeners.get('ended');
    video.currentTime = 82;
    harness.render(() => Player({ ...base, onEnded: () => callbacks.push('new') }));
    assert.equal(pauses, 1);
    assert.equal(video.currentTime, 82);
    assert.equal(listeners.get('ended'), ended);
    await settle();
    assert.equal(progressReads.length, 1);
    assert.deepEqual(priorProgress, [[[], 100, 0, false]]);
    video.currentTime = 100;
    await ended();
    assert.deepEqual(saves, [[100, 100]]);
    assert.deepEqual(callbacks, ['new']);
});

test('NVUGIB cases and both overview lectures require Proceed and track the original watch-time titles', async () => {
    for (const [kind, materialId, title, hasPreview] of [
        ['case', 'ESD_ulcer_01', 'ESD_ulcer_01', true],
        ['lecture', 'NVUGIB_overview', 'NVUGIB 총론 강의', true],
        ['lecture', 'Fundamentals_of_NVUGIB_Management', '내과전공의를 위한 NVUGIB Mx의 기초', false],
    ]) {
        const harness = hookHarness();
        const MainPlayer = () => null;
        const Document = () => null;
        let previewPaused = 0;
        const calls = [];
        const { default: Viewer } = load('../app/(public)/courses/[category]/components/NvugibLearningViewer.tsx', {
            react: harness.hooks,
            './FullScreenVideoPlayer': { default: MainPlayer },
            './EgdRichDocument': { default: Document },
            '@/lib/client-authenticated-fetch': { authenticatedFetch: async url => {
                calls.push(url);
                return json({ content: [{ text: 'Question' }], previewUrl: hasPreview ? '/before.mp4' : null, videoUrl: '/full.mp4' });
            } },
        }, { AbortController });
        const render = () => harness.render(() => Viewer({ kind, materialId, title, userEmail: 'learner@example.test', onClose() {} }),
            slots => { slots[0].current = hasPreview ? { pause() { previewPaused++; } } : null; });
        function find(node, predicate) {
            if (!node || typeof node !== 'object') return;
            if (predicate(node)) return node;
            for (const child of [node.props?.children].flat(Infinity)) {
                const found = find(child, predicate);
                if (found) return found;
            }
        }
        render();
        await settle();
        const ready = render();
        assert.deepEqual(calls, [`/api/nvugib-case?${kind}=${materialId}`]);
        const preview = find(ready, node => node.type === 'video');
        assert.equal(find(ready, node => node.type === Document).props.content[0].text, 'Question');
        if (hasPreview) {
            assert.equal(preview.props.src, '/before.mp4');
            assert.equal(preview.props.autoPlay, true);
            assert.equal(preview.props.loop, true);
            assert.equal(preview.props.muted, true);
        } else {
            assert.equal(preview, undefined);
        }
        assert.equal(find(ready, node => node.type === MainPlayer).props.autoPlay, false);
        assert.equal(find(ready, node => node.type === MainPlayer).props.userEmail, null);
        assert.ok(find(ready, node => node.props?.inert === true));
        find(ready, node => node.type === 'button' && node.props.children === '진행').props.onClick();
        const started = render();
        assert.equal(previewPaused, hasPreview ? 1 : 0);
        if (hasPreview) {
            const stoppedPreview = find(started, node => node.type === 'video');
            assert.equal(stoppedPreview.props.loop, false);
            assert.equal(stoppedPreview.props.autoPlay, false);
        }
        const main = find(started, node => node.type === MainPlayer);
        assert.equal(main.props.autoPlay, true);
        assert.equal(main.props.videoUrl, '/full.mp4');
        assert.equal(main.props.userEmail, 'learner@example.test');
        assert.equal(main.props.videoTitle, title);
        assert.equal(main.props.category, 'Advanced course for F1');
        assert.equal(main.props.completionMode, 'percentage');
        assert.equal(find(started, node => node.props?.inert === true), undefined);
    }
});
