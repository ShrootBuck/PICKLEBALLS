import { instrumentRoute } from "@/lib/analytics/route";
import { supportMoved } from "@/lib/support-retired";
export const POST = instrumentRoute("/api/support/attachments", supportMoved);
