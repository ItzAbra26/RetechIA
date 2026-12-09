import { optimizeRadios } from '../domain/radioOptimizer';
self.onmessage=({data})=>{try{postMessage({result:optimizeRadios(data.plan,data.floor,data.channels)});}catch(e){postMessage({error:e instanceof Error?e.message:String(e)});}};
