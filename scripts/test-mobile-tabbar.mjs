import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the phone menu bar stays fixed to the bottom: no later rule changes its position', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const positions = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector]) => selector.split(',').some((s) => s.trim() === '.mobile-tabbar'))
    .flatMap(([, , body]) => [...body.matchAll(/(?:^|;)\s*position:\s*([\w-]+)/g)].map((m) => m[1]));
  assert.deepEqual(positions, ['fixed']);
});
