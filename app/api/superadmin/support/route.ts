import { instrumentRoute } from "@/lib/analytics/route";
import { supportMoved } from "@/lib/support-retired";
export const GET = instrumentRoute("/api/superadmin/support", supportMoved);
export const POST = instrumentRoute("/api/superadmin/support", supportMoved);
