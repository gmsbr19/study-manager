import { getQueue } from '@/lib/service';
import { json } from '../_lib/http';

/** GET /api/queue → TrackQueue[] (uma fila por trilha) + dailyPick. */
export async function GET() {
  const { queues, dailyPick } = await getQueue(new Date());
  return json({ queues, dailyPick });
}
