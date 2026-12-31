const path = require('node:path');
const { registerHooks } = require('node:module');
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) return nextResolve(path.join(process.cwd(),'src',specifier.slice(2)+'.ts'),context);
  return nextResolve(specifier,context);
}});
