import { buildLink } from '../core/link';
import type { FromSimulator, ToSimulator } from './protocol';
import { runSweep } from './sweep';
import { theoryPoint, type TheoryPoint } from './theory';

let currentJob = 0;
const post = (message: FromSimulator) => self.postMessage(message);
/** A macrotask: lets pending messages (a cancel, a newer sweep) be handled. */
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

self.onmessage = async ({ data }: MessageEvent<ToSimulator>) => {
  if (data.type === 'cancel') {
    currentJob = 0;
    return;
  }
  const { job, request, theoryEbN0Db } = data;
  currentJob = job;
  const stale = () => currentJob !== job;
  try {
    const link = buildLink(request.link);
    const points: TheoryPoint[] = [];
    let last = performance.now();
    for (const ebN0Db of theoryEbN0Db) {
      points.push(theoryPoint(link, ebN0Db));
      if (performance.now() - last > 50) {
        await pause();
        if (stale()) return;
        last = performance.now();
      }
    }
    post({ type: 'theory', job, points });
    await runSweep(request, (point) => post({ type: 'point', job, point }), stale, pause);
    if (!stale()) post({ type: 'done', job });
  } catch (error) {
    post({ type: 'error', job, message: error instanceof Error ? error.message : String(error) });
  }
};
