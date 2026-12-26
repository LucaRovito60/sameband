import type { FromSimulator, ToSimulator } from './protocol';
import { runSweep } from './sweep';

let currentJob = 0;
const post = (message: FromSimulator) => self.postMessage(message);
/** A macrotask: lets pending messages (a cancel, a newer sweep) be handled. */
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

self.onmessage = async ({ data }: MessageEvent<ToSimulator>) => {
  if (data.type === 'cancel') {
    currentJob = 0;
    return;
  }
  const { job, request } = data;
  currentJob = job;
  const stale = () => currentJob !== job;
  try {
    await runSweep(request, (point) => post({ type: 'point', job, point }), stale, pause);
    if (!stale()) post({ type: 'done', job });
  } catch (error) {
    post({ type: 'error', job, message: error instanceof Error ? error.message : String(error) });
  }
};
