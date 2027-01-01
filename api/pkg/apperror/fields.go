package apperror

import "errors"

// Field-level validation errors. A form shows each problem under the field it names, so an error that
// refuses a request field says which one in error.details:
//
//	{"fields": [{"field": "content", "reason": "too_long", "params": {"max": 1000}}]}
//
// "fields" lists every refused field. The client words the message from "reason" and "params"; the English
// message is for logs and old clients. A client that does not know "fields" sees no field at all and keeps
// its banner, exactly as before. The single top-level "field" (+ "index", "reason") is sent only by
// WithSingleField, for JOB_POSTING_INPUT_INVALID, whose clients already read it.

// Reasons a field is refused. A client keeps one message per reason; params fill in the numbers.
const (
	ReasonRequired    = "required"     // missing or blank
	ReasonTooShort    = "too_short"    // params: min
	ReasonTooLong     = "too_long"     // params: max
	ReasonTooFew      = "too_few"      // a list; params: min
	ReasonTooMany     = "too_many"     // a list; params: max
	ReasonOutOfRange  = "out_of_range" // a number; params: min, max
	ReasonInvalid     = "invalid"      // wrong format or not one of the allowed values
	ReasonDuplicate   = "duplicate"    // repeats another entry or an existing record
	ReasonUnsafe      = "unsafe"       // reads like an instruction to the AI
	ReasonNotFound    = "not_found"    // names a record that does not exist or is not yours
	ReasonUnavailable = "unavailable"  // names a record that cannot be used now
	ReasonTooLarge    = "too_large"    // a file over its size limit; params: max_mb
	ReasonOutOfScope  = "out_of_scope" // not about software engineering work
)

// FieldIssue names one refused request field. Field is the JSON name in the request body, dotted for a
// nested one ("profile.headline"); Index is the position in a list field. A property of a list item is
// the list and the property with the item's index: {"field": "requirements.name", "index": 2} is the
// name of the third requirement (a form reads it as requirements.2.name).
type FieldIssue struct {
	Field  string         `json:"field" example:"content"`
	Index  *int           `json:"index,omitempty"`
	Reason string         `json:"reason" example:"too_long"`
	Params map[string]int `json:"params,omitempty" swaggertype:"object,integer"`
}

// FieldDetails is error.details of an error built with Fields, WithFields or WithSingleField. The top-level
// field, index, reason and params are set only by WithSingleField.
type FieldDetails struct {
	Field  string         `json:"field,omitempty" example:"requirements"`
	Index  *int           `json:"index,omitempty"`
	Reason string         `json:"reason,omitempty" example:"too_short"`
	Params map[string]int `json:"params,omitempty" swaggertype:"object,integer"`
	Fields []FieldIssue   `json:"fields"`
}

// Field is a FieldIssue without index or params.
func Field(field, reason string) FieldIssue {
	return FieldIssue{Field: field, Reason: reason}
}

// TooLong is a text field over its maximum number of characters.
func TooLong(field string, max int) FieldIssue {
	return FieldIssue{Field: field, Reason: ReasonTooLong, Params: map[string]int{"max": max}}
}

// TooShort is a text field under its minimum number of characters.
func TooShort(field string, min int) FieldIssue {
	return FieldIssue{Field: field, Reason: ReasonTooShort, Params: map[string]int{"min": min}}
}

// OutOfRange is a number outside [min, max].
func OutOfRange(field string, min, max int) FieldIssue {
	return FieldIssue{Field: field, Reason: ReasonOutOfRange, Params: map[string]int{"min": min, "max": max}}
}

// At returns the issue for the list item at index.
func (i FieldIssue) At(index int) FieldIssue {
	i.Index = &index
	return i
}

// Invalid is a VALIDATION_ERROR (400) that names the refused fields.
func Invalid(message string, issues ...FieldIssue) *AppError {
	return New(CodeValidation, message).WithFields(issues...)
}

// WithFields returns a copy of the error whose details name the refused fields, for a feature code such as
// QUESTION_CONTENT_LENGTH as well as VALIDATION_ERROR. With no issues the error is returned unchanged.
func (e *AppError) WithFields(issues ...FieldIssue) *AppError {
	if e == nil || len(issues) == 0 {
		return e
	}
	return e.WithDetails(FieldDetails{Fields: append([]FieldIssue(nil), issues...)})
}

// WithSingleField is WithFields for one issue that also repeats it as the top-level field, index and reason:
// the shape JOB_POSTING_INPUT_INVALID had before "fields", which released clients still read.
func (e *AppError) WithSingleField(issue FieldIssue) *AppError {
	if e == nil {
		return nil
	}
	return e.WithDetails(FieldDetails{
		Field: issue.Field, Index: issue.Index, Reason: issue.Reason, Params: issue.Params,
		Fields: []FieldIssue{issue},
	})
}

// FieldsOf returns the fields an error names, or nil when it names none.
func FieldsOf(err error) []FieldIssue {
	var appErr *AppError
	if !errors.As(err, &appErr) || appErr == nil {
		return nil
	}
	details, ok := appErr.Details.(FieldDetails)
	if !ok {
		return nil
	}
	return details.Fields
}
