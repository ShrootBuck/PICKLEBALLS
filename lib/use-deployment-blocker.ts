"use client";

import { useEffect } from "react";
import { holdDeployment } from "@/lib/deployment-client";

export function useDeploymentBlocker(active: boolean) {
  useEffect(() => (active ? holdDeployment() : undefined), [active]);
}
