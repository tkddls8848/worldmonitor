import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveLanguageTag } from '../src/shared/language-tags.ts';

/**
 * SUPPORTED_LANGUAGES, read out of src/services/i18n.ts: the module evaluates
 * `import.meta.glob` at load time, so it cannot be imported outside Vite. A
 * private copy here would keep passing after the app stopped shipping a code.
 */
function readSupportedLanguages(): string[] {
  const source = readFileSync(
    fileURLToPath(new URL('../src/services/i18n.ts', import.meta.url)),
    'utf8',
  );
  const block = source.match(/const\s+SUPPORTED_LANGUAGES\s*=\s*\[([\s\S]*?)\]\s*as const/);
  if (!block) throw new Error('could not read SUPPORTED_LANGUAGES from src/services/i18n.ts');
  return [...block[1]!.matchAll(/'([^']+)'/g)].map((match) => match[1]!);
}

const SUPPORTED = new Set(readSupportedLanguages());

const resolve = (tag: string): string => resolveLanguageTag(tag, SUPPORTED);

describe('resolveLanguageTag', () => {
  it('resolves against the shipped English and Korean registry', () => {
    assert.deepEqual([...SUPPORTED].sort(), ['en', 'ko']);
  });

  it('strips region, script and extension subtags from supported base languages', () => {
    assert.equal(resolve('en-US'), 'en');
    assert.equal(resolve('ko-KR'), 'ko');
    assert.equal(resolve('KO-kr'), 'ko');
    assert.equal(resolve('ko-Kore-KR'), 'ko');
    assert.equal(resolve('ko-KR-u-ca-dangi'), 'ko');
  });

  it('accepts the POSIX underscore spelling', () => {
    assert.equal(resolve('ko_KR'), 'ko');
    assert.equal(resolve('en_GB'), 'en');
  });

  it('passes through bare supported codes', () => {
    assert.equal(resolve('en'), 'en');
    assert.equal(resolve('ko'), 'ko');
  });

  it('falls back to en for unsupported and malformed input', () => {
    for (const tag of ['ja', 'zh-TW', 'fr-FR', 'xx', 'klingon-KL', '', '-']) {
      assert.equal(resolve(tag), 'en', tag);
    }
  });
});
