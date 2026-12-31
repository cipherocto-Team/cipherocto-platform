-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "currentPeriodEndsAt" TIMESTAMPTZ(3),
ADD COLUMN     "currentPeriodStartsAt" TIMESTAMPTZ(3);

ALTER TABLE "subscriptions"
    ADD CONSTRAINT "subscriptions_billing_period_check"
    CHECK (
        ("currentPeriodStartsAt" IS NULL AND "currentPeriodEndsAt" IS NULL)
        OR (
            "currentPeriodStartsAt" IS NOT NULL
            AND "currentPeriodEndsAt" IS NOT NULL
            AND "currentPeriodEndsAt" > "currentPeriodStartsAt"
        )
    );
