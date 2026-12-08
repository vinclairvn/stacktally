#!/usr/bin/env node
// stacktally entry point. It checks the Node version first and only then loads the CLI (src/cli.js), so an old Node prints this message
// instead of a syntax error from a file it cannot parse. Keep this file in old syntax (var, no static import) up to the check.
var major = parseInt(String(process.versions.node).split('.')[0], 10);
if (!(major >= 22)) {
  console.error('stacktally needs Node.js 22 or newer. This computer has Node.js ' + process.versions.node + '. Download it from https://nodejs.org');
  console.error('stacktally c\u1EA7n Node.js 22 tr\u1EDF l\xEAn. M\u00E1y n\u00E0y \u0111ang c\xF3 Node.js ' + process.versions.node + '. T\u1EA3i b\u1EA3n m\u1EDBi t\u1EA1i https://nodejs.org');
  process.exitCode = 1;
} else {
  import('../src/cli.js').catch(function (e) { console.error(e && e.message ? e.message : e); process.exitCode = 1; });
}
