BEGIN;
CREATE TABLE "DeploymentCompatibility" (
  "id" INTEGER NOT NULL,
  "minimumGeneration" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "DeploymentCompatibility_pkey" PRIMARY KEY ("id")
);
INSERT INTO "DeploymentCompatibility" ("id", "minimumGeneration") VALUES (1, 1);
COMMIT;
