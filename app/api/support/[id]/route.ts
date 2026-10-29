import { instrumentRoute } from "@/lib/analytics/route";
import { supportMoved } from "@/lib/support-retired";
export const GET = instrumentRoute("/api/support/[id]", supportMoved);
export const POST = instrumentRoute("/api/support/[id]", supportMoved);
export const PATCH = instrumentRoute("/api/support/[id]", supportMoved);
