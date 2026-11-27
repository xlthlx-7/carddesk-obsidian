import {createHash} from 'node:crypto';
export const binaryHash=(data:ArrayBuffer)=>createHash('sha256').update(new Uint8Array(data)).digest('hex');
