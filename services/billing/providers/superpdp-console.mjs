/** Local operator only. Importing the module never starts an exchange. */
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {runSandboxTrial,trialJournal} from './superpdp-trial.mjs';

const codes=new Set([
  'SUPERPDP_CONFIGURATION','SUPERPDP_SELLER_AUTH','SUPERPDP_BUYER_AUTH','SUPERPDP_SELLER_IDENTITY',
  'SUPERPDP_BUYER_IDENTITY','SUPERPDP_DUPLICATE_IDENTITY','SUPERPDP_TRIAL_PARTIES','SUPERPDP_TRIAL_FILES',
  'SUPERPDP_JOURNAL','SUPERPDP_INCONSISTENT_PAIR','SUPERPDP_RECEIPT_CONFLICT','SUPERPDP_MISSING_NUMBER',
  'SUPERPDP_COLLISION','SUPERPDP_DUPLICATE_REFERENCE','SUPERPDP_INVALID_PAGE','SUPERPDP_INVOICE_BINDING',
  'BILLING_PROVIDER_SANDBOX_IDENTITY','BILLING_PROVIDER_HTTP_429',
]);
const messages={
  WAIT_NUMBER:'     Numéro en attente. Nouvelle lecture de la même pièce, sans renvoi…',
  CHECK_FACTURE:'1/4  Recherche de la facture dans les ventes et les achats…',
  SEND_FACTURE:'     Première tentative de dépôt de la facture fictive…',
  READ_FACTURE:'2/4  Contrôle de la facture et de sa mise à disposition…',
  OK_FACTURE:'     Facture confirmée des deux côtés.',
  CHECK_AVOIR:'3/4  Recherche de l’avoir et vérification de la facture d’origine…',
  SEND_AVOIR:'     Première tentative de dépôt de l’avoir intégral…',
  READ_AVOIR:'4/4  Contrôle de l’avoir et de son rattachement à la facture…',
  OK_AVOIR:'     Avoir confirmé des deux côtés.',
};
const say=text=>process.stdout.write(text+'\n');

export async function trialConsole({sellerId,buyerId,documents,request,creditOnlyFor}){
  if(!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length!==2 ||
     Number(process.versions.node.split('.')[0])<22 || typeof request!=='function' ||
     process.execArgv.length || process.env.NODE_OPTIONS || process.env.NODE_DEBUG ||
     process.env.NODE_DEBUG_NATIVE || process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0' || process.env.SSLKEYLOGFILE){
    say('Utilise le lanceur fourni et Node.js 22 ou 24 dans un terminal privé sans débogage.');
    return 2;
  }
  say('CLEMENTPLANE   /   SUPER PDP       BAC À SABLE');
  say('Vendeur • Burger Queen      Acheteur • Tricatel');
  const creditOnly=creditOnlyFor!==undefined;
  const keyword=creditOnly?'AVOIR':'ENVOYER';
  say('CP-API-261216-1   Facture fictive de 300 € TTC'+(creditOnly?' • lecture seule':''));
  say('CP-API-261216-2   Avoir intégral de 300 € TTC après réception de la facture');
  say('Aucun e-mail ou paiement. Les pièces du précédent essai restent inchangées.');
  say('Utilise un seul PC. Le journal de reprise est conservé dans ton dossier utilisateur.');
  say('Seul api.superpdp.tech reçoit les identifiants. Le journal ne contient aucune clé.\n');
  const silent=new Writable({write(_chunk,_encoding,done){done();}});
  const ui=createInterface({input:process.stdin,output:silent,terminal:true,historySize:0});
  ui.on('SIGINT',()=>{ui.close();process.exitCode=2;say('Essai annulé.');});
  const prompt=async label=>{
    process.stdout.write(label+' > ');
    const value=(await ui.question('')).trim();
    say('');
    return value;
  };
  async function secret(label){
    for(;;){
      const value=await prompt(label);
      if(value && value.length<=4096 && !/[\x00-\x1f\x7f]/.test(value))return value;
      say('Valeur absente ou incorrecte. Reprends cette ligne ou quitte avec Ctrl+C.');
    }
  }
  try{
    say('Colle une valeur à la fois, puis Entrée. La saisie est invisible. Ctrl+C pour annuler.');
    const seller={companyId:sellerId,clientId:await secret('1/4  Burger Queen • Client ID'),
      clientSecret:await secret('2/4  Burger Queen • Client Secret')};
    const buyer={companyId:buyerId,clientId:await secret('3/4  Tricatel • Client ID'),
      clientSecret:await secret('4/4  Tricatel • Client Secret')};
    if(seller.clientSecret===buyer.clientSecret)throw Error('SUPERPDP_CONFIGURATION');
    say(creditOnly?'Pour déposer uniquement l’avoir fictif s’il manque, tape AVOIR puis Entrée.':
      'Pour déposer les pièces fictives manquantes uniquement, tape ENVOYER puis Entrée.');
    say('Pour consulter uniquement, appuie sur Entrée sans rien taper. Ctrl+C pour quitter.');
    let choice;
    do{
      choice=(await prompt('Choix masqué')).toUpperCase();
      if(choice && choice!==keyword)say('Choix inconnu. Retape '+keyword+' ou appuie sur Entrée pour lire.');
    }while(choice && choice!==keyword);
    ui.close();
    const allowDeposit=choice===keyword;
    say(allowDeposit?(creditOnly?'Dépôt limité à l’avoir dans le bac à sable.':
      'Essai de dépôt autorisé dans le bac à sable.'):'Vérification en lecture seule.');
    say('Contrôle des deux entreprises auprès de SUPER PDP…');
    const outcome=await runSandboxTrial({seller,buyer,documents,request,allowDeposit,creditOnlyFor,
      claimOnce:trialJournal(join(homedir(),'.clementplane-sandbox')),
      progress:code=>say(messages[code]),
    });
    if(outcome.state==='verified'){
      const forms=outcome.forms.map(form=>({exact:'E',xml:'X','xml-lf':'L'})[form]).join('');
      say('Les deux pièces et leurs quatre exemplaires concordent.');
      say('Code à communiquer • OK_API_'+outcome.submitted.length+'_'+forms);
      return 0;
    }
    const label=outcome.kind==='invoice'?'FACTURE':'AVOIR';
    const reason={pending:'ATTENTE',review:'VERIFIER',rejected:'REFUS'}[outcome.state];
    say('Essai incomplet. Conserve le journal et ne dépose rien manuellement.');
    say('Code à communiquer • '+reason+'_'+label);
    return 1;
  }catch(error){
    const value=error?.message;
    const known=codes.has(value)||/^SUPERPDP_(INVOICE|CREDIT)_(OUT|IN)_(DOCUMENT|ORIGINAL|EVENTS)$/.test(value);
    say('Contrôle interrompu. Ne change pas de PC et ne supprime pas le journal.');
    if(value==='SUPERPDP_MISSING_NUMBER')say('Une pièce reste sans numéro. Ne force aucun envoi.');
    if(value==='SUPERPDP_INVOICE_BINDING')say('Impossible de confirmer les deux exemplaires attendus de la facture.');
    say('Code à communiquer • '+(known?value:'ESSAI_INTERROMPU'));
    return 1;
  }finally{ui.close();}
}
