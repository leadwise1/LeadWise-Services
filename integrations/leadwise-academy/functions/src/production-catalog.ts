import {createHash} from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import type {CatalogBinding} from './coursera-contract';

// Exact document reads from the existing synced Academy catalog, no query by
// title and no broad catalog read. Fail closed on missing or stale metadata.
export async function loadProductionCatalog(db:Firestore,binding:CatalogBinding,now=Date.now()){
  const key=createHash('sha256').update(binding.contentId+':'+binding.contentType).digest('hex');
  const [row,program]=await Promise.all([
    db.collection('courseraCatalog').doc(key).get(),
    db.collection('courseraPrograms').doc(binding.programId).get()
  ]);
  const fresh=(v:unknown)=>{
    const at=v&&typeof (v as {toMillis?:unknown}).toMillis==='function'?(v as {toMillis():number}).toMillis():NaN;
    return Number.isSafeInteger(at)&&at<=now&&now-at<=86400000;
  };
  const programIds=row.get('programIds');
  if(!row.exists||!program.exists||row.get('contentId')!==binding.contentId||row.get('contentType')!==binding.contentType||
    row.get('languageCode')!=='en'||program.get('programId')!==binding.programId||!Array.isArray(programIds)||
    !programIds.includes(binding.programId)||!fresh(row.get('updatedAt'))||!fresh(program.get('updatedAt')))throw new Error('Catalog requires fresh exact review');
  return {catalog:[{contentId:binding.contentId,contentType:binding.contentType,programIds}],programIds:[binding.programId]};
}
