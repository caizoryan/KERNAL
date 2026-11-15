-- Link access: what anyone holding a Document's link may do. Set only by the Owner.

alter table documents add column link text not null default 'off' check (link in ('off', 'view', 'edit'));
