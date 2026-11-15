-- Roles: who besides the Owner may open a Document, at view or edit, and which Account gave it to them.

create table roles (document text not null references documents (id), account text not null references "user" ("id"), role text not null check (role in ('view', 'edit')), given_by text not null references "user" ("id"), created text not null, primary key (document, account));

create index roles_account_idx on roles (account);
