ALTER TABLE "usage_records"
    ADD CONSTRAINT "usage_records_quantity_positive_check"
    CHECK ("quantity" > 0);

ALTER TABLE "usage_records"
    ADD CONSTRAINT "usage_records_period_check"
    CHECK ("periodEndsAt" > "periodStartsAt");
