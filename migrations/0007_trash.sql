-- Trash: a deleted Document keeps its row with the time it was deleted, restorable by its Owner for
-- 30 days, then removed (worker/trash.js).

alter table documents add column deleted_at text;

create index documents_deleted_idx on documents (deleted_at);
