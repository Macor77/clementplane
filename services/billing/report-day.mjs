// Private stdin/stdout bridge for the local fixture. No credentials or network.
import {readFileSync} from 'node:fs';
import {prepareReportingDay} from './reporting.mjs';

const {entity,day,rows} = JSON.parse(readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(prepareReportingDay(rows,entity,day)));
