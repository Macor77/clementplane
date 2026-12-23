import {isDate} from './billing-day.mjs';
import {displayDate} from './display.mjs';

// A copy is independent of its source. It carries no amount, description or mission link.
export function copyDates(line){
  const dates=line?.service_dates;
  if(!Array.isArray(dates)||!dates.length||!dates.every(isDate))return null;
  if(line.period_start!==undefined&&(!isDate(line.period_start)||dates.length!==1||line.period_start>dates[0]))return null;
  return {service_dates:[...new Set(dates)].sort(),period_start:line.period_start};
}
export function datesForNewLine(lines){
  if(!lines.length||lines.some(l=>l.nature==='goods'))return null;
  const first=copyDates(lines[0]);
  if(!first||!lines.every(line=>JSON.stringify(copyDates(line))===JSON.stringify(first)))return null;
  return first;
}
export function dateOptions(lines){
  const options=[];
  lines.forEach((line,i)=>{
    const dates=copyDates(line);
    if(!dates)return;
    const days=dates.service_dates;
    const summary=dates.period_start?displayDate(dates.period_start)+' au '+displayDate(days[0]):
      days.length<=2?days.map(displayDate).join(' et '):days.length+' dates, du '+displayDate(days[0])+' au '+displayDate(days.at(-1));
    options.push({index:i,dates,nature:line.nature||'service',
      label:'Ligne '+(i+1)+' · '+(line.label?.trim().slice(0,40)||'Sans titre')+' · '+summary});
  });
  return options;
}
