import { POST as submitReview } from "../route";

export const runtime = "nodejs";

// Installed iOS builds submit both text and media reviews through this URL.
export async function POST(request: Request) {
  const response = await submitReview(request);
  if (response.status !== 401 && response.status !== 403)
    console.info("ios-compat post-review");
  return response;
}
