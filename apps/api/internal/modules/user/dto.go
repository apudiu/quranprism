package user

// UpdateProfileRequest is the body of PATCH /v1/me. What is absent stays as it is.
type UpdateProfileRequest struct {
	Name       *string     `json:"name,omitempty"`
	AvatarURL  *string     `json:"avatar_url,omitempty" doc:"An https address. An empty text removes the picture."`
	UILanguage *UILanguage `json:"ui_language,omitempty"`
}
