import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const manifest=JSON.parse(await fs.readFile('manifest.json','utf8'));
const pkg=JSON.parse(await fs.readFile('package.json','utf8'));
const versions=JSON.parse(await fs.readFile('versions.json','utf8'));
assert.match(manifest.version,/^\d+\.\d+\.\d+$/);
assert.equal(manifest.version,pkg.version);
assert.equal(versions[manifest.version],manifest.minAppVersion);
assert.match(manifest.id,/^[a-z]+(?:-[a-z]+)*$/);
assert(!manifest.id.includes('obsidian') && !manifest.id.endsWith('plugin'));
assert.match(manifest.name,/^[A-Za-z0-9 +()-]+$/);
assert(manifest.description.length<=250 && manifest.description.endsWith('.'));
assert.equal(manifest.isDesktopOnly,true);
assert.deepEqual(JSON.parse(await fs.readFile('dist/manifest.json','utf8')),manifest);
const built=await fs.readFile('dist/main.js','utf8');
for(const path of ['LICENSE','THIRD_PARTY_NOTICES.txt']) {
 const notice=await fs.readFile(path,'utf8');
 assert(built.includes(notice.replaceAll('*/','* /')),`${path} missing from installed JavaScript`);
}
for(const text of ['The MindMap Team','Makoto Matsumoto','Takuji Nishimura'])assert(built.includes(text),`Missing attribution: ${text}`);
for(const path of ['README.md','PRIVACY.md','SECURITY.md','dist/styles.css'])assert((await fs.stat(path)).size>0);
assert(!/\/Users\/[^/\s]+\//.test(built), 'Personal absolute paths found in build');
execFileSync(process.execPath, ['scripts/check-build-policy.mjs', 'dist/main.js'], {stdio: 'inherit'});
console.log(`Release ${manifest.version}: manifest, installed license notices, privacy documents and assets verified.`);
