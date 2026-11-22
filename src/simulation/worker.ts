import { LabSimulation } from './engine';
import {runExperiment} from './experiment';
let sim=new LabSimulation();
self.onmessage=({data})=>{
  try {
  if(data.type==='reset')sim=new LabSimulation(data.policy,data.config?.seed??42,data.config);
  if(data.type==='advance')sim.advance(data.seconds,data.autoResolve);
  if(data.type==='resolve')sim.resolve(data.id,data.performed);
  if(data.type==='compare'){self.postMessage({type:'comparison',results:runExperiment(data.config??sim.config)});return;}
  self.postMessage({type:'snapshot',snapshot:sim.snapshot()});
  } catch(error){self.postMessage({type:'error',message:error instanceof Error?error.message:'Simulation failed'});}
};
