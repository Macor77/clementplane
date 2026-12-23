// Only called by the loopback lab. This config is never imported by the public build.
import assert from 'node:assert/strict';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {VitePWA} from 'vite-plugin-pwa';
import {PWA_OPTIONS} from '../../pwa.config.js';

const [origin, outDir, mode] = process.argv.slice(2);
const durable=mode==='durable-https';
const privateSite=mode==='private-https'||durable;
assert.ok(privateSite||mode===undefined);
assert.match(origin, privateSite ? /^https:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/ : /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/);
assert.equal(new URL(origin).origin, origin);
assert.ok(outDir && outDir.endsWith(privateSite?'/private-site':'/phone-site'));
const env = {
  VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: 'phone-lab-public',
  VITE_BILLING_FIXTURE: durable?'false':'true', VITE_BILLING_DIRECTORY_MODE: 'recorded',
  VITE_BILLING_PILOT_ORIGIN: durable?origin:'', VITE_BILLING_PILOT_API: durable?origin:'',
  VITE_DOSSIER_ENABLED: 'false', VITE_GOOGLE_CALENDAR_ENABLED: 'false',
  VITE_MICROSOFT_CALENDAR_ENABLED: 'false',
};

// Keep sign-in, session refresh and navigation in the app. Offer two shortcuts
// to the synthetic identities without shipping any password in a static asset.
const welcome = `
  <div style={{display:'grid',gap:12,marginBottom:24}}>
    <p style={{margin:0,color:'#4b6175',lineHeight:1.55}}>
      Essai sur ce téléphone. Choisis un compte fictif. N’utilise aucune donnée personnelle.
    </p>
    {['Alex','Sam'].map((name,index) =>
      <div key={name}>
        <button type="button" className="auth-button" disabled={loading}
          onClick={event => handleSubmit(event,index)}>Essayer avec {name}</button>
        <div style={{marginTop:5,fontSize:14,color:'#42566a'}}>
          {index===0 ? 'Formateur pilote · facture de 480 €' : 'Formateur hors pilote · sans facturation'}
        </div>
      </div>
    )}
  </div>`;
const lab = {
  name:'isolated-phone-build',enforce:'pre',
  transform(code,id){
    if(privateSite&&id.endsWith('/src/services/productAnalyticsService.js')){
      return 'export async function trackProductEvent(){}';
    }
    // The usual preview instructions point to production. Keep the exercise local.
    if(id.endsWith('/src/components/pwa/PwaManager.jsx')){
      if(privateSite)return 'export default function PwaManager(){return null}';
      assert.ok(code.includes('showInstallHint && !needRefresh'));
      // Only this disposable build lets Chrome offer its native install action.
      const hook="window.addEventListener('beforeinstallprompt', handleInstallPrompt);";
      assert.ok(code.includes(hook));
      return code.replace(hook,'').replace('showInstallHint && !needRefresh','false && !needRefresh');
    }
    if(id.endsWith('/src/pages/trainer/TrainerSettings.jsx')){
      const local=code.replace(/<details><summary>Instructions d’installation<\/summary>.*?<\/details>/,
        privateSite?'<p>Installation désactivée pendant cet essai.</p>':
          '<p>Pour cet essai, utilise le menu de Chrome sur ce téléphone.</p>');
      assert.ok(!local.includes('href={OFFICIAL_APP_URL}'));
      return local;
    }
    if(!id.endsWith('/src/pages/Login.jsx'))return;
    const start=code.indexOf('<p className="auth-muted">');
    const end=code.indexOf('{error ? (',start);
    const footer=code.indexOf('</form>',end);
    assert.ok(start>0 && end>start && footer>end);
    if(privateSite){
      const login=(code.slice(0,start)+'<p className="auth-muted">Utilise uniquement le compte fictif attribué à ce test.</p>'+
        code.slice(end,footer)+'</form></div></div>);}')
        .replace(/<div className="auth-form__helper">[\s\S]*?<\/div>/,'');
      assert.ok(login.includes('await supabase.auth.signInWithPassword({')&&!login.includes('<Link'));
      return login;
    }
    const result = (code.slice(0,start)+welcome+code.slice(end,footer)+'</form></div></div>);}')
      .replace('async (event) =>', 'async (event, testAccount) =>')
      .replace('await supabase.auth.signInWithPassword({',`await supabase.auth.signInWithPassword(
        Number.isInteger(testAccount) ? await fetch('/__lab/choose/'+testAccount,{
          method:'POST',headers:{'X-Phone-Lab':'choose'},cache:'no-store'
        }).then(res=>{if(!res.ok)throw Error('Compte indisponible');return res.json()}) : {`)
      .replace('Bienvenue','Clementplane · Essai')
      .replace(/<div className="auth-form__helper">[\s\S]*?<\/div>/,'');
    assert.ok(result.includes('async (event, testAccount)') && result.includes('/__lab/choose/'));
    return result;
  },
  transformIndexHtml:{order:'pre',handler(html){
    return html.replace(/<link[^>]*https:\/\/fonts\.[^>]+>/g,'')
      .replace('<title>Clementplane</title>', '<title>Clementplane · Essai local</title>')
      .replace('content="Clementplane"', 'content="CP Essai"')
      .replace('<body>',`<body>
        <div style="background:#163d60;color:#fff;text-align:center;padding:5px;font:600 13px system-ui">
          Essai local · Données fictives
        </div>`);
  }},
};

await build({
  configFile:false,envFile:false,envPrefix:[],logLevel:'error',
  define:Object.fromEntries(Object.entries(env).map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)])),
  publicDir:privateSite?false:'public',
  plugins:[lab,react(),!privateSite&&VitePWA({...PWA_OPTIONS,manifest:{...PWA_OPTIONS.manifest,
    name:'Clementplane · Essai local',short_name:'CP Essai',start_url:'/connexion'},
    workbox:{...PWA_OPTIONS.workbox,navigateFallbackDenylist:[...PWA_OPTIONS.workbox.navigateFallbackDenylist,
      /^\/(?:__lab|auth|rest|functions)(?:\/|$)/]}})],
  build:{outDir,emptyOutDir:false},
});
