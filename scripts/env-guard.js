#!/usr/bin/env node
'use strict';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const SAFE_ENV_NAMES = new Set(['dev', 'development', 'stage', 'staging', 'qa', 'test', 'testing', 'demo', 'local', 'localhost']);
const PROD_ENV_NAMES = new Set(['prod', 'production', 'live']);
const NON_PROD_HOST_LABELS = new Set(['dev', 'stage', 'staging', 'qa', 'test', 'testing', 'demo', 'sandbox', 'preview', 'local', 'localhost']);
const PROD_HOST_LABELS = new Set(['prod', 'production', 'live']);
const SENSITIVE_QUERY_KEYS = new Set(['token', 'api_key', 'apikey', 'key', 'password', 'pwd', 'secret', 'auth', 'access_token']);

function isLoopbackHost(hostname) {
  const h = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

function classifyEnvironment(parsedUrl, envName = '') {
  const normalizedEnv = String(envName || '').trim().toLowerCase();
  const hostname = parsedUrl.hostname.toLowerCase();

  if (PROD_ENV_NAMES.has(normalizedEnv)) {
    return 'prod';
  }
  if (isLoopbackHost(hostname)) {
    return 'local';
  }

  const hostLabels = hostname.split(/[.-]+/).filter(Boolean);
  if (hostLabels.some((label) => NON_PROD_HOST_LABELS.has(label))) {
    return normalizedEnv && SAFE_ENV_NAMES.has(normalizedEnv) ? normalizedEnv : 'non-prod';
  }
  if (hostLabels.some((label) => PROD_HOST_LABELS.has(label))) {
    return 'prod';
  }
  if (SAFE_ENV_NAMES.has(normalizedEnv)) {
    return normalizedEnv;
  }
  // Unknown external host defaults to "unknown" (treated cautiously on writes)
  return 'unknown';
}

function maskSecrets(text, secretValues = []) {
  let out = String(text ?? '');
  for (const secret of secretValues) {
    if (typeof secret === 'string' && secret.length >= 3) {
      out = out.split(secret).join('***REDACTED***');
    }
  }
  // Mask common URL query secrets
  out = out.replace(/([?&](?:token|api_key|apikey|key|password|pwd|secret|auth|access_token)=)([^&#\s]+)/gi, '$1***REDACTED***');
  return out;
}

function evaluateEnvironment({ url, env = '', mode = 'read', allowProd = false, confirmProd = false } = {}) {
  const reasons = [];
  const normalizedMode = String(mode || 'read').trim().toLowerCase();

  if (normalizedMode !== 'read' && normalizedMode !== 'write') {
    return { ok: false, allowed: false, classification: 'invalid', mode: normalizedMode, reasons: [`Invalid mode "${mode}". Use "read" or "write".`] };
  }

  if (!url || typeof url !== 'string' || !url.trim()) {
    return { ok: false, allowed: false, classification: 'invalid', mode: normalizedMode, reasons: ['Target URL is required.'] };
  }

  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return { ok: false, allowed: false, classification: 'invalid', mode: normalizedMode, reasons: [`Invalid URL: ${maskSecrets(url)}`] };
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return { ok: false, allowed: false, classification: 'invalid', mode: normalizedMode, reasons: [`Blocked protocol "${parsed.protocol}". Only http: and https: are allowed.`] };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, allowed: false, classification: 'invalid', mode: normalizedMode, reasons: ['Credentials embedded in URL are forbidden. Use .env variables instead.'] };
  }

  const warnings = [];
  for (const [key] of parsed.searchParams) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      warnings.push(`URL query parameter "${key}" may contain a secret; it will be redacted in logs.`);
    }
  }

  const classification = classifyEnvironment(parsed, env);

  if (classification === 'prod' && normalizedMode === 'write') {
    if (allowProd && confirmProd) {
      warnings.push('Explicit production write override enabled (--allow-prod --confirm-prod).');
      return { ok: true, allowed: true, classification, mode: normalizedMode, safeUrl: maskSecrets(parsed.toString()), warnings, reasons };
    }
    reasons.push('Write/mutating actions on production are blocked by default. Use dev/stage, or pass BOTH --allow-prod and --confirm-prod explicitly.');
    return { ok: false, allowed: false, classification, mode: normalizedMode, safeUrl: maskSecrets(parsed.toString()), warnings, reasons };
  }

  if (classification === 'unknown' && normalizedMode === 'write' && !(allowProd && confirmProd)) {
    reasons.push('Target host environment is unknown. Set --env dev|stage|demo|test, or explicitly approve with --allow-prod --confirm-prod.');
    return { ok: false, allowed: false, classification, mode: normalizedMode, safeUrl: maskSecrets(parsed.toString()), warnings, reasons };
  }

  return {
    ok: true,
    allowed: true,
    classification,
    mode: normalizedMode,
    safeUrl: maskSecrets(parsed.toString()),
    warnings,
    reasons,
  };
}

function parseCliArgs(argv) {
  const args = { url: '', env: process.env.TEST_ENV || '', mode: 'read', allowProd: false, confirmProd: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--url') args.url = argv[++i] || '';
    else if (token === '--env') args.env = argv[++i] || '';
    else if (token === '--mode') args.mode = argv[++i] || '';
    else if (token === '--allow-prod') args.allowProd = true;
    else if (token === '--confirm-prod') args.confirmProd = true;
    else if (token === '--json') args.json = true;
  }
  return args;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const result = evaluateEnvironment(opts);
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.allowed) {
    console.log(`ALLOW [${result.classification}/${result.mode}] ${result.safeUrl}`);
    for (const w of result.warnings || []) console.log(`  WARN: ${w}`);
  } else {
    console.log(`BLOCK [${result.classification}/${result.mode}] ${result.safeUrl || opts.url}`);
    for (const r of result.reasons) console.log(`  ERROR: ${r}`);
  }
  process.exit(result.allowed ? 0 : 1);
}

if (require.main === module) {
  main();
}

module.exports = { evaluateEnvironment, classifyEnvironment, maskSecrets, isLoopbackHost };
