import {useState} from 'react';
import LogInsulinForm from '@/components/forms/LogInsulinForm';
import {clock,number} from '@/components/mealreview/reviewDisplay';
export default function ReviewBasal({basal}) {
 const [logging,setLogging]=useState(false),dose=basal?.doses?.at(-1);
 return <section className="mr-meal mt-3"><h3 className="text-[10px] uppercase tracking-[.15em]">Basal · background</h3><p className="mt-2 font-semibold">{dose?`${basal.insulinType} ${number(Number(dose.units))}u · ${clock(basal.doseTime)}`:'No basal currently logged'}</p><p className="text-xs text-ink-muted">Not counted in the total above.</p>{!dose && <button className="mt-2 text-sm underline" style={{color:'var(--mr-copper)'}} onClick={()=>setLogging(true)}>Log basal</button>}{logging && <LogInsulinForm open basalOnly onClose={()=>setLogging(false)}/>}</section>;
}