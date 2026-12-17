import { apiClient } from "@/lib/api/client";
import { uploadToStorage } from "@/lib/api/storage-upload";
import {
  candidateQuestionsEnvelopeSchema,
  documentEnvelopeSchema,
  documentsEnvelopeSchema,
  passagesEnvelopeSchema,
  previewEnvelopeSchema,
} from "../schemas/knowledge-schema";

export const knowledgeKeys = {
  all: (userId: string) => ["recruiter-knowledge", userId] as const,
  documents: (userId: string) =>
    [...knowledgeKeys.all(userId), "documents"] as const,
  passages: (userId: string, documentId: string) =>
    [...knowledgeKeys.all(userId), "passages", documentId] as const,
  posting: (userId: string, postingId: string) =>
    [...knowledgeKeys.all(userId), "posting", postingId] as const,
  questions: (userId: string, postingId: string, applicationId: string) =>
    [
      ...knowledgeKeys.all(userId),
      "questions",
      postingId,
      applicationId,
    ] as const,
};

const doc = (id: string) => `/knowledge-documents/${encodeURIComponent(id)}`;
const posting = (id: string) => `/job-postings/${encodeURIComponent(id)}`;

export async function listDocuments(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/knowledge-documents", {
    signal,
  });
  return documentsEnvelopeSchema.parse(response.data).data;
}

// The file name decides the type the server accepts; the presigned PUT is bound to it.
export async function uploadDocument(file: File, replaces?: string) {
  const id = await uploadToStorage(
    "/knowledge-documents/uploads",
    { file_name: file.name, size_bytes: file.size },
    file,
  );
  const response = await apiClient.post<unknown>("/knowledge-documents", {
    upload_id: id,
    file_name: file.name,
    ...(replaces ? { replaces } : {}),
  });
  return documentEnvelopeSchema.parse(response.data).data;
}

export async function getPassages(documentId: string, signal?: AbortSignal) {
  const response = await apiClient.get<unknown>(`${doc(documentId)}/passages`, {
    signal,
  });
  return passagesEnvelopeSchema.parse(response.data).data;
}

export async function approveDocument(documentId: string) {
  const response = await apiClient.post<unknown>(`${doc(documentId)}/approve`);
  return documentEnvelopeSchema.parse(response.data).data;
}

export async function retryDocument(documentId: string) {
  const response = await apiClient.post<unknown>(`${doc(documentId)}/retry`);
  return documentEnvelopeSchema.parse(response.data).data;
}

export async function deleteDocument(documentId: string) {
  await apiClient.delete<unknown>(doc(documentId));
}

export async function getPostingDocuments(
  postingId: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `${posting(postingId)}/knowledge-documents`,
    { signal },
  );
  return documentsEnvelopeSchema.parse(response.data).data;
}

export async function setPostingDocuments(
  postingId: string,
  documentIds: string[],
) {
  const response = await apiClient.put<unknown>(
    `${posting(postingId)}/knowledge-documents`,
    {
      document_ids: documentIds,
    },
  );
  return documentsEnvelopeSchema.parse(response.data).data;
}

export async function previewAnswer(postingId: string, question: string) {
  const response = await apiClient.post<unknown>(
    `${posting(postingId)}/reverse-preview`,
    { question },
  );
  return previewEnvelopeSchema.parse(response.data).data;
}

export async function getCandidateQuestions(
  postingId: string,
  applicationId: string,
  signal?: AbortSignal,
) {
  const response = await apiClient.get<unknown>(
    `${posting(postingId)}/applications/${encodeURIComponent(applicationId)}/reverse-questions`,
    { signal },
  );
  return candidateQuestionsEnvelopeSchema.parse(response.data).data;
}
