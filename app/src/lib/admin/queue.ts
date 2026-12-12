// The admin review queue list (P5.3): one RPC that groups the open queue rows by subject, filters,
// sorts and pages on the server.
import { supabase } from '../supabase';
import { toAdminError } from './reviewLogic';
import {
  QUEUE_PAGE_SIZE,
  parseQueuePage,
  splitTypeKey,
  type QueueFilter,
  type QueuePage,
} from './queueLogic';

export async function fetchReviewQueue(filter: QueueFilter, page: number): Promise<QueuePage> {
  const { type, table } = splitTypeKey(filter.type);
  const { data, error } = await supabase.rpc('admin_review_queue', {
    p_type: type ?? undefined,
    p_table: table ?? undefined,
    p_search: filter.search.trim() || undefined,
    p_limit: QUEUE_PAGE_SIZE,
    p_offset: page * QUEUE_PAGE_SIZE,
  });
  if (error) throw toAdminError(error);
  return parseQueuePage(data);
}
