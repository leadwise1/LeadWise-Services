// One conservative Academy-owned budget for the shared agreement. The supplied
// OpenAPI has no seat balance endpoint. A reviewed exclusive allocation is
// required, not inferred from the 500-seat original agreement or membership
// counts. One reservation per dispatch, including ambiguous outcomes.
import type {Firestore} from 'firebase-admin/firestore';
import {organizationId} from './verified-catalog';
import {uuid,digestValid} from './bridge-protocol';
export const initialAgreementLimit=500;
export function nextReservationCount(raw:unknown,now:number,contractId?:string):number{
  const b=raw as Record<string,unknown>|undefined;
  if(!b||b.organizationId!==organizationId||b.exclusiveAutomationAllocation!==true||
    !Array.isArray(b.allowedContractIds)||!b.allowedContractIds.every(v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v))||
    (contractId===undefined?b.allowProgramDefault!==true:!b.allowedContractIds.includes(contractId))||
    typeof b.reviewedBy!=='string'||!b.reviewedBy.trim()||typeof b.reviewRef!=='string'||!b.reviewRef.trim()||
    !Number.isSafeInteger(b.verifiedAt)||Number(b.verifiedAt)>now||now-Number(b.verifiedAt)>86400000||
    !Number.isSafeInteger(b.approvedBudget)||Number(b.approvedBudget)<0||Number(b.approvedBudget)>initialAgreementLimit||
    !Number.isSafeInteger(b.reserved)||Number(b.reserved)<0||Number(b.reserved)>=Number(b.approvedBudget))throw new Error('Seat budget unavailable');
  return Number(b.reserved)+1;
}
// No automatic release or reset. Ambiguous sends are still reserved. A
// separate reconciled adjustment procedure must account for manual activity.
export async function reserveProductionSeat(db:Firestore,dispatchId:string,approvalDigest:string,now=Date.now()):Promise<boolean>{
  if(!uuid(dispatchId)||!digestValid(approvalDigest))throw new Error('Invalid reservation');
  const dispatch=db.collection('academy_bridge_dispatches').doc(dispatchId);
  const budget=db.collection('academy_seat_budgets').doc(organizationId);
  const reservation=db.collection('academy_seat_reservations').doc(dispatchId);
  return db.runTransaction(async tx=>{
    const [d,b,r]=await Promise.all([tx.get(dispatch),tx.get(budget),tx.get(reservation)]);
    if(!d.exists||d.get('status')!=='sending'||d.get('approvalDigest')!==approvalDigest||d.get('binding.organizationId')!==organizationId||r.exists)return false;
    const programId=d.get('binding.programId'),contractId=d.get('binding.contractId');
    if(typeof programId!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(programId)||(contractId!==undefined&&(typeof contractId!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(contractId))))return false;
    let reserved:number;try{reserved=nextReservationCount(b.data(),now,contractId);}catch{return false;}
    tx.create(reservation,{dispatchId,approvalDigest,organizationId,programId,reservedAt:now});
    tx.update(budget,{reserved});
    return true;
  });
}
