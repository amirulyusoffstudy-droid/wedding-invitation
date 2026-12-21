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
test('accepts a flat deployment API object returned by the runner CLI', () => {
  assert.equal(parseDeploymentResult(JSON.stringify({ readyState: 'READY', target: 'production', url: 'erni-amirul-abc123-amirulysoff.vercel.app' })), 'https://erni-amirul-abc123-amirulysoff.vercel.app');
});
test('accepts a wrapped ready deployment without an optional status envelope', () => {
  const result = validDeployment(); delete result.status;
  assert.equal(parseDeploymentResult(JSON.stringify(result)), 'https://erni-amirul-abc123-amirulysoff.vercel.app');
});
test('accepts a flat ready deployment using the state field', () => {
  assert.equal(parseDeploymentResult(JSON.stringify({ state: 'READY', target: 'production', url: 'https://erni-amirul-abc123-amirulysoff.vercel.app' })), 'https://erni-amirul-abc123-amirulysoff.vercel.app');
});
test('rejects a flat preview deployment', () => assert.throws(() => parseDeploymentResult(JSON.stringify({ readyState: 'READY', target: 'preview', url: 'erni-amirul-abc123-amirulysoff.vercel.app' }))));
test('rejects a flat deployment that is still building', () => assert.throws(() => parseDeploymentResult(JSON.stringify({ readyState: 'BUILDING', target: 'production', url: 'erni-amirul-abc123-amirulysoff.vercel.app' }))));
test('rejects a response carrying an error even if deployment fields look ready', () => {
  const result = validDeployment(); result.error = { code: 'deployment_failed' };
  assert.throws(() => parseDeploymentResult(JSON.stringify(result)));
});
test('rejects malformed JSON without echoing response content', () => assert.throws(() => parseDeploymentResult('not-json'), { message: 'Vercel deployment output was not valid JSON.' }));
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
