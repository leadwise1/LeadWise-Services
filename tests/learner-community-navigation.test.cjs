const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync('src/app/forum/community-entry.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function render({ signInError, requestError, canLink = false } = {}) {
  const calls = [];
  const output = {};
  const states = [false, canLink, false, ''];
  const jsx = (type, props) => ({ type, props });
  vm.runInNewContext(source, {
    exports: output,
    window: { location: { assign: url => calls.push(['navigate', url]) } },
    require(name) {
      switch (name) {
        case 'react': return { useEffect() {}, useState: () => [states.shift(), () => {}] };
        case 'react/jsx-runtime': return { jsx, jsxs: jsx };
        case 'firebase/auth': return {};
        case 'next/link': return { default: 'a' };
        case '@/lib/firebase': return { auth: {} };
        case '@/lib/learner-auth': return {
          unifiedOnboarding: true,
          signInLearner: async () => {
            calls.push(['signIn']);
            if (signInError) throw signInError;
          },
          learnerRequest: async (method, body) => {
            calls.push(['request', method, JSON.stringify(body)]);
            if (requestError) throw requestError;
            return { member: true };
          },
          learnerSignInError: error => error.message,
        };
        default: throw new Error('Unexpected dependency: ' + name);
      }
    },
  });
  const tree = output.default();
  const findButton = (node, label) => {
    if (Array.isArray(node)) return node.map(child => findButton(child, label)).find(Boolean);
    if (!node || typeof node !== 'object') return undefined;
    if (node.type === 'button' && node.props.children === label) return node.props.onClick;
    return findButton(node.props?.children, label);
  };
  return { calls, click: async label => {
    const handler = findButton(tree, label);
    assert.equal(typeof handler, 'function');
    await handler();
  }};
}

test('successful Google sign-in and community join land directly on free courses', async () => {
  const flow = render();
  await flow.click('Create account / Sign in with Google');
  assert.deepEqual(flow.calls, [['signIn'], ['request', 'POST', '{"joinCommunity":true}'], ['navigate', '/forum/courses']]);
});

test('failed Google sign-in cannot navigate or join the community', async () => {
  const flow = render({ signInError: new Error('sign-in failed') });
  await flow.click('Create account / Sign in with Google');
  assert.deepEqual(flow.calls, [['signIn']]);
});

test('failed community membership request cannot navigate', async () => {
  const flow = render({ requestError: new Error('membership failed') });
  await flow.click('Create account / Sign in with Google');
  assert.deepEqual(flow.calls, [['signIn'], ['request', 'POST', '{"joinCommunity":true}']]);
});

test('connecting an existing enrollment returns to free courses only after success', async () => {
  const flow = render({ canLink: true });
  await flow.click('Connect my existing enrollment');
  assert.deepEqual(flow.calls, [['request', 'POST', '{"claimExisting":true}'], ['navigate', '/forum/courses']]);
});
