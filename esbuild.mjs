import esbuild from 'esbuild';
import fs from 'node:fs/promises';
import { browserBuildPolicy } from './scripts/build-policy.mjs';
await fs.mkdir('dist', {recursive:true});
// Obsidian installs three release assets, so their JavaScript must carry notices.
const notices = await Promise.all(['LICENSE', 'THIRD_PARTY_NOTICES.txt'].map(path => fs.readFile(path, 'utf8')));
const licenseFooter = notices.map(text => '/*!\n' + text.replaceAll('*/', '* /') + '\n*/').join('\n');
const build=await esbuild.build({entryPoints:['src/main.ts'],bundle:true,external:['obsidian','electron'],platform:'browser',format:'cjs',target:'es2020',outfile:'dist/main.js',logLevel:'info',minify:false,metafile:true,footer:{js:licenseFooter},plugins:[browserBuildPolicy()],loader:{'.woff':'dataurl','.woff2':'dataurl','.ttf':'dataurl'},define:{'process.env.NODE_ENV':'"production"'}});
await fs.writeFile('build-meta.json',JSON.stringify(build.metafile,null,2));
await fs.copyFile('manifest.json','dist/manifest.json');
const vendorCSS=await fs.readFile('dist/main.css','utf8').catch(()=> '');
await fs.writeFile('dist/styles.css',vendorCSS+'\n'+await fs.readFile('styles.css','utf8'));
await fs.rm('dist/main.css',{force:true});
