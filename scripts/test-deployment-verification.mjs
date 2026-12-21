import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDeploymentResult, verifyHomepage } from './deployment-verification.mjs';

const validDeployment = () => ({ status: 'ok', deployment: {
  readyState: 'READY', environment: 'production', url: 'https://erni-amirul-abc123-amirulysoff.vercel.app',
} });
const page = '<html><head><script src="/assets/index-abc.js"></script><link href="/assets/index-def.css" rel="stylesheet"></head><body><div id="root"></div></body></html>';

test('accepts a ready production deployment from the intended project', () => {
  assert.equal(parseDeploymentResult(JSON.stringify(validDeployment())), 'https://erni-amirul-abc123-amirulysoff.vercel.app');
});
for (const [field, value] of [['readyState', 'ERROR'], ['environment', 'preview'], ['url', 'https://example.com'], ['url', 'http://erni-amirul-abc123-amirulysoff.vercel.app'], ['url', 'https://erni-amirul.vercel.app']]) {
  test(`rejects unexpected deployment ${field}: ${value}`, () => {
    const result = validDeployment();
    result.deployment[field] = value;
    assert.throws(() => parseDeploymentResult(JSON.stringify(result)));
  });
}
test('rejects a failed result even with a ready deployment object', () => {
  const result = validDeployment(); result.status = 'error';
  assert.throws(() => parseDeploymentResult(JSON.stringify(result)));
});
test('accepts homepage matching the current build', () => assert.doesNotThrow(() => verifyHomepage(page, page)));
test('rejects an authentication or error page', () => assert.throws(() => verifyHomepage('<html>Authentication required</html>', page)));
test('rejects an older JavaScript version', () => assert.throws(() => verifyHomepage(page.replace('index-abc.js', 'index-old.js'), page)));
test('rejects missing stylesheet', () => assert.throws(() => verifyHomepage(page.replace('/assets/index-def.css', '/missing.css'), page)));
test('rejects incomplete build reference', () => assert.throws(() => verifyHomepage(page, '<div id="root"></div>')));
