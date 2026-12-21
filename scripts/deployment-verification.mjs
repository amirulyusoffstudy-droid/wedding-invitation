import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const productionHost = 'erni-amirul.vercel.app';
const deploymentHost = /^erni-amirul-[a-z0-9]+-amirulysoff\.vercel\.app$/;

function allowedUrl(value) {
  const url = new URL(value);
  assert.equal(url.protocol, 'https:', 'Deployment URL must use HTTPS.');
  assert.ok(!url.username && !url.password && !url.port, 'Unexpected URL credentials or port.');
  assert.ok(url.hostname === productionHost || deploymentHost.test(url.hostname), 'Unexpected deployment host.');
  return url;
}

export function parseDeploymentResult(raw) {
  let result;
  try { result = JSON.parse(raw); }
  catch { throw new Error('Vercel deployment output was not valid JSON.'); }
  assert.ok(result && typeof result === 'object' && !Array.isArray(result), 'Unexpected deployment response.');
  assert.ok(!result.error, 'Vercel reported a deployment error.');
  if (result.status !== undefined) assert.equal(result.status, 'ok', 'Vercel deployment did not succeed.');

  // CLI JSON can wrap the deployment or return the deployment API object directly.
  const deployment = result.deployment ?? result;
  assert.equal(deployment.readyState ?? deployment.state, 'READY', 'Deployment is not ready.');
  assert.equal(deployment.environment ?? deployment.target, 'production', 'Expected a production deployment.');
  assert.equal(typeof deployment.url, 'string', 'Deployment URL missing.');
  const value = deployment.url.startsWith('https://') ? deployment.url : `https://${deployment.url}`;
  const url = allowedUrl(value);
  assert.ok(deploymentHost.test(url.hostname), 'Expected the unique deployment URL.');
  return url.origin;
}

function assets(html) {
  return [...new Set([...html.matchAll(/\/assets\/[^\s"'<>]+\.(?:js|css)(?=["'])/g)].map(match => match[0]))].sort();
}

export function verifyHomepage(actual, reference) {
  assert.match(actual, /<div\b[^>]*\bid=["']root["']/, 'Application root missing; possible error or authentication page.');
  const expected = assets(reference);
  assert.ok(expected.some(path => path.endsWith('.js')) && expected.some(path => path.endsWith('.css')), 'Build reference is missing JS or CSS assets.');
  assert.deepEqual(assets(actual), expected, 'Live asset versions do not match the verified build.');
}

async function verifyUrl(value, reference) {
  const url = allowedUrl(value);
  let failure;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error', cache: 'no-store' });
      assert.equal(response.status, 200, 'Homepage did not return HTTP 200.');
      verifyHomepage(await response.text(), reference);
      return;
    } catch (error) {
      failure = error;
      if (attempt < 4) await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
  throw failure;
}

async function main() {
  const [command, referencePath, source, value] = process.argv.slice(2);
  if (command === 'deployment') {
    console.log(parseDeploymentResult(await readFile(referencePath, 'utf8')));
  } else if (command === 'homepage' && (source === '--file' || source === '--url') && value) {
    const reference = await readFile(referencePath, 'utf8');
    if (source === '--file') verifyHomepage(await readFile(value, 'utf8'), reference);
    else await verifyUrl(value, reference);
    console.log('Homepage HTTP/content checks match the verified build.');
  } else {
    throw new Error('Use deployment <json-file> or homepage <reference-html> <--file|--url> <source>.');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
