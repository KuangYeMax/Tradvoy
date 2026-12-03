-- O-11：原 contacts_company 索引增加游标列，候选人按公司稳定取页；保留既有公司过滤用途。
DROP INDEX app.contacts_company;
CREATE INDEX contacts_company ON app.contacts (tenant_id, company_id, id) WHERE deleted_at IS NULL;
