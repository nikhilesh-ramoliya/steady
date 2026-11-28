// Entry point so that `node --test tests/` works on Node versions that treat the
// argument as a module path (Node 22+) as well as ones that scan the directory.
// Node versions that scan the directory run logic.test.mjs directly; this file
// then only re-imports it (the module is cached, so tests are not duplicated).
import './logic.test.mjs';
