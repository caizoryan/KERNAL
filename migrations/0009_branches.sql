ALTER TABLE documents ADD COLUMN branched_from TEXT;
CREATE INDEX documents_branch_parent ON documents(json_extract(branched_from, '$.branchedFrom.document'));
