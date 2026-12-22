-- Each match keeps its own half length; existing matches were all played to football's 45 minutes.
ALTER TABLE "match" ADD COLUMN "periodLengthMs" INTEGER NOT NULL DEFAULT 2700000;
