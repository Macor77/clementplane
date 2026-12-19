import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const here=fileURLToPath(new URL('.',import.meta.url));
export async function buildPhone(mode='all'){
  assert.ok(['all','thumbnail'].includes(mode));
  const thumbnail=mode==='thumbnail';
  const local=resolve(here,'fixture.js');
  const app=await build({entryPoints:[resolve(here,thumbnail?'thumbnail.jsx':'phone.jsx')],bundle:true,write:false,
    target:['chrome100','safari15.4'],format:'iife',jsx:'automatic',minify:true,metafile:true,
    legalComments:'none',define:{'process.env.NODE_ENV':'"production"'},
    plugins:[{name:'phone-only',setup(b){
      b.onResolve({filter:/^(\.\.\/lib\/supabaseClient|\.\/config)$/},args=>{
        if(args.importer.endsWith('/billing/usePilotAccess.js'))return {path:local};
      });
    }}]});
  const inputs=Object.keys(app.metafile.inputs);
  assert.ok(!inputs.some(p=>/supabaseClient|@supabase|billing\/config\.js/.test(p)));
  for(const name of ['PilotScreen.jsx','usePilotAccess.js','pilotSession.js',...(thumbnail?[]:['useBillingSignal.js','forms.jsx'])])
    assert.ok(inputs.some(p=>p.endsWith('/billing/'+name)));
  const script=app.outputFiles[0].text;
  assert.doesNotMatch(script,/<\/script|\bfetch\(|localStorage|sessionStorage|XMLHttpRequest|sendBeacon/i);
  const css=await readFile(resolve(here,'phone.css'),'utf8')+
    (thumbnail?await readFile(resolve(here,'thumbnail.css'),'utf8'):'');
  const symbol=await readFile(resolve(here,'../../../public/brand/clementplane-symbol.svg'));
  const license=await readFile(resolve(here,'../../../node_modules/react/LICENSE'),'utf8');
  assert.doesNotMatch(license,/-->/);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Clementplane · ${thumbnail?'Miniature V2':'Essai sur téléphone'}</title><style>${css}</style></head>
<body><header><div><img alt="" width="34" height="34" src="data:image/svg+xml;base64,${symbol.toString('base64')}"><b>Clementplane</b></div><span>Essai privé</span></header>
<div id="root"><main><h1>Test sur téléphone</h1><p>Si ce message reste affiché, télécharge le fichier et ouvre-le dans un navigateur qui exécute JavaScript. L’aperçu seul ne lance pas le test.</p></main></div>
<!-- React, React DOM, Scheduler
${license}-->
<script>${script}</script></body></html>`;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  await writeFile(process.argv[2],await buildPhone(process.argv[3]),{flag:'wx'});
