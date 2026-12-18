package domain

import "github.com/cog-forge/rolecue/api/pkg/apperror"

var (
	ErrForbidden        = apperror.New(apperror.CodeForbidden, "Only Recruiters manage interview documents.")
	ErrDocumentNotFound = apperror.New(apperror.CodeKnowledgeDocumentNotFound, "This document does not exist.")
	ErrLimitReached     = apperror.New(apperror.CodeKnowledgeLimitReached,
		"You already have 50 documents. Delete one before uploading another.")
	ErrFileTooLarge    = apperror.New(apperror.CodeKnowledgeFileTooLarge, "Documents can be up to 5 MB.")
	ErrUnsupportedType = apperror.New(apperror.CodeKnowledgeUnsupportedType, "Upload a PDF with selectable text, a DOCX, a Markdown or a text file.")
	ErrInvalidState    = apperror.New(apperror.CodeKnowledgeInvalidState, "This document cannot do that in its current state.")
	ErrEmptyFile       = apperror.Invalid("The file is empty.", apperror.Field("file", apperror.ReasonRequired))
	ErrInvalidQuestion = apperror.Invalid("Ask a question of 1 to 500 characters.", apperror.TooLong("question", 500))
	ErrInvalidTitle    = apperror.Invalid("Give the document a title of up to 200 characters.", apperror.TooLong("title", 200))
)
