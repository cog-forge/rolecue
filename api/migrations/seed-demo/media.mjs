import { SeedError, id, required, recordKey, cvKey, jdKey } from "./core.mjs";
import { users, workspaces } from "./accounts.mjs";
import { avatarCounts, models, previewSamples, listingSpecs, tracks } from "./catalog.mjs";
import { ownAvatar, demoModelKey } from "./avatars.mjs";
import { sampleRecording, recordingETag } from "./interviews.mjs";
import { postingCases, recruitmentRecordStatus } from "./recruitment.mjs";

// Generate safe, self-contained CV and JD PDFs without touching existing uploads.
export function demoPdf(lines) {
  const safe = (text) =>
    text
      .normalize("NFKD")
      .replace(/\p{Mark}/gu, "")
      .replace(/[^ -~]/g, "")
      .replace(/[()\\]/g, "\\$&");
  const text = `BT /F1 16 Tf 54 775 Td (${safe(lines[0])}) Tj /F1 11 Tf ${lines
    .slice(1)
    .map((line) => `0 -27 Td (${safe(line)}) Tj`)
    .join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, "0") + " 00000 n \n";
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

export function mediaManifest() {
  const objects = [];
  const copy = (key, type, source) => objects.push({ key, type, source });
  const generated = (key, type, body) => objects.push({ key, type, body });
  const jdPdf = (reference, track) =>
    generated(
      jdKey(id("jd", reference)),
      "application/pdf",
      demoPdf([
        track.title,
        "RoleCue course demo - sample job description",
        `Build and verify reliable product features with ${track.tool}.`,
        ...track.topics.map(([topic, tool]) => `- ${topic}: ${tool}`),
      ]),
    );

  for (const [index, owner] of workspaces.entries()) {
    for (let position = 0; position < avatarCounts[index]; position++) {
      const avatar = ownAvatar(owner, position);
      copy(
        demoModelKey(avatar.asset),
        "model/gltf-binary",
        models[avatar.model][1],
      );
    }
  }
  for (const [index] of listingSpecs) {
    const avatar = ownAvatar(workspaces[index]);
    copy(
      `previews/${avatar.asset}.webp`,
      "image/webp",
      previewSamples[models[avatar.model][2]],
    );
  }
  for (const [index, candidate] of users.candidate.slice(0, 4).entries()) {
    jdPdf(id("profile", candidate.id, 0), tracks[index]);
  }
  for (const [index, recruiter] of users.recruiter.slice(0, 4).entries()) {
    for (const [postingIndex, specification] of postingCases.entries()) {
      const posting = id("posting", recruiter.id, postingIndex);
      const track = tracks[(index + postingIndex) % tracks.length];
      if (postingIndex >= 2) jdPdf(posting, track);
      for (const [position] of (specification.cases ?? []).entries()) {
        const candidateIndex = (position + index) % 4;
        const candidate = users.candidate[candidateIndex];
        const application = id("application", posting, candidate.id);
        generated(
          cvKey(application),
          "application/pdf",
          demoPdf([
            candidate.name,
            "RoleCue course demo - synthetic CV",
            `Target role: ${track.title}`,
            `Focus: ${tracks[candidateIndex].tool} and technical communication`,
            "Experience: built and tested a small team project and documented release checks.",
            "Availability: open to an interview this week.",
          ]),
        );
        if (
          recruitmentRecordStatus(postingIndex, position, index) === "ready" &&
          ["interviewed", "approved", "finalRejected"].includes(
            specification.cases[position],
          )
        ) {
          generated(
            recordKey(id("recruitment", application)),
            "video/webm",
            sampleRecording,
          );
        }
      }
    }
  }
  return objects;
}

export function bizflyClient() {
  return new Bun.S3Client({
    bucket: required("S3_BUCKET"),
    endpoint: required("S3_ENDPOINT"),
    region: required("S3_REGION"),
    accessKeyId: required("S3_ACCESS_KEY_ID"),
    secretAccessKey: required("S3_SECRET_ACCESS_KEY"),
    sessionToken: process.env.S3_SESSION_TOKEN || undefined,
  });
}

export async function mediaTarget(target) {
  if (target === "bizfly") return bizflyClient();
  if (target === "s3-compatible") {
    return new Bun.S3Client({
      bucket: required("DEMO_MEDIA_BUCKET"),
      endpoint: required("DEMO_MEDIA_ENDPOINT"),
      region: required("DEMO_MEDIA_REGION"),
      accessKeyId: required("DEMO_MEDIA_ACCESS_KEY_ID"),
      secretAccessKey: required("DEMO_MEDIA_SECRET_ACCESS_KEY"),
      sessionToken: process.env.DEMO_MEDIA_SESSION_TOKEN || undefined,
    });
  }
  if (target !== "aws")
    throw new SeedError("Media target must be bizfly, aws, or s3-compatible.");
  const region = required("DEMO_MEDIA_REGION");
  const credentialsProcess = Bun.spawn(
    ["aws", "configure", "export-credentials", "--format", "process"],
    {
      stdout: "pipe",
      stderr: "ignore",
    },
  );
  const credentialsJson = await new Response(credentialsProcess.stdout).text();
  if ((await credentialsProcess.exited) !== 0)
    throw new SeedError("The AWS CLI could not load AWS credentials.");
  const credentials = JSON.parse(credentialsJson);
  return new Bun.S3Client({
    bucket: required("DEMO_MEDIA_BUCKET"),
    region,
    endpoint: `https://s3.${region}.amazonaws.com`,
    accessKeyId: credentials.AccessKeyId,
    secretAccessKey: credentials.SecretAccessKey,
    sessionToken: credentials.SessionToken || undefined,
  });
}

