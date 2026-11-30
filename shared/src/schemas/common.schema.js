import { z } from 'zod';
import { commonMessages as m } from '../messages/common.messages.js';
import { LIMITS } from '../limits.js';

const P = LIMITS.pagination;

// List query: ?page=&pageSize=. Modules extend it with their filters and sort allow-list.
export const paginationQuerySchema = z.strictObject({
  page: z.coerce
    .number({ error: m.page.invalid })
    .int({ error: m.page.invalid })
    .min(1, { error: m.page.min })
    .default(P.defaultPage),
  pageSize: z.coerce
    .number({ error: m.pageSize.invalid })
    .int({ error: m.pageSize.invalid })
    .min(1, { error: m.pageSize.min })
    .max(P.maxPageSize, { error: m.pageSize.max })
    .default(P.defaultPageSize),
});

// Route params: /:id
export const idParamSchema = z.strictObject({
  id: z.coerce
    .number({ error: m.id.invalid })
    .int({ error: m.id.invalid })
    .positive({ error: m.id.invalid }),
});
