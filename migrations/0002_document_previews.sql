-- A preview belongs to the Document's metadata, while its PNG is stored in R2.
alter table documents add column previewed_at text;