export async function statMedia(destination, object) {
  const file = destination.file(object.key);
  if (!(await file.exists())) return false;
  const stat = await file.stat();
  if (
    stat.size === 0 ||
    (object.body && stat.size !== object.body.length) ||
    (object.type === "video/webm" &&
      stat.etag?.replaceAll('"', "") !== recordingETag.slice(1, -1))
  ) {
    throw new SeedError(
      `Unexpected media at ${object.key}; check the demo media version.`,
    );
  }
  return true;
}

export async function prepareMedia(targetName, write) {
  const destination = await mediaTarget(targetName);
  const source = write ? bizflyClient() : null;
  const sources = new Map();
  const objects = mediaManifest();
  let missing = 0;
  let created = 0;
  for (let offset = 0; offset < objects.length; offset += 6) {
    await Promise.all(
      objects.slice(offset, offset + 6).map(async (object) => {
        if (await statMedia(destination, object)) return;
        if (!write) {
          console.error(`Missing media: ${object.key}`);
          missing++;
          return;
        }
        if (object.source && !sources.has(object.source)) {
          sources.set(object.source, source.file(object.source).arrayBuffer());
        }
        const body = object.body ?? (await sources.get(object.source));
        const url = destination
          .file(object.key)
          .presign({ method: "PUT", expiresIn: 60, type: object.type });
        const result = await fetch(url, {
          method: "PUT",
          body,
          redirect: "error",
          signal: AbortSignal.timeout(90_000),
          headers: { "Content-Type": object.type, "If-None-Match": "*" },
        });
        await result.body?.cancel();
        if (!result.ok && result.status !== 412) {
          throw new SeedError(
            `Could not prepare ${object.key} (HTTP ${result.status}).`,
          );
        }
        if (!(await statMedia(destination, object)))
          throw new SeedError(`Media upload is missing at ${object.key}.`);
        created += Number(result.ok);
      }),
    );
  }
  if (missing)
    throw new SeedError(
      `${missing} of ${objects.length} demo objects are missing.`,
    );
  console.log(
    `Checked ${objects.length} demo media objects on ${targetName}. Created ${created}.`,
  );
}
