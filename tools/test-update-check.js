'use strict';

const assert = require('assert');
const {
    findLatestWidgetRelease,
    isWidgetVersionNewer,
    parseWidgetVersion,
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
