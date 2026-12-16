'use strict';

const assert = require('assert');
const {
    findLatestWidgetRelease,
    isWidgetVersionNewer,
    parseWidgetVersion,
    startWidgetUpdateCheck,
    widgetReleaseUrl,
} = require('../common/update-check');

assert.deepStrictEqual(parseWidgetVersion('v1.2.3'), [1, 2, 3]);
assert.strictEqual(parseWidgetVersion('1.2beta'), null);
assert.strictEqual(isWidgetVersionNewer('1.10.0', '1.9.9'), true);
assert.strictEqual(isWidgetVersionNewer('1.2', '1.2.0'), false);
assert.strictEqual(isWidgetVersionNewer('not-a-version', '1.2.0'), false);
assert.strictEqual(findLatestWidgetRelease([
    { tag_name: 'XE-Widget-v1.2.0' },
    { tag_name: 'XE-Widget-v2.0.0', prerelease: true },
    { tag_name: 'Other-v9.0.0' },
    { tag_name: 'XE-Widget-v1.10.0' },
], 'XE-Widget-v'), '1.10.0');
assert.strictEqual(
    widgetReleaseUrl('XE-Player-for-Spotify-v', '1.2.3'),
    'https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/XE-Player-for-Spotify-v1.2.3'
);

const originalGlobals = {
    document: global.document,
    localStorage: global.localStorage,
    setTimeout: global.setTimeout,
    setInterval: global.setInterval,
};
try {
    const notice = {
        hidden: true,
        removeAttribute(name) { delete this[name]; },
    };
    let cache = { latest: '1.3.0', checkedAt: Date.now() };
    const delays = [];
    global.document = { getElementById: () => notice };
    global.localStorage = { getItem: () => JSON.stringify(cache) };
    global.setTimeout = (fn, delay) => delays.push(delay);
    global.setInterval = (fn, delay) => delays.push(delay);

    const config = { version: '1.2.0', tagPrefix: 'XE-Widget-v', storageKey: 'test' };
    startWidgetUpdateCheck(config);
    assert.strictEqual(notice.hidden, false);
    assert.strictEqual(notice.textContent, 'Update available: v1.3.0');
    assert.strictEqual(notice.href, widgetReleaseUrl(config.tagPrefix, '1.3.0'));
    assert.deepStrictEqual(delays, [5000, 30 * 60 * 1000]);

    cache = { latest: '1.2.0' };
    startWidgetUpdateCheck(config);
    assert.strictEqual(notice.hidden, true);
    assert.strictEqual(notice.href, undefined);
} finally {
    Object.assign(global, originalGlobals);
}
