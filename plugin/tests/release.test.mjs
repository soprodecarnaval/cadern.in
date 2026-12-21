import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

// /plugin downloads the GitHub Release that release-plugin.yaml publishes for
// the version in the QML, so a version bump must update these links too.
test('the download page links to the release of the declared version', () => {
  const version = read('../caderninhoFormatter.qml').match(/version:\s*"([^"]+)"/)[1];
  const links = [...read('../../public/plugin/index.html').matchAll(/href="([^"]*caderninhoFormatter[^"]*\.zip)"/g)]
    .map((match) => match[1]);
  const expected = 'https://github.com/soprodecarnaval/cadern.in/releases/download/' +
    `plugin-v${version}/caderninhoFormatter-${version}.zip`;
  assert.ok(links.length > 0);
  assert.deepEqual(links, links.map(() => expected));
});
