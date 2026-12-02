-- Local Publisher v2: the unified D1 schema.
-- Better Auth's tables (its "user" is what this project calls an Account; its "account" links a user to a sign-in provider).

create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null, "username" text unique);
create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);
create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);
create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);
create index "session_userId_idx" on "session" ("userId");
create index "account_userId_idx" on "account" ("userId");
create index "verification_identifier_idx" on "verification" ("identifier");

-- The Documents of every Account. Content lives in the Document's Durable Object, addressed by this id.
-- `link` is what anyone holding the link may do (set only by the Owner); `deleted_at` is the Trash
-- (restorable for 30 days); `branched_from` is JSON recording the Document a Branch came from.
create table documents (
	id text not null primary key,
	owner text not null references "user" ("id"),
	name text not null,
	created text not null,
	updated text not null,
	link text not null default 'off' check (link in ('off', 'view', 'edit')),
	deleted_at text,
	branched_from text
);
create index documents_owner_idx on documents (owner, created);
create index documents_deleted_idx on documents (deleted_at);
create index documents_branch_parent on documents (json_extract(branched_from, '$.branchedFrom.document'));

-- Roles: who besides the Owner may open a Document, at view or edit, and who gave it to them.
create table roles (document text not null references documents (id), account text not null references "user" ("id"), role text not null check (role in ('view', 'edit')), given_by text not null references "user" ("id"), created text not null, primary key (document, account));
create index roles_account_idx on roles (account);

-- Trust (ADR 0023): the Accounts whose component versions an Account has agreed to run. `trusted` is a username.
create table trust (account text not null references "user" ("id"), trusted text not null, created text not null, primary key (account, trusted));

-- API keys: how an agent acts as an Account. Only a SHA-256 hash is kept; `prefix` tells keys apart in a list.
create table api_keys (id text not null primary key, account text not null references "user" ("id") on delete cascade, name text not null, prefix text not null, hash text not null unique, created text not null, last_used text);
create index api_keys_account_idx on api_keys (account);

-- The Radial menu arrangement, one per Account: JSON text, or null for "reset to the default".
create table radial_menu (account text primary key, arrangement text, updated text not null);
