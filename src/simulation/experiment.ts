import {comparePolicies,type Snapshot} from './engine';
import {validateConfig,type ScenarioConfig} from './config';
export const METRICS={completed:'Experiments completed',accuracy:'End-of-run accuracy (%)',searchSeconds:'Mean vial search (sec)',operatorSeconds:'Operator effort (sec)',skipped:'Skipped QR steps',rejected:'Rejected inventory actions',misplacedReturns:'Misplaced returns'};
export type Metric=keyof typeof METRICS;
export interface Estimate {mean:number;low:number;high:number;min:number;max:number}
export interface RunResult {seed:number;manual:Record<Metric,number>;qr:Record<Metric,number>}
export interface ExperimentResult {config:ScenarioConfig;rows:RunResult[];manual:Record<Metric,Estimate>;qr:Record<Metric,Estimate>;difference:Record<Metric,Estimate>}
const critical=(n:number)=>{const df=n-1;const table=[0,12.706,4.303,3.182,2.776,2.571,2.447,2.365,2.306,2.262,2.228,2.201,2.179,2.16,2.145,2.131,2.12,2.11,2.101,2.093,2.086,2.08,2.074,2.069,2.064,2.06,2.056,2.052,2.048,2.045,2.042];return df<=30?table[df]:df<60?2.042:2.001;};
export function estimate(values:number[]):Estimate{const mean=values.reduce((a,b)=>a+b,0)/values.length;const variance=values.reduce((sum,v)=>sum+(v-mean)**2,0)/(values.length-1);const margin=critical(values.length)*Math.sqrt(variance/values.length);return {mean,low:mean-margin,high:mean+margin,min:Math.min(...values),max:Math.max(...values)};}
function metrics(s:Snapshot):Record<Metric,number>{return {completed:s.completed,accuracy:s.accuracy*100,searchSeconds:s.searchSeconds/Math.max(1,s.searches),operatorSeconds:s.operatorSeconds,skipped:s.skipped,rejected:s.rejected,misplacedReturns:s.misplacedReturns};}
export function runExperiment(value:ScenarioConfig):ExperimentResult{
  const config=validateConfig(value);const rows=Array.from({length:config.replications},(_,i)=>{const seed=config.seed+i;const [manual,qr]=comparePolicies(seed,config);return {seed,manual:metrics(manual),qr:metrics(qr)};});
  const summarize=(mode:'manual'|'qr'|'difference')=>Object.fromEntries((Object.keys(METRICS) as Metric[]).map(k=>[k,estimate(rows.map(r=>mode==='difference'?r.qr[k]-r.manual[k]:r[mode][k]))])) as Record<Metric,Estimate>;
  return {config,rows,manual:summarize('manual'),qr:summarize('qr'),difference:summarize('difference')};
}
