import { cp, rm } from 'node:fs/promises';
const source = new URL('../docs-site/build/', import.meta.url);
const target = new URL('../dist/client/docs/', import.meta.url);
await rm(target, { recursive: true, force: true });
await cp(source, target, { recursive: true });
