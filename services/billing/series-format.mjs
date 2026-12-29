import {isDate} from './billing-day.mjs';

const validDay=day=>isDate(day)&&day>='0001-01-01';
const validWidth=n=>Number.isInteger(n)&&n>=1&&n<=15;
const validPrefix=value=>typeof value==='string'&&(value===''||/^[A-Za-z0-9/-]{0,23}[A-Za-z/-]$/.test(value));
const calendarKeys=['period','separator','reset_year','opening_day'];
const pad=(n,width)=>String(n).padStart(width,'0');

// A reference says nothing about whether its counter restarts in January.
// Detect only a delimited year or year/month, leaving that choice to the owner.
export function readReference(reference){
  if(typeof reference!=='string')return null;
  const match=/^((?:[A-Za-z0-9/-]{0,23}[A-Za-z/-])?)([0-9]{1,15})$/.exec(reference);
  if(!match||Number(match[2])<1||Number(match[2])>999999999999998)return null;
  const [,head,digits]=match;
  const date=/^(.*?)([0-9]{4})([-/])(?:([0-9]{2})([-/]))?$/.exec(head);
  if(!date)return {prefix:head,digits};
  const [,prefix,year,separator,month,end]=date;
  if(!validPrefix(prefix)||month&&end!==separator)return null;
  return {prefix,digits,period:month?'month':'year',separator,stamp:year+(month?'-'+month:'')};
}

function heading(plan,day){
  if(!plan.period)return plan.prefix;
  const {prefix,separator,period}=plan;
  return prefix+day.slice(0,4)+separator+(period==='month'?day.slice(5,7)+separator:'');
}

// Forecast a first issue on the selected day, assuming no intervening issue.
// The immutable opening estimate is always checked at its original Paris date.
export function openingNumber(plan,day){
  const {prefix,min_digits:width,period,last_reference:last,last_issue_date:date}=plan;
  if(!validDay(day)||!validPrefix(prefix)||!validWidth(width))return null;
  if(calendarKeys.some(k=>Object.hasOwn(plan,k))){
    if(!['year','month'].includes(period)||!['-','/'].includes(plan.separator)||
       typeof plan.reset_year!=='boolean'||!validDay(plan.opening_day)||day<plan.opening_day||
       heading(plan,day).length>24)return null;
  }
  const head=heading(plan,day);
  if(plan.mode==='first')return last===null&&date===null?head+pad(1,width):null;
  if(plan.mode!=='resume'||!validDay(date)||date>(plan.opening_day??day)||typeof last!=='string')return null;
  const previous=heading(plan,date);
  if(!last.startsWith(previous))return null;
  const suffix=last.slice(previous.length),n=Number(suffix);
  if(!/^[0-9]{1,15}$/.test(suffix)||n<1||n>999999999999998)return null;
  // Preserve the imported width until the year changes. A new width applies
  // only at the first reset, never midway through the imported year.
  if(plan.reset_year){
    return day.slice(0,4)===date.slice(0,4)?head+pad(n+1,suffix.length):head+pad(1,width);
  }
  return pad(n,width)===suffix?head+pad(n+1,width):null;
}

export function validPlan(plan,today){
  const resume=plan.mode==='resume';
  return plan.issuer_confirmed===true&&plan.reconciled===resume&&plan.previous_stopped===resume&&
    typeof plan.expected_next==='string'&&validDay(today)&&(!plan.period||plan.opening_day<=today)&&
    plan.expected_next===openingNumber(plan,plan.opening_day??today);
}

// Build only the fields accepted by the server, excluding all view state.
// Existing fixed series keep the original contract without calendar keys.
export function prepareSeries(values,day){
  const resume=values.mode==='resume';
  const last=resume?values.last_reference?.trim():null;
  const date=resume?values.last_issue_date:null;
  const parsed=resume?readReference(last):null;
  if(resume&&!parsed)return {error:'Vérifie le dernier numéro. Utilise un compteur positif de 1 à 15 chiffres et le même séparateur entre année, mois et compteur.'};
  if(resume&&(!validDay(date)||date>day))return {error:'Vérifie la date de la dernière émission.'};
  if(parsed?.stamp&&!date.startsWith(parsed.stamp))return {error:'La période du numéro et la date d’émission ne correspondent pas. Vérifie les deux champs.'};
  const period=resume?parsed.period:values.period;
  const prefix=resume?parsed.prefix:values.prefix.trim();
  const max=period==='year'?19:period==='month'?16:24;
  if(!validPrefix(prefix)||prefix.length>max)return {error:'Le préfixe accepte jusqu’à '+max+' caractères. Utilise des lettres, chiffres, tirets ou « / », sans chiffre à la fin.'};
  const variable=period==='year'||period==='month';
  const minDigits=resume?(variable&&values.reset_year?
    Number(values.restart_width??(parsed.digits.startsWith('0')?parsed.digits.length:1)):parsed.digits.length):Number(values.min_digits);
  const plan={mode:values.mode,prefix,min_digits:minDigits,last_reference:last,last_issue_date:date};
  if(variable)Object.assign(plan,{period,separator:resume?parsed.separator:values.separator,
    reset_year:values.reset_year,opening_day:day});
  const expected=openingNumber(plan,day);
  const continuation=resume&&variable?pad(Number(parsed.digits)+1,parsed.digits.length):null;
  return {period:variable?period:null,minDigits,continuation,plan:expected?{...plan,expected_next:expected}:null};
}
