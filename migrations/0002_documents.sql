-- The Documents of every Account: the Owner, a label and dates. The Document's content is in its
-- Durable Object, addressed by this id. (Roles, link access and deleted-at arrive with sharing.)

create table documents (id text not null primary key, owner text not null references "user" ("id"), name text not null, created text not null, updated text not null);

create index documents_owner_idx on documents (owner, created);
