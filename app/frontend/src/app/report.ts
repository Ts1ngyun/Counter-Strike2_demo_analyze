import {api, ApiError} from './api';
import type {Obj, Result} from './format';

export async function loadReport(job: string, signal: AbortSignal): Promise<Result> {
  const base = '/jobs/'+encodeURIComponent(job);
  let packet;
  try { packet = await api(base+'/report', {signal}); }
  catch (error) {
    if (error instanceof ApiError && error.status===404) return api(base+'/result?compact=true',{signal});
    throw error;
  }
  if (packet.encoding !== 'shared-metrics-v1') throw new Error('Unsupported report encoding');
  for (const module of Object.values(packet.modules) as Obj[]) {
    const templates = module.metric_templates;
    module.metrics = module.metrics.map(([index,row]:[number,Obj]) => ({...templates[index],...row}));
    delete module.metric_templates;
  }
  delete packet.encoding;
  return packet as Result;
}
