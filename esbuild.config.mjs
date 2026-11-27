import {build} from 'esbuild';
import {mkdir, copyFile, readFile} from 'node:fs/promises';
await mkdir('dist/carddesk', {recursive:true});
const notices=await readFile('THIRD_PARTY_NOTICES.md','utf8');
await build({banner:{js:'/*!\n'+notices+'\n*/'},entryPoints:['src/main.ts'], bundle:true, loader:{'.md':'text'}, external:['obsidian','node:*'], format:'cjs', platform:'node', target:'es2020', outfile:'dist/carddesk/main.js'});
for (const name of ['manifest.json','styles.css']) await copyFile(name, `dist/carddesk/${name}`);
