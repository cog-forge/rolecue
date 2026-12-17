# File uploads

One way to upload a file: **presigned PUT, then a server-side complete step**. The browser never sends
a file body to the API, so the ALB (prod) and the Cloudflare tunnel (staging) never carry it, and every
check still runs on the server after the object is stored.

```
browser ── POST <feature>/uploads {content_type, size_bytes} ──► API   upload_grants row (staged)
browser ◄── {upload_id, request} ─────────────────────────────── API   PUT bound to type + size, 5 min
browser ── PUT request.URL (request.Headers) ──────────────────► storage
browser ── POST <feature>/complete {upload_id …} ──────────────► API   Flow.Take: owner, purpose, unused,
                                                                       recent; re-read; size/type/length;
                                                                       feature checks; store under a new key
```

Backend: `api/internal/pkg/uploadgrant` (`Flow`, `Policy`). Frontend: `frontend/src/lib/api/storage-upload.ts`
(`uploadToStorage`), on top of `putStorageFile` (progress, abort, retry of dropped connections and 5xx,
`StorageUploadError` → `STORAGE_UPLOAD_FAILED` in `readApiError`).

## Rules the flow enforces

- The ticket is refused when the declared size is over `Policy.MaxBytes` or the type is not in
  `Policy.ContentTypes`. The presigned PUT signs both, so storage refuses any other body.
- Completion accepts only the owner's grant for this purpose, unused, issued within 2 × TTL. Unknown,
  foreign, used and expired uploads get the same `Policy.Unavailable` answer.
- The stored object is read back and checked again (size, type, byte count) before the feature sees it.
- The staging object is **never kept**: while its PUT is valid the client could replace it. The feature
  stores the verified bytes under a key of its own, and the staging object is deleted.
- `upload.abandoned` (system job, every 15 min) deletes staging objects past their window (1 h) and
  stored documents never attached within 24 h (`upload_grants.staged = false`, `consumed_at IS NULL`).
- A staging key can never be attached as a document (`uploadgrant.Consume` refuses `staged` rows).

## Add a new upload

1. Add the purpose to `upload_grants_purpose_check` in a migration and as a constant in `uploadgrant`.
2. Write a `uploadgrant.Policy` in the feature service: purpose, max bytes, content types, TTL (default
   5 min) and the feature's own `TooLarge` / `Invalid` / `Unavailable` errors.
3. Service: `Create` → `uploads.Create(ctx, owner, policy, input)`; `Complete` →
   `upload, err := uploads.Take(ctx, owner, policy, id)`, then run the feature's content checks on
   `upload.Data` and store it with `store.Upload`. Depend on `uploadgrant.Uploads` and test with
   `uploadgranttest.New()`. Consume in your own transaction only if you must (see the profile photo:
   `Flow.Read` + `UpdatePhoto` + delete the staging object).
4. Handler: decode the ticket body with `uploadTicketRequest`, answer `UploadTicket`; read the id with
   `uploadID` (path `:uploadId`) or from the JSON body. Check the role before reading the path.
5. Route both under `limits.expensive`, classify them in the NFR route matrix, regenerate Swagger.
6. Frontend: `const id = await uploadToStorage(ticketPath, body, file, { onProgress, signal })`, then
   call complete. Map errors with `apiErrorMessage`.

## Uploads that stay on the old path

| Upload | Why |
|---|---|
| Avatar GLB `POST /inventory/avatars` (multipart) | The server converts it with Blender and keeps only the output; the source is never stored. |
| Marketplace preview `PUT /marketplace/my-listings/:id/preview` | 512 KB, written to a fixed public key the server builds. |
| Interview recording | Already presigned with its own state machine on the interview (grant cap, ETag at read time); its PUT uses `putStorageFile` without retries. |

The multipart `POST /job-postings/documents`, `POST /job-board/{id}/applications` and
`POST /knowledge-documents` still work for clients in the field and are marked deprecated in Swagger.

## Bucket CORS (not applied by this change)

The browser PUTs to the bucket from the app origin, so the bucket must allow it:

```json
[{ "AllowedOrigins": ["<app origin>"], "AllowedMethods": ["GET", "PUT", "HEAD"],
   "AllowedHeaders": ["*"], "ExposeHeaders": ["ETag"], "MaxAgeSeconds": 3000 }]
```

- **AWS prod**: already in `infra/aws/prod/s3_media.tf` (`aws_s3_bucket_cors_configuration.media`). No change.
- **Staging (Bizfly S3)**: needs the same rule for the staging app origin. Profile photo and Role Profile
  PDF uploads already PUT there, so it is most likely set; check it with the bucket owner before release.
- **Local MinIO**: allows any origin by default (`MINIO_API_CORS_ALLOW_ORIGIN=*`).

The frontend CSP already lists the storage origin in `connect-src` (`frontend/src/lib/security/headers.ts`).
