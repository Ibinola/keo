import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, parseStrictJson, KeoError } from '../src/index';

const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as KeoError).code;
  }
  return null;
};

test('keys that normalise to the same text are rejected at every level', () => {
  assert.ok(code(() => canonicalJson({ é: 1, é: 2 })));
  assert.ok(code(() => canonicalJson({ a: { é: 1, é: 2 } })));
  assert.ok(code(() => canonicalJson({ a: [{ b: { é: 1, é: 2 } }] })));
  assert.ok(code(() => parseStrictJson('{"é":1,"é":2}')));
  assert.ok(code(() => parseStrictJson('{"a":1,"a":2}')));
  assert.ok(code(() => parseStrictJson('{"x":{"a":1,"\\u0061":2}}'))); // escapes do not hide a duplicate
});

test('keys are normalised before sorting; equivalent orderings and spellings agree', () => {
  assert.equal(canonicalJson({ b: 1, a: 2 }), canonicalJson({ a: 2, b: 1 }));
  assert.equal(canonicalJson({ é: 1 }), canonicalJson({ é: 1 }));
  assert.equal(canonicalJson({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(
    canonicalJson({ n: 'Ọmọ Ọlá 🎉', t: 'Café' }),
    canonicalJson({ t: 'Café', n: 'Ọmọ Ọlá 🎉' }),
  );
});

test('dangerous keys stay ordinary data and pollute nothing', () => {
  const parsed = parseStrictJson('{"__proto__":{"polluted":"yes"},"constructor":1}') as Record<
    string,
    unknown
  >;
  assert.equal(canonicalJson(parsed), '{"__proto__":{"polluted":"yes"},"constructor":1}');
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(canonicalJson(JSON.parse('{"__proto__":{"a":1}}')), '{"__proto__":{"a":1}}');
});

test('ambiguous input is refused; valid intents keep their representation', () => {
  for (const bad of ['{"a":1,}', "{'a':1}", '{"a":1} x', '', '{"a":01}', '{"a":"\u0001"}'])
    assert.ok(
      code(() => parseStrictJson(bad)),
      bad,
    );
  assert.ok(code(() => canonicalJson({ a: new Date() })));
  assert.ok(code(() => canonicalJson({ a: 1.5 })));
  assert.ok(code(() => canonicalJson({ a: '\ud800' })));
  assert.equal(
    canonicalJson(parseStrictJson('{ "to": "C1", "amount": "100" }')),
    '{"amount":"100","to":"C1"}',
  );
  assert.equal(
    canonicalJson({ amount: '100', to: 'C1', skip: undefined }),
    '{"amount":"100","to":"C1"}',
  );
});
