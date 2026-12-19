// Local preview only. No plugin is installed in the deployed application.
import {preview} from 'vite';
import {PostgrestClient} from '@supabase/postgrest-js';
import {directoryMiddleware} from '../../services/billing/directory-http.mjs';
import {sampleEntries} from './directory_trial.mjs';

const env=process.env,port=4279;
const gateway=new URL(env.BILLING_TRIAL_GATEWAY);
if(env.VITE_BILLING_FIXTURE!=='true'||gateway.hostname!=='127.0.0.1'||
   gateway.protocol!=='http:'||!gateway.port||gateway.username||gateway.password||
   !env.BILLING_TRIAL_SITE)throw Error('Local billing fixture required');
const middleware=directoryMiddleware({
  entity:env.BILLING_TRIAL_ENTITY,customer:env.BILLING_TRIAL_EXAMPLE,port,
  mode:env.BILLING_TEST_PUBLIC_DIRECTORY==='1'?'public':'recorded',
  replay:async()=>Response.json(sampleEntries()),
  sessionClient:authorization=>new PostgrestClient(gateway.origin,{
    schema:'billing_api',headers:{Authorization:authorization},
    fetch:(input,init)=>fetch(input,{...init,redirect:'error',cache:'no-store'}),
  }),
});
await preview({
  configFile:false,build:{outDir:env.BILLING_TRIAL_SITE},
  preview:{host:'127.0.0.1',port,strictPort:true,cors:false},
  plugins:[{name:'billing-directory-trial',configurePreviewServer(server){
    server.middlewares.use(middleware);
  }}],
});
