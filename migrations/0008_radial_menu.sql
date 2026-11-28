-- The Radial menu arrangement, one per Account (worker/radial-menu.js). `arrangement` is JSON text, or null for
-- "reset to the default" (a reset is a record, so a Local server's sync can tell it is newer than an earlier edit).

create table radial_menu (
	account text primary key,
	arrangement text,
	updated text not null
);
