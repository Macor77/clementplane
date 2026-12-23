export function Field({label,value,onChange,options,multiline,...props}) {
  const field={...props,'aria-label':label,value:value??'',onChange:e=>onChange(e.target.value)};
  return <label className="bill-field"><span>{label}</span>{options?
    <select {...field}>{options.map(([id,text])=><option key={id} value={id}>{text}</option>)}</select>:
    multiline?<textarea rows={3} {...field}/>:<input {...field}/>}</label>;
}
