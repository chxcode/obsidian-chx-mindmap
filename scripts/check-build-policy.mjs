import fs from 'node:fs/promises';
import { assertBundlePolicy } from './build-policy.mjs';

const files = process.argv.slice(2);
if (!files.length) files.push('dist/main.js');
for (const filename of files) assertBundlePolicy(await fs.readFile(filename, 'utf8'), filename);
console.log(`Build policy verified: ${files.join(', ')}`);
