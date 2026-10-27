import esbuild from 'esbuild';
await esbuild.build({entryPoints:['tests/browser-entry.ts'],bundle:true,platform:'browser',format:'iife',outfile:'tests/browser.js',loader:{'.woff':'dataurl','.woff2':'dataurl','.ttf':'dataurl'},define:{'process.env.NODE_ENV':'"production"'}});
