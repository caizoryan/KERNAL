-- Cached Automerge heads let a diff compare metadata without waking every Document Object.
alter table documents add column heads text;

-- What each local copy last agreed with the cloud, plus the last known Role.
create table sync_documents (
	document text primary key references documents (id),
	role text not null check (role in ('view', 'edit', 'owner')),
	remote_owner text not null,
	heads text not null
);

create table sync_account (
	id integer primary key check (id = 1),
	remote_id text not null,
	name text not null
);
