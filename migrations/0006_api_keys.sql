-- API keys: how an agent (or a Local server) acts as an Account. Only a SHA-256 hash of each key is
-- kept, never the key; `prefix` is its first characters, to tell keys apart in a list. Revoking
-- deletes the row, so a revoked key is simply unknown.

create table api_keys (id text not null primary key, account text not null references "user" ("id") on delete cascade, name text not null, prefix text not null, hash text not null unique, created text not null, last_used text);

create index api_keys_account_idx on api_keys (account);
