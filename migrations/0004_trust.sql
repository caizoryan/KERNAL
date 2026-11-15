-- Trust (ADR 0023): the Accounts whose component versions an Account has agreed to run, in every
-- Document. `trusted` is a username (usernames never change). Only the Account itself, signed in,
-- changes its rows; an API key never does.

create table trust (account text not null references "user" ("id"), trusted text not null, created text not null, primary key (account, trusted));
