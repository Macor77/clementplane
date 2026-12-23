// One immutable snapshot on stdin. The worker never accepts a path or a URL.
import {readFileSync} from 'node:fs';
import {renderInvoicePdf} from './pdf.mjs';
import {PDFDocument} from 'pdf-lib';

try {
  const snapshot=JSON.parse(readFileSync(0,'utf8'));
  if(snapshot?.simulation!==true||snapshot.pdf_archive!==1||!snapshot.number||
     !snapshot.issued_at||snapshot.print_layout!==2)throw Error();
  const pdf=await renderInvoicePdf(snapshot);
  if(!pdf.length||pdf.length>8388608)throw Error();
  const check=await PDFDocument.load(pdf,{updateMetadata:false});
  if(check.getPageCount()<1)throw Error();
  process.stdout.write(pdf);
}catch{
  // No invoice details in subprocess diagnostics.
  process.exitCode=1;
}
