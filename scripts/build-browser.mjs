import esbuild from 'esbuild';
import { browserBuildPolicy } from './build-policy.mjs';
await esbuild.build({entryPoints:['tests/browser-entry.ts'],bundle:true,platform:'browser',format:'iife',target:'es2020',outfile:'tests/browser.js',plugins:[browserBuildPolicy()],loader:{'.woff':'dataurl','.woff2':'dataurl','.ttf':'dataurl'},define:{'process.env.NODE_ENV':'"production"'}});
