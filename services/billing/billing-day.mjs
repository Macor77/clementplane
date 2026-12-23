export function isDate(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const parsed=new Date(value+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}

// Match PostgreSQL's date in Paris plus an integer number of calendar days.
// Adding 24-hour spans to the user's local clock can cross a DST boundary.
const paris=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'});
export function billingDay(add=0,now=new Date()){
  const day=new Date(paris.format(now)+'T00:00:00Z');
  day.setUTCDate(day.getUTCDate()+Number(add));
  return day.toISOString().slice(0,10);
}
