package user

// UpdateProfileRequest is the body of PATCH /v1/me. What is absent stays as it is.
type UpdateProfileRequest struct {
	Name       *string     `json:"name,omitempty"`
	AvatarURL  *string     `json:"avatar_url,omitempty" doc:"An https address. An empty text removes the picture."`
	UILanguage *UILanguage `json:"ui_language,omitempty"`
}

// DeletionResponse is the body of DELETE /v1/me.
type DeletionResponse struct {
	Status    string `json:"status" enum:"deletion_requested"`
	GraceDays int    `json:"grace_days" doc:"Signing in within so many days cancels the deletion."`
}

// DataExportResponse is the body of POST /v1/me/data-export.
type DataExportResponse struct {
	Status string `json:"status" enum:"queued"`
}
