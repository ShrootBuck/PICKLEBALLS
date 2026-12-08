import { randomUUID } from "node:crypto";

// Minimal S3 multipart behavior for the disposable browser fixture. Routes use
// the real AWS SDK, signed PUTs, manifests, finalization, and ranged downloads.
export function multipartFixture(
  objects: Map<string, { data: Uint8Array; type: string }>,
) {
  const uploads = new Map<
    string,
    { key: string; type: string; parts: Map<number, Uint8Array> }
  >();
  return async (
    request: Request,
    headers: Record<string, string>,
  ): Promise<Response | null> => {
    const url = new URL(request.url);
    const key = url.pathname;
    const id = url.searchParams.get("uploadId");
    const xml = (body: string, status = 200) =>
      new Response(body, {
        status,
        headers: { ...headers, "content-type": "application/xml" },
      });
    if (request.method === "POST" && url.searchParams.has("uploads")) {
      const uploadId = randomUUID();
      uploads.set(uploadId, {
        key,
        type: request.headers.get("content-type") ?? "application/octet-stream",
        parts: new Map(),
      });
      return xml(
        `<InitiateMultipartUploadResult><Bucket>media</Bucket><Key>${key.slice(7)}</Key><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`,
      );
    }
    if (id) {
      const upload = uploads.get(id);
      if (!upload || upload.key !== key)
        return xml("<Error><Code>NoSuchUpload</Code></Error>", 404);
      if (request.method === "PUT") {
        const part = Number(url.searchParams.get("partNumber"));
        upload.parts.set(part, new Uint8Array(await request.arrayBuffer()));
        return new Response(null, {
          headers: { ...headers, etag: `"part-${part}"` },
        });
      }
      if (request.method === "GET")
        return xml(
          `<ListPartsResult><IsTruncated>false</IsTruncated>${[...upload.parts]
            .sort(([a], [b]) => a - b)
            .map(
              ([part, bytes]) =>
                `<Part><PartNumber>${part}</PartNumber><ETag>"part-${part}"</ETag><Size>${bytes.length}</Size></Part>`,
            )
            .join("")}</ListPartsResult>`,
        );
      if (request.method === "POST") {
        objects.set(key, {
          type: upload.type,
          data: Buffer.concat(
            [...upload.parts]
              .sort(([a], [b]) => a - b)
              .map(([, bytes]) => bytes),
          ),
        });
        uploads.delete(id);
        return xml(
          '<CompleteMultipartUploadResult><ETag>"complete"</ETag></CompleteMultipartUploadResult>',
        );
      }
      if (request.method === "DELETE") {
        uploads.delete(id);
        return new Response(null, { status: 204, headers });
      }
    }
    const copySource = request.headers.get("x-amz-copy-source");
    if (request.method === "PUT" && copySource) {
      const source = objects.get(`/${decodeURIComponent(copySource)}`);
      if (!source) return xml("<Error><Code>NoSuchKey</Code></Error>", 404);
      objects.set(key, source);
      return xml('<CopyObjectResult><ETag>"copy"</ETag></CopyObjectResult>');
    }
    if (request.method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204, headers });
    }
    return null;
  };
}
